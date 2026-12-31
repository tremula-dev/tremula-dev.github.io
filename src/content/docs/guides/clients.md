---
title: Clients, Shell & Prepared Paths
description: Choosing between Client and ClusterClient, using tremula shell interactively or in scripts, and optimizing hot paths with Prepared Paths and Binary Path IR.
---

This guide covers connecting to Tremula using the official client SDKs (`Client` and `ClusterClient`), using the built-in `tremula shell` CLI, and compiling reusable **Prepared Paths & Binary Path IR** for high-throughput or parameterized workloads.

## Official Client SDKs

All official clients share full protocol parity: 8-byte binary framing, restricted CBOR (including Tag 258 sets and Tag 0 timestamps), multiplexed `Client` (TCP, TLS, Unix sockets, pipelines, prepared path handles `"PH"`, live push subscriptions), and topology-aware `ClusterClient` (FNV-1a slot routing, 1,500 ms read-your-writes stickiness, and per-slot `write_id` failover retries).

| Language | Repository | Runtime / Target | Key Features |
|---|---|---|---|
| **Crystal** | [tremula-dev/tremula-crystal](https://github.com/tremula-dev/tremula-crystal) | Crystal >= 1.22 | Reference SDK + shared protocol/routing core |
| **Ruby** | [tremula-dev/tremula-ruby](https://github.com/tremula-dev/tremula-ruby) | Ruby >= 3.2 | Zero runtime gem dependencies; thread-safe multiplexed `Client` & `ClusterClient` |
| **Node.js (TypeScript)** | [tremula-dev/tremula-node](https://github.com/tremula-dev/tremula-node) | Node >= 20 (ESM) | Strict TypeScript, zero runtime deps, `AsyncIterable` subscriptions |
| **Rust** | [tremula-dev/tremula-rust](https://github.com/tremula-dev/tremula-rust) | Rust 2021 (`tokio`) | Async multiplexed `Client` & `ClusterClient`, `rustls` TLS, typed `Value` |
| **Python** | [tremula-dev/tremula-python](https://github.com/tremula-dev/tremula-python) | Python >= 3.10 | Zero runtime deps, typed (`py.typed`), context-manager `Client` & `ClusterClient` |
| **Swift** | [tremula-dev/tremula-swift](https://github.com/tremula-dev/tremula-swift) | Swift 6 (macOS / Linux) | Strict Swift 6 concurrency, zero external deps, `AsyncSequence` subscriptions |
| **Java** | [tremula-dev/tremula-java](https://github.com/tremula-dev/tremula-java) | Java 17+ (Maven) | Zero runtime deps, `AutoCloseable`, TCP/TLS+SNI/Unix domain sockets |
| **.NET (C#)** | [tremula-dev/tremula-dotnet](https://github.com/tremula-dev/tremula-dotnet) | .NET 8 / 10 | Zero runtime NuGet deps, `IAsyncDisposable`, `IAsyncEnumerable` subscriptions |
| **PHP** | [tremula-dev/tremula-php](https://github.com/tremula-dev/tremula-php) | PHP >= 8.2 (Composer) | Zero runtime deps, PSR-4, exact 64-bit FNV-1a routing, full frame demuxing |

Building a client for another language? See the [Wire Protocol Specification](../../reference/protocol/) for complete framing, restricted CBOR rules, operation tables, and hex test vectors.

## Choosing `Client` vs. `ClusterClient`

| Feature | `Tremula::Client` | `Tremula::ClusterClient` |
|---|---|---|
| **Connections** | Single multiplexed TCP, TLS, or Unix socket | Managed pool across all discovered cluster nodes |
| **Routing** | Sends all commands to one server (cluster nodes forward non-local requests automatically) | Routes writes directly to slot primaries and reads to primaries/in-sync replicas lock-free |
| **Read-your-writes** | Direct to the connected node | Routes reads to a slot's primary for 1,500 ms after writing to that slot |
| **Failover & retries** | Raises `IO::Error` / `TRYAGAIN` for caller to handle | Refreshes topology automatically and retries writes idempotently with `write_id` |
| **Subscriptions (`watch`, `stream.follow`, `live_query`)** | **Supported** (multiplexed alongside normal requests; works against any cluster node via transparent relay/fan-out) | Not exposed—open a `Client` to any cluster node for subscriptions |
| **Prepared Paths (`"PH"`) & Binary Path IR (`"PI"`)** | **Supported** (`prepare_path`, `get(plan, params:)`, etc.) | Uses string paths |
| **Best for** | Standalone servers, Unix sockets, live subscriptions, prepared path hot loops, CLI tools | Production multi-node cluster traffic (reads, writes, batches, pipelines) |

### Using `Tremula::Client`

`Tremula::Client` multiplexes up to 65,535 concurrent requests and live subscriptions over one connection, coalescing pipelined frames into chunked socket writes:

```crystal title="client_usage.cr"
require "tremula"

client = Tremula::Client.new("127.0.0.1", 7420)
# TLS:  Tremula::Client.new("cache.example.com", 7420, tls: true, connect_timeout: 5.seconds)
# Unix: Tremula::Client.unix("/var/run/tremula.sock")

begin
  client.auth(ENV["TREMULA_TOKEN"]) if ENV["TREMULA_TOKEN"]?

  client.set("sessions.s1", {"user" => {"name" => "Ada"}, "views" => 0_i64}, idle_ttl_ms: 1_800_000_i64)
  client.incr("sessions.s1.views")
  puts client.get("sessions.s1.user.name") # => "Ada"

  # Pipeline independent requests in a single write flush
  replies = client.pipeline([
    Tremula::Wire::Request.new("incr", "sessions.s1.views"),
    Tremula::Wire::Request.new("get",  "sessions.s1.user.name"),
  ])
  puts replies
ensure
  client.close
end
```

### Using `Tremula::ClusterClient`

Give `ClusterClient` one or more seed addresses—it discovers the remaining nodes and slot placement automatically via `cluster.topology`:

```crystal title="cluster_client_usage.cr"
require "tremula"

cluster = Tremula::ClusterClient.new(
  seeds: [{"node-0.internal", 7420}, {"node-1.internal", 7420}],
  token: ENV["TREMULA_TOKEN"]?,
  tls: true,
  write_timeout: 15.seconds,
)

begin
  # Direct to slot primary with automatic write_id idempotency across failovers
  cluster.set("sessions.s1.views", 1_i64, consistency: "durable")
  cluster.incr("sessions.s1.views")

  # Read-your-writes for 1,500 ms, then balances eventual reads across in-sync copies
  puts cluster.get("sessions.s1.views")

  # Pipelines fan out in parallel across nodes while preserving per-slot ordering
  results = cluster.pipeline([
    Tremula::Wire::Request.new("incr", "sessions.s1.views"),
    Tremula::Wire::Request.new("get",  "sessions.s2.user"),
  ])
  puts results
ensure
  cluster.close
end
```

## Interactive Shell (`tremula shell`)

`tremula shell` provides both an interactive REPL and a scriptable one-shot `-e` mode:

```bash
tremula shell [options]
```

| Option | Default | Description |
|---|---|---|
| `-h`, `--host=HOST` | `127.0.0.1` | Server host |
| `-p`, `--port=PORT` | `7420` | Server port |
| `-t`, `--token=TOKEN` | `$TREMULA_TOKEN` | Authentication token |
| `-e`, `--execute=COMMAND` | interactive REPL | Run a command and exit (`0` on success, `1` on error); repeatable |
| `--tls` | `false` | Connect over TLS |
| `--tls-ca=FILE` | system CAs | CA certificate PEM for TLS verification |

### Shell Commands

| Command | Example | Description |
|---|---|---|
| `ping` | `ping` | Check server connectivity |
| `get <path>` | `get sessions.s1.cart[?(@.qty > 1)].sku` | Read a path or query expression |
| `set <path> <json_or_str>` | `set sessions.s1 '{"views":0}'` | Store a JSON value or plain string |
| `del <path>` | `del sessions.s1` | Delete a node and its subtree |
| `exists <path>` | `exists sessions.s1` | Check whether a path exists |
| `type <path>` | `type sessions.s1.cart` | Show the node's stored type |
| `incr <path> [delta]` | `incr sessions.s1.views 5` | Atomically increment an integer |
| `expire <path> <ttl_ms> [idle]` | `expire sessions.s1 30000 idle` | Attach a fixed or sliding idle TTL |
| `pttl <path>` | `pttl sessions.s1.views` | Show effective remaining TTL in ms |
| `ls [path]` / `children [path]` | `ls sessions.s1` | List immediate child keys |
| `follow <path> [after]` | `follow jobs.orders 0-0` | Tail a stream live (`Ctrl+C` to stop) |
| `watch [path]` | `watch sessions.s1` | Watch subtree mutations live |
| `info` / `metrics` / `top` | `top` | Inspect server stats, metrics, and largest subtrees |
| `cluster` / `drain [node]` / `upgrade` / `save [all]` | `cluster` | Cluster inspection and administration |
| `help` / `exit` | `exit` | Show help or leave the shell |

## Prepared Paths & Binary Path IR

By default, every wire request sends the `path` as a CBOR text string that the server parses on each call. For hot loops—and for safely binding untrusted user input—Tremula supports two binary path formats sent in the same `path` slot as a CBOR byte string:

1. **Stateless Binary Path IR (`"PI"`):** Compile a path template once in the client with `Pathological::Plan.compile(...)`.
   - Eliminates server-side text parsing on every request.
   - Simple key-only plans execute on Tremula's zero-allocation fast path.
   - Stateless: works across any connection and forwards across cluster nodes as-is.
2. **Connection-Scoped Prepared Handles (`"PH"`):** Call `client.prepare_path(...)` once to register a path template on the current connection and receive a **6-byte handle** (`"PH"` + 4-byte ID).
   - Cuts wire size down to 6 bytes per call even for complex filter queries.
   - Each connection holds up to **256** prepared handles (LRU eviction when full).
   - When a cluster node forwards a `"PH"` request to another node, it automatically materializes the handle to stateless `"PI"`.
3. **Positional Parameters (`$0`, `$1`, ...):** Both `"PI"` plans and `"PH"` handles support `$0`, `$1`, ... in key segments, list indices, and filter predicates, bound via `params: [...]` (scalars: `String`, `Int64`, `Float64`, `Bool`, or `Nil`).

```crystal title="prepared_paths.cr"
# Option A: Stateless Binary Path IR ("PI") compiled once in the client
plan = Pathological::Plan.compile("sessions.$0.cart[?(@.qty > $1)].sku")
skus = client.get(plan, params: ["s1", 1_i64])

# Option B: Connection-scoped 6-byte Prepared Handle ("PH")
handle = client.prepare_path("sessions.$0.cart[?(@.qty > $1)].sku")
skus_s1 = client.get(handle, params: ["s1", 1_i64])
skus_s2 = client.get(handle, params: ["s2", 5_i64])

# Key-only plans also work with writes like `set`, `incr`, and `del`
views_plan = Pathological::Plan.compile("sessions.$0.views")
client.incr(views_plan, params: ["s1"])
```

### Handling Reconnection & `UNKNOWNPLAN`

Because `"PH"` handles are scoped to a single connection (and LRU-evicted after 256 handles per connection), a reconnected socket or an evicted slot will respond with error code **`UNKNOWNPLAN`**. Wrap hot prepared-handle calls in a small helper that re-prepares automatically on `UNKNOWNPLAN`:

```crystal title="prepared_handle_recovery.cr"
class QueryCache
  @handle : Bytes? = nil

  def initialize(@client : Tremula::Client, @template : String)
  end

  def run(params : Array(Tremula::Value)) : Tremula::Value
    handle = @handle ||= @client.prepare_path(@template)
    @client.get(handle, params: params)
  rescue ex : Tremula::ClientError
    raise ex unless ex.code == "UNKNOWNPLAN"
    @handle = @client.prepare_path(@template)
    @client.get(@handle.not_nil!, params: params)
  end
end
```

For the exact byte-level format of `"PI"` and `"PH"` payloads, see [Wire Protocol Specification — Paths](../../reference/protocol/#paths).
