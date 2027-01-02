---
title: Clients, Shell & Prepared Paths
description: Choosing between Client and ClusterClient, using tremula shell interactively or in scripts, and optimizing hot paths with Prepared Paths and Binary Path IR.
---

This guide covers connecting to Tremula using the official client SDKs (`Client` and `ClusterClient`), using the built-in `tremula shell` CLI, and compiling reusable **Prepared Paths & Binary Path IR** for high-throughput or parameterized workloads.

## Official Client SDKs

All official clients share full protocol parity: 8-byte binary framing, restricted CBOR (including Tag 258 sets and Tag 0 timestamps), multiplexed `Client` (TCP, TLS, Unix sockets, pipelines, prepared path handles `"PH"`, live push subscriptions), and topology-aware `ClusterClient` (FNV-1a slot routing, 1,500 ms read-your-writes stickiness, and per-slot `write_id` failover retries).

| Language | Repository | Runtime / Target | Key Features & Object Mapping |
|---|---|---|---|
| **Crystal** | [tremula-dev/tremula-crystal](https://github.com/tremula-dev/tremula-crystal) | Crystal >= 1.22 | Reference SDK, full `Client`/`ClusterClient` parity, `Crystable::Codable` object mapping |
| **Ruby** | [tremula-dev/tremula-ruby](https://github.com/tremula-dev/tremula-ruby) | Ruby >= 3.2 | Zero runtime deps; `Tremula::Model`, `Data.define`, and `Struct` object mapping |
| **Node.js (TypeScript)** | [tremula-dev/tremula-node](https://github.com/tremula-dev/tremula-node) | Node >= 20 (ESM) | Strict TypeScript, zero runtime deps, `defineModel` + Standard Schema / Zod adapters |
| **Rust** | [tremula-dev/tremula-rust](https://github.com/tremula-dev/tremula-rust) | Rust 2021 (`tokio`) | Async `Client` & `ClusterClient`, `rustls` TLS, first-class `serde` (`Serialize`/`Deserialize`) |
| **Python** | [tremula-dev/tremula-python](https://github.com/tremula-dev/tremula-python) | Python >= 3.10 | Zero runtime deps, typed (`py.typed`), `dataclasses` / `TypedDict` / `Enum` + Pydantic v2 |
| **Swift** | [tremula-dev/tremula-swift](https://github.com/tremula-dev/tremula-swift) | Swift 6 (macOS / Linux) | Strict Swift 6 concurrency, zero external deps, native `Codable` (`TremulaEncoder`/`TremulaDecoder`) |
| **Java** | [tremula-dev/tremula-java](https://github.com/tremula-dev/tremula-java) | Java 17+ (Maven) | Zero runtime deps, `AutoCloseable`, Java `record` / POJO `TremulaMapper` + `@TremulaField` |
| **.NET (C#)** | [tremula-dev/tremula-dotnet](https://github.com/tremula-dev/tremula-dotnet) | .NET 8 / 10 | Zero runtime NuGet deps, `IAsyncDisposable`, `TremulaMapper` honoring `[JsonPropertyName]`/`[JsonIgnore]` |
| **PHP** | [tremula-dev/tremula-php](https://github.com/tremula-dev/tremula-php) | PHP >= 8.2 (Composer) | Zero runtime deps, PSR-4, PHP 8 `readonly` DTO `TremulaMapper` + `#[TremulaField]`/`#[TremulaArray]` |

Building a client for another language? See the [Wire Protocol Specification](/reference/protocol/) for complete framing, restricted CBOR rules, operation tables, and hex test vectors.

## Choosing `Client` vs. `ClusterClient`

| Feature | `Client` | `ClusterClient` |
|---|---|---|
| **Connections** | Single multiplexed TCP, TLS, or Unix socket | Managed pool across all discovered cluster nodes |
| **Routing** | Sends all commands to one server (cluster nodes forward non-local requests automatically) | Routes writes directly to slot primaries and reads to primaries/in-sync replicas lock-free |
| **Read-your-writes** | Direct to the connected node | Routes reads to a slot's primary for 1,500 ms after writing to that slot |
| **Failover & retries** | Surfaces transport errors / `TRYAGAIN` for caller to handle | Refreshes topology automatically and retries writes idempotently with `write_id` |
| **Subscriptions (`watch`, `stream.follow`, `live_query`)** | **Supported** (multiplexed alongside normal requests; works against any cluster node via transparent relay/fan-out) | Not exposed—open a `Client` to any cluster node for subscriptions |
| **Prepared Paths (`"PH"`) & Binary Path IR (`"PI"`)** | **Supported** (`prepare_path` / `preparePath`, binary path bytes + `params`) | Uses string paths |
| **Best for** | Standalone servers, Unix sockets, live subscriptions, prepared path hot loops, CLI tools | Production multi-node cluster traffic (reads, writes, batches, pipelines) |

### Using `Client`

`Client` multiplexes up to 65,535 concurrent requests and live subscriptions over one connection, coalescing pipelined frames into chunked socket writes:

<Tabs sync="lang">
<Tab title="Crystal">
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
</Tab>
<Tab title="Ruby">
```ruby title="client_usage.rb"
require "tremula"

client = Tremula::Client.new(host: "127.0.0.1", port: 7420)
# TLS:  Tremula::Client.new(host: "cache.example.com", port: 7420, tls: true, connect_timeout: 5.0)
# Unix: Tremula::Client.unix("/var/run/tremula.sock")

begin
  client.auth(ENV["TREMULA_TOKEN"]) if ENV["TREMULA_TOKEN"]

  client.set("sessions.s1", { "user" => { "name" => "Ada" }, "views" => 0 }, idle_ttl_ms: 1_800_000)
  client.incr("sessions.s1.views")
  puts client.get("sessions.s1.user.name") # => "Ada"

  # Pipeline independent requests in a single write flush
  replies = client.pipeline([
    Tremula::Request.new("incr", "sessions.s1.views"),
    Tremula::Request.new("get",  "sessions.s1.user.name"),
  ])
  p replies
ensure
  client.close
end
```
</Tab>
<Tab title="TypeScript">
```ts title="client_usage.ts"
import { Client } from "@tremula/client";

const client = await Client.connect({ host: "127.0.0.1", port: 7420 });
// TLS:  await Client.connect({ host: "cache.example.com", port: 7420, tls: true, connectTimeoutMs: 5_000 });
// Unix: await Client.unix("/var/run/tremula.sock");

try {
  if (process.env.TREMULA_TOKEN) {
    await client.auth(process.env.TREMULA_TOKEN);
  }

  await client.set("sessions.s1", { user: { name: "Ada" }, views: 0 }, { idleTtlMs: 1_800_000 });
  await client.incr("sessions.s1.views");
  console.log(await client.get("sessions.s1.user.name")); // "Ada"

  // Pipeline independent requests in a single write flush
  const replies = await client.pipeline([
    { op: "incr", path: "sessions.s1.views" },
    { op: "get", path: "sessions.s1.user.name" },
  ]);
  console.log(replies);
} finally {
  await client.close();
}
```
</Tab>
<Tab title="Rust">
```rust title="client_usage.rs"
use std::time::Duration;
use tremula::{tremula_map, Client, ClientConfig, Request, SetOptions, TlsConfig};

#[tokio::main]
async fn main() -> tremula::Result<()> {
    let client = Client::connect("127.0.0.1", 7420).await?;
    // TLS:  Client::connect_with_config(
    //           ClientConfig::new("cache.example.com", 7420)
    //               .with_tls(TlsConfig::new())
    //               .with_connect_timeout(Duration::from_secs(5))
    //       ).await?;
    // Unix: Client::connect_unix("/var/run/tremula.sock").await?;

    if let Ok(token) = std::env::var("TREMULA_TOKEN") {
        client.auth(&token).await?;
    }

    client
        .set_with_options(
            "sessions.s1",
            tremula_map! {
                "user" => tremula_map! { "name" => "Ada" },
                "views" => 0_i64,
            },
            SetOptions::new().idle_ttl_ms(1_800_000),
        )
        .await?;
    client.incr("sessions.s1.views", 1).await?;
    println!("{}", client.get("sessions.s1.user.name").await?); // Ada

    // Pipeline independent requests in a single write flush
    let replies = client
        .pipeline(&[
            Request::new("incr").with_path("sessions.s1.views"),
            Request::new("get").with_path("sessions.s1.user.name"),
        ])
        .await?;
    println!("{replies:?}");

    client.close();
    Ok(())
}
```
</Tab>
<Tab title="Python">
```python title="client_usage.py"
import os
from tremula import Client, Request

with Client("127.0.0.1", 7420) as client:
    # TLS:  Client("cache.example.com", 7420, tls=True, connect_timeout=5.0)
    # Unix: Client.unix("/var/run/tremula.sock")

    if token := os.environ.get("TREMULA_TOKEN"):
        client.auth(token)

    client.set("sessions.s1", {"user": {"name": "Ada"}, "views": 0}, idle_ttl_ms=1_800_000)
    client.incr("sessions.s1.views")
    print(client.get("sessions.s1.user.name"))  # "Ada"

    # Pipeline independent requests in a single write flush
    replies = client.pipeline([
        Request("incr", "sessions.s1.views"),
        Request("get", "sessions.s1.user.name"),
    ])
    print(replies)
```
</Tab>
<Tab title="Swift">
```swift title="client_usage.swift"
import Foundation
import Tremula

let client = try await TremulaClient.connect(host: "127.0.0.1", port: 7420)
// TLS:  try await TremulaClient.connect(host: "cache.example.com", port: 7420, tls: true, connectTimeout: .seconds(5))
// Unix: try await TremulaClient.connectUnix(path: "/var/run/tremula.sock")
defer { client.closeSync() }

if let token = ProcessInfo.processInfo.environment["TREMULA_TOKEN"] {
    try await client.auth(token)
}

try await client.set(
    "sessions.s1",
    value: ["user": ["name": "Ada"], "views": 0],
    idleTtlMs: 1_800_000
)
try await client.incr("sessions.s1.views")
print(try await client.get("sessions.s1.user.name")) // "Ada"

// Pipeline independent requests in a single write flush
let replies = try await client.pipeline([
    TremulaRequest("incr", path: "sessions.s1.views"),
    TremulaRequest("get", path: "sessions.s1.user.name"),
])
print(replies)
```
</Tab>
<Tab title="Java">
```java title="ClientUsage.java"
import dev.tremula.Request;
import dev.tremula.SetOptions;
import dev.tremula.TremulaClient;

import java.time.Duration;
import java.util.List;
import java.util.Map;

try (TremulaClient client = TremulaClient.connect("127.0.0.1", 7420)) {
    // TLS:  TremulaClient.builder().host("cache.example.com").port(7420)
    //           .tls(true).connectTimeout(Duration.ofSeconds(5)).build()
    // Unix: TremulaClient.unix("/var/run/tremula.sock")

    String token = System.getenv("TREMULA_TOKEN");
    if (token != null) {
        client.auth(token);
    }

    client.set(
            "sessions.s1",
            Map.of("user", Map.of("name", "Ada"), "views", 0L),
            SetOptions.builder().idleTtlMs(1_800_000L).build()
    );
    client.incr("sessions.s1.views");
    System.out.println(client.get("sessions.s1.user.name")); // Ada

    // Pipeline independent requests in a single write flush
    List<Object> replies = client.pipeline(List.of(
            Request.of("incr", "sessions.s1.views"),
            Request.of("get", "sessions.s1.user.name")
    ));
    System.out.println(replies);
}
```
</Tab>
<Tab title="C#">
```csharp title="ClientUsage.cs"
using Tremula;

await using var client = await TremulaClient.ConnectAsync("127.0.0.1", 7420);
// TLS:  await TremulaClient.ConnectAsync("cache.example.com", 7420, useTls: true, connectTimeout: TimeSpan.FromSeconds(5));
// Unix: await TremulaClient.ConnectUnixAsync("/var/run/tremula.sock");

if (Environment.GetEnvironmentVariable("TREMULA_TOKEN") is { Length: > 0 } token)
{
    await client.AuthAsync(token);
}

await client.SetAsync(
    "sessions.s1",
    new Dictionary<string, object?>
    {
        ["user"] = new Dictionary<string, object?> { ["name"] = "Ada" },
        ["views"] = 0L,
    },
    idleTtlMs: 1_800_000L);
await client.IncrAsync("sessions.s1.views");
Console.WriteLine(await client.GetAsync("sessions.s1.user.name")); // Ada

// Pipeline independent requests in a single write flush
var replies = await client.PipelineAsync([
    new TremulaRequest("incr", "sessions.s1.views"),
    new TremulaRequest("get", "sessions.s1.user.name"),
]);
Console.WriteLine(string.Join(", ", replies));
```
</Tab>
<Tab title="PHP">
```php title="client_usage.php"
<?php

declare(strict_types=1);

use Tremula\Client;
use Tremula\Request;

$client = new Client(host: '127.0.0.1', port: 7420);
// TLS:  new Client(host: 'cache.example.com', port: 7420, tls: true, connectTimeout: 5.0);
// Unix: Client::unix('/var/run/tremula.sock');

try {
    $token = getenv('TREMULA_TOKEN');
    if (is_string($token) && $token !== '') {
        $client->auth($token);
    }

    $client->set('sessions.s1', ['user' => ['name' => 'Ada'], 'views' => 0], idleTtlMs: 1_800_000);
    $client->incr('sessions.s1.views');
    echo $client->get('sessions.s1.user.name') . "\n"; // Ada

    // Pipeline independent requests in a single write flush
    $replies = $client->pipeline([
        new Request('incr', 'sessions.s1.views'),
        new Request('get', 'sessions.s1.user.name'),
    ]);
    var_dump($replies);
} finally {
    $client->close();
}
```
</Tab>
</Tabs>

### Using `ClusterClient`

Give `ClusterClient` one or more seed addresses—it discovers the remaining nodes and slot placement automatically via `cluster.topology`:

<Tabs sync="lang">
<Tab title="Crystal">
```crystal check title="cluster_client_usage.cr"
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
</Tab>
<Tab title="Ruby">
```ruby title="cluster_client_usage.rb"
require "tremula"

Tremula::ClusterClient.open(
  seeds: [["node-0.internal", 7420], ["node-1.internal", 7420]],
  token: ENV["TREMULA_TOKEN"],
  tls: true,
  write_timeout: 15.0
) do |cluster|
  # Direct to slot primary with automatic write_id idempotency across failovers
  cluster.set("sessions.s1.views", 1, consistency: "durable")
  cluster.incr("sessions.s1.views")

  # Read-your-writes for 1,500 ms, then balances eventual reads across in-sync copies
  puts cluster.get("sessions.s1.views")

  # Pipelines fan out in parallel across nodes while preserving per-slot ordering
  results = cluster.pipeline([
    Tremula::Request.new("incr", "sessions.s1.views"),
    Tremula::Request.new("get",  "sessions.s2.user"),
  ])
  p results
end
```
</Tab>
<Tab title="TypeScript">
```ts title="cluster_client_usage.ts"
import { ClusterClient } from "@tremula/client";

const cluster = await ClusterClient.connect({
  seeds: [
    ["node-0.internal", 7420],
    ["node-1.internal", 7420],
  ],
  token: process.env.TREMULA_TOKEN,
  tls: true,
  writeTimeoutMs: 15_000,
});

try {
  // Direct to slot primary with automatic write_id idempotency across failovers
  await cluster.set("sessions.s1.views", 1, { consistency: "durable" });
  await cluster.incr("sessions.s1.views");

  // Read-your-writes for 1,500 ms, then balances eventual reads across in-sync copies
  console.log(await cluster.get("sessions.s1.views"));

  // Pipelines fan out in parallel across nodes while preserving per-slot ordering
  const results = await cluster.pipeline([
    { op: "incr", path: "sessions.s1.views" },
    { op: "get", path: "sessions.s2.user" },
  ]);
  console.log(results);
} finally {
  await cluster.close();
}
```
</Tab>
<Tab title="Rust">
```rust title="cluster_client_usage.rs"
use std::time::Duration;
use tremula::{ClusterClient, ClusterConfig, Request, SetOptions, TlsConfig};

#[tokio::main]
async fn main() -> tremula::Result<()> {
    let mut config = ClusterConfig::new(vec![
        ("node-0.internal".into(), 7420),
        ("node-1.internal".into(), 7420),
    ])
    .with_tls(TlsConfig::new())
    .with_write_timeout(Duration::from_secs(15));
    if let Ok(token) = std::env::var("TREMULA_TOKEN") {
        config = config.with_token(token);
    }

    let cluster = ClusterClient::connect_with_config(config).await?;

    // Direct to slot primary with automatic write_id idempotency across failovers
    cluster
        .set_with_options("sessions.s1.views", 1_i64, SetOptions::new().consistency("durable"))
        .await?;
    cluster.incr("sessions.s1.views", 1).await?;

    // Read-your-writes for 1,500 ms, then balances eventual reads across in-sync copies
    println!("{}", cluster.get("sessions.s1.views").await?);

    // Pipelines fan out in parallel across nodes while preserving per-slot ordering
    let results = cluster
        .pipeline(&[
            Request::new("incr").with_path("sessions.s1.views"),
            Request::new("get").with_path("sessions.s2.user"),
        ])
        .await?;
    println!("{results:?}");

    cluster.close().await;
    Ok(())
}
```
</Tab>
<Tab title="Python">
```python title="cluster_client_usage.py"
import os
from tremula import ClusterClient, Request

with ClusterClient(
    seeds=[("node-0.internal", 7420), ("node-1.internal", 7420)],
    token=os.environ.get("TREMULA_TOKEN"),
    tls=True,
    write_timeout=15.0,
) as cluster:
    # Direct to slot primary with automatic write_id idempotency across failovers
    cluster.set("sessions.s1.views", 1, consistency="durable")
    cluster.incr("sessions.s1.views")

    # Read-your-writes for 1,500 ms, then balances eventual reads across in-sync copies
    print(cluster.get("sessions.s1.views"))

    # Pipelines fan out in parallel across nodes while preserving per-slot ordering
    results = cluster.pipeline([
        Request("incr", "sessions.s1.views"),
        Request("get", "sessions.s2.user"),
    ])
    print(results)
```
</Tab>
<Tab title="Swift">
```swift title="cluster_client_usage.swift"
import Foundation
import Tremula

let cluster = try await TremulaClusterClient.connect(
    seeds: [("node-0.internal", 7420), ("node-1.internal", 7420)],
    token: ProcessInfo.processInfo.environment["TREMULA_TOKEN"],
    tls: true,
    writeTimeout: .seconds(15)
)
defer { cluster.closeSync() }

// Direct to slot primary with automatic write_id idempotency across failovers
try await cluster.set("sessions.s1.views", value: 1, consistency: "durable")
try await cluster.incr("sessions.s1.views")

// Read-your-writes for 1,500 ms, then balances eventual reads across in-sync copies
print(try await cluster.get("sessions.s1.views"))

// Pipelines fan out in parallel across nodes while preserving per-slot ordering
let results = try await cluster.pipeline([
    TremulaRequest("incr", path: "sessions.s1.views"),
    TremulaRequest("get", path: "sessions.s2.user"),
])
print(results)
```
</Tab>
<Tab title="Java">
```java title="ClusterClientUsage.java"
import dev.tremula.Request;
import dev.tremula.SetOptions;
import dev.tremula.TremulaClusterClient;

import java.time.Duration;
import java.util.List;

try (TremulaClusterClient cluster = TremulaClusterClient.builder()
        .addSeed("node-0.internal", 7420)
        .addSeed("node-1.internal", 7420)
        .token(System.getenv("TREMULA_TOKEN"))
        .tls(true)
        .writeTimeout(Duration.ofSeconds(15))
        .build()) {

    // Direct to slot primary with automatic write_id idempotency across failovers
    cluster.set("sessions.s1.views", 1L, SetOptions.builder().consistency("durable").build());
    cluster.incr("sessions.s1.views");

    // Read-your-writes for 1,500 ms, then balances eventual reads across in-sync copies
    System.out.println(cluster.get("sessions.s1.views"));

    // Pipelines fan out in parallel across nodes while preserving per-slot ordering
    List<Object> results = cluster.pipeline(List.of(
            Request.of("incr", "sessions.s1.views"),
            Request.of("get", "sessions.s2.user")
    ));
    System.out.println(results);
}
```
</Tab>
<Tab title="C#">
```csharp title="ClusterClientUsage.cs"
using Tremula;

await using var cluster = await TremulaClusterClient.ConnectAsync(
    seeds: [("node-0.internal", 7420), ("node-1.internal", 7420)],
    token: Environment.GetEnvironmentVariable("TREMULA_TOKEN"),
    useTls: true,
    writeTimeout: TimeSpan.FromSeconds(15));

// Direct to slot primary with automatic write_id idempotency across failovers
await cluster.SetAsync("sessions.s1.views", 1L, consistency: "durable");
await cluster.IncrAsync("sessions.s1.views");

// Read-your-writes for 1,500 ms, then balances eventual reads across in-sync copies
Console.WriteLine(await cluster.GetAsync("sessions.s1.views"));

// Pipelines fan out in parallel across nodes while preserving per-slot ordering
var results = await cluster.PipelineAsync([
    new TremulaRequest("incr", "sessions.s1.views"),
    new TremulaRequest("get", "sessions.s2.user"),
]);
Console.WriteLine(string.Join(", ", results));
```
</Tab>
<Tab title="PHP">
```php title="cluster_client_usage.php"
<?php

declare(strict_types=1);

use Tremula\ClusterClient;
use Tremula\Request;

$cluster = new ClusterClient(
    seeds: [
        ['node-0.internal', 7420],
        ['node-1.internal', 7420],
    ],
    token: getenv('TREMULA_TOKEN') ?: null,
    tls: true,
    writeTimeout: 15.0,
);

try {
    // Direct to slot primary with automatic write_id idempotency across failovers
    $cluster->set('sessions.s1.views', 1, consistency: 'durable');
    $cluster->incr('sessions.s1.views');

    // Read-your-writes for 1,500 ms, then balances eventual reads across in-sync copies
    echo $cluster->get('sessions.s1.views') . "\n";

    // Pipelines fan out in parallel across nodes while preserving per-slot ordering
    $results = $cluster->pipeline([
        new Request('incr', 'sessions.s1.views'),
        new Request('get', 'sessions.s2.user'),
    ]);
    var_dump($results);
} finally {
    $cluster->close();
}
```
</Tab>
</Tabs>

## Object Mapping (Typed Models)

Every official client includes native object mapping on both `Client` and `ClusterClient`. Store a strongly typed model at a root path, mutate individual nested fields surgically (for example `incr("sessions.s1.views")`), and hydrate the updated model back with full type safety:

<Tabs sync="lang">
<Tab title="Crystal">
```crystal title="object_mapping.cr"
require "tremula"

struct CartItem
  include Crystable::Codable
  property sku : String
  property qty : Int64
  def initialize(@sku, @qty); end
end

struct Session
  include Crystable::Codable
  @[Crystable::Field(name: "user_name")]
  property name : String
  property views : Int64
  property cart : Array(CartItem)
  def initialize(@name, @views = 0_i64, @cart = [] of CartItem); end
end

client.set("sessions.s1", Session.new("Ada", 0_i64, [CartItem.new("pen-9", 3_i64)]), idle_ttl_ms: 1_800_000_i64)
client.incr("sessions.s1.views")

session = client.get("sessions.s1", as: Session)
puts "#{session.try(&.name)}: #{session.try(&.views)} views" # => Ada: 1 views
```
</Tab>
<Tab title="Ruby">
```ruby title="object_mapping.rb"
require "tremula"

class CartItem
  include Tremula::Model
  attribute :sku, String
  attribute :qty, Integer, default: 1
end

class Session
  include Tremula::Model
  attribute :name, String, as: "user_name"
  attribute :views, Integer, default: 0
  attribute :cart, Array, of: CartItem, default: -> { [] }
end

client.set("sessions.s1", Session.new(name: "Ada", cart: [CartItem.new(sku: "pen-9", qty: 3)]), idle_ttl_ms: 1_800_000)
client.incr("sessions.s1.views")

session = client.get("sessions.s1", as: Session)
puts "#{session.name}: #{session.views} views" # => Ada: 1 views
```
</Tab>
<Tab title="TypeScript">
```ts title="object_mapping.ts"
import { defineModel, t } from "@tremula/client";

const CartItem = defineModel({
  sku: t.string(),
  qty: t.int(),
});

const Session = defineModel({
  name: t.field("user_name", t.string()),
  views: t.default(t.int(), 0),
  cart: t.array(CartItem),
});

await client.setAs("sessions.s1", { name: "Ada", views: 0, cart: [{ sku: "pen-9", qty: 3 }] }, Session, {
  idleTtlMs: 1_800_000,
});
await client.incr("sessions.s1.views");

const session = await client.getAs("sessions.s1", Session);
console.log(`${session?.name}: ${session?.views} views`); // Ada: 1 views
```
</Tab>
<Tab title="Rust">
```rust title="object_mapping.rs"
use serde::{Deserialize, Serialize};
use tremula::SetOptions;

#[derive(Debug, Serialize, Deserialize)]
struct CartItem {
    sku: String,
    qty: i64,
}

#[derive(Debug, Serialize, Deserialize)]
struct Session {
    #[serde(rename = "user_name")]
    name: String,
    #[serde(default)]
    views: i64,
    cart: Vec<CartItem>,
}

let initial = Session {
    name: "Ada".into(),
    views: 0,
    cart: vec![CartItem { sku: "pen-9".into(), qty: 3 }],
};
client
    .set_typed("sessions.s1", &initial, SetOptions::new().idle_ttl_ms(1_800_000))
    .await?;
client.incr("sessions.s1.views", 1).await?;

let session: Option<Session> = client.get_as("sessions.s1").await?;
if let Some(s) = session {
    println!("{}: {} views", s.name, s.views); // Ada: 1 views
}
```
</Tab>
<Tab title="Python">
```python title="object_mapping.py"
from dataclasses import dataclass, field
from tremula import tremula_field

@dataclass
class CartItem:
    sku: str
    qty: int = 1

@dataclass
class Session:
    name: str = tremula_field(name="user_name")
    views: int = 0
    cart: list[CartItem] = field(default_factory=list)

client.set("sessions.s1", Session(name="Ada", cart=[CartItem("pen-9", 3)]), idle_ttl_ms=1_800_000)
client.incr("sessions.s1.views")

session = client.get_as("sessions.s1", Session)
print(f"{session.name}: {session.views} views")  # Ada: 1 views
```
</Tab>
<Tab title="Swift">
```swift title="object_mapping.swift"
import Tremula

struct CartItem: Codable, Sendable {
    let sku: String
    let qty: Int
}

struct Session: Codable, Sendable {
    let name: String
    var views: Int
    let cart: [CartItem]

    enum CodingKeys: String, CodingKey {
        case name = "user_name"
        case views, cart
    }
}

let initial = Session(name: "Ada", views: 0, cart: [CartItem(sku: "pen-9", qty: 3)])
try await client.set("sessions.s1", encodable: initial, idleTtlMs: 1_800_000)
try await client.incr("sessions.s1.views")

if let session = try await client.get("sessions.s1", as: Session.self) {
    print("\(session.name): \(session.views) views") // Ada: 1 views
}
```
</Tab>
<Tab title="Java">
```java title="ObjectMapping.java"
import dev.tremula.SetOptions;
import dev.tremula.TremulaField;

import java.util.List;

record CartItem(String sku, int qty) {}

record Session(
        @TremulaField("user_name") String name,
        long views,
        List<CartItem> cart
) {}

Session initial = new Session("Ada", 0L, List.of(new CartItem("pen-9", 3)));
client.setObject("sessions.s1", initial, SetOptions.builder().idleTtlMs(1_800_000L).build());
client.incr("sessions.s1.views");

Session session = client.get("sessions.s1", Session.class);
System.out.println(session.name() + ": " + session.views() + " views"); // Ada: 1 views
```
</Tab>
<Tab title="C#">
```csharp title="ObjectMapping.cs"
using System.Text.Json.Serialization;
using Tremula;

record CartItem(string Sku, int Qty);

record Session(
    [property: JsonPropertyName("user_name")] string Name,
    long Views,
    List<CartItem> Cart);

var initial = new Session("Ada", 0, [new CartItem("pen-9", 3)]);
await client.SetObjectAsync("sessions.s1", initial, idleTtlMs: 1_800_000L);
await client.IncrAsync("sessions.s1.views");

var session = await client.GetAsync<Session>("sessions.s1");
Console.WriteLine($"{session?.Name}: {session?.Views} views"); // Ada: 1 views
```
</Tab>
<Tab title="PHP">
```php title="object_mapping.php"
<?php

declare(strict_types=1);

use Tremula\Attribute\TremulaArray;
use Tremula\Attribute\TremulaField;

final readonly class CartItem
{
    public function __construct(
        public string $sku,
        public int $qty = 1,
    ) {}
}

final readonly class Session
{
    public function __construct(
        #[TremulaField(name: 'user_name')]
        public string $name,
        public int $views = 0,
        #[TremulaArray(CartItem::class)]
        public array $cart = [],
    ) {}
}

$initial = new Session(name: 'Ada', cart: [new CartItem('pen-9', 3)]);
$client->setObject('sessions.s1', $initial, idleTtlMs: 1_800_000);
$client->incr('sessions.s1.views');

$session = $client->getAs('sessions.s1', Session::class);
echo "{$session->name}: {$session->views} views\n"; // Ada: 1 views
```
</Tab>
</Tabs>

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
| `call <object>.<method> [json]` | `call sales.shoes.reserve {"quantity": 2}` | Call a [method of an object](/guides/objects/) |
| `gates [path]` | `gates orders` | Ask the [gates](/guides/gates/) about what is there already |
| `plugin attach\|rollback\|detach\|list\|put\|prune` | `plugin attach orders.* order gate.wasm` | [Manage plugins](/guides/gates/#attaching-it) |
| `info` / `metrics` / `top` | `top` | Inspect server stats, metrics, and largest subtrees |
| `cluster` / `drain [node]` / `upgrade` / `save [all]` | `cluster` | Cluster inspection and administration |
| `help` / `exit` | `exit` | Show help or leave the shell |

## Prepared Paths & Binary Path IR

By default, every wire request sends the `path` as a CBOR text string that the server parses on each call. For hot loops—and for safely binding untrusted user input—Tremula supports two binary path formats sent in the same `path` slot as a CBOR byte string:

1. **Connection-Scoped Prepared Handles (`"PH"`):** Supported across **all 9 official clients** via `prepare_path` / `preparePath`. Registers a path template on the current connection and returns a **6-byte handle** (`"PH"` + 4-byte ID).
   - Cuts wire size down to 6 bytes per call even for complex filter queries.
   - Each connection holds up to **256** prepared handles (LRU eviction when full).
   - When a cluster node forwards a `"PH"` request to another node, it automatically materializes the handle to stateless `"PI"`.
2. **Stateless Binary Path IR (`"PI"`):** Pre-compiled binary path plans passed directly as raw bytes. In Crystal, compile plans client-side with `Pathological::Plan.compile(...)`; every other SDK also accepts raw `"PI"` byte strings anywhere a prepared handle is accepted.
   - Eliminates server-side text parsing on every request.
   - Simple key-only plans execute on Tremula's zero-allocation fast path.
   - Stateless: works across any connection and forwards across cluster nodes as-is.
3. **Positional Parameters (`$0`, `$1`, ...):** Both `"PH"` handles and `"PI"` plans support `$0`, `$1`, ... in key segments, list indices, and filter predicates, bound via `params` (scalars: string, int64, float64, bool, or null).

<Tabs sync="lang">
<Tab title="Crystal">
```crystal title="prepared_paths.cr"
# Option A: Stateless Binary Path IR ("PI") compiled once in the client via pathological
plan = Pathological::Plan.compile("sessions.$0.cart[?(@.qty > $1)].sku")
skus = client.get(plan, params: ["s1", 1_i64])

# Option B: Connection-scoped 6-byte Prepared Handle ("PH")
handle = client.prepare_path("sessions.$0.cart[?(@.qty > $1)].sku")
skus_s1 = client.get(handle, params: ["s1", 1_i64])
skus_s2 = client.get(handle, params: ["s2", 5_i64])

# Key-only plans and handles also work with writes like `set`, `incr`, and `del`
views_plan = Pathological::Plan.compile("sessions.$0.views")
client.incr(views_plan, params: ["s1"])
```
</Tab>
<Tab title="Ruby">
```ruby title="prepared_paths.rb"
# Connection-scoped 6-byte Prepared Handle ("PH")
handle = client.prepare_path("sessions.$0.cart[?(@.qty > $1)].sku")
skus_s1 = client.get(handle, params: ["s1", 1])
skus_s2 = client.get(handle, params: ["s2", 5])

# Key-only handles (or raw "PI" binary bytes) also work with writes like `set`, `incr`, and `del`
views_handle = client.prepare_path("sessions.$0.views")
client.incr(views_handle, params: ["s1"])
```
</Tab>
<Tab title="TypeScript">
```ts title="prepared_paths.ts"
// Connection-scoped 6-byte Prepared Handle ("PH")
const handle = await client.preparePath("sessions.$0.cart[?(@.qty > $1)].sku");
const skusS1 = await client.get(handle, { params: ["s1", 1] });
const skusS2 = await client.get(handle, { params: ["s2", 5] });

// Key-only handles (or raw "PI" Uint8Array bytes) also work with writes like `set`, `incr`, and `del`
const viewsHandle = await client.preparePath("sessions.$0.views");
await client.incr(viewsHandle, 1, { params: ["s1"] });
```
</Tab>
<Tab title="Rust">
```rust title="prepared_paths.rs"
use tremula::Value;

// Connection-scoped 6-byte Prepared Handle ("PH")
let handle = client
    .prepare_path("sessions.$0.cart[?(@.qty > $1)].sku")
    .await?;
let skus_s1 = client
    .call_plan("get", &handle, None, Some(vec![Value::from("s1"), Value::from(1_i64)]), None)
    .await?;
let skus_s2 = client
    .call_plan("get", &handle, None, Some(vec![Value::from("s2"), Value::from(5_i64)]), None)
    .await?;

// Key-only handles (or raw "PI" bytes) also work with writes like `set`, `incr`, and `del`
let views_handle = client.prepare_path("sessions.$0.views").await?;
client
    .call_plan("incr", &views_handle, None, Some(vec![Value::from("s1")]), None)
    .await?;
```
</Tab>
<Tab title="Python">
```python title="prepared_paths.py"
# Connection-scoped 6-byte Prepared Handle ("PH")
handle = client.prepare_path("sessions.$0.cart[?(@.qty > $1)].sku")
skus_s1 = client.get(handle, params=["s1", 1])
skus_s2 = client.get(handle, params=["s2", 5])

# Key-only handles (or raw "PI" bytes) also work with writes like `set`, `incr`, and `delete`
views_handle = client.prepare_path("sessions.$0.views")
client.incr(views_handle, params=["s1"])
```
</Tab>
<Tab title="Swift">
```swift title="prepared_paths.swift"
// Connection-scoped 6-byte Prepared Handle ("PH")
let handle = try await client.preparePath("sessions.$0.cart[?(@.qty > $1)].sku")
let skusS1 = try await client.get(planBytes: handle, params: ["s1", 1])
let skusS2 = try await client.get(planBytes: handle, params: ["s2", 5])

// Key-only handles (or raw "PI" Data bytes) also work with writes like `set`, `incr`, and `del`
let viewsHandle = try await client.preparePath("sessions.$0.views")
try await client.incr(planBytes: viewsHandle, params: ["s1"])
```
</Tab>
<Tab title="Java">
```java title="PreparedPaths.java"
import java.util.List;

// Connection-scoped 6-byte Prepared Handle ("PH")
byte[] handle = client.preparePath("sessions.$0.cart[?(@.qty > $1)].sku");
Object skusS1 = client.get(handle, List.of("s1", 1L));
Object skusS2 = client.get(handle, List.of("s2", 5L));

// Key-only handles (or raw "PI" byte[] plans) also work with writes like `set`, `incr`, and `del`
byte[] viewsHandle = client.preparePath("sessions.$0.views");
client.incr(viewsHandle, 1L, List.of("s1"), null);
```
</Tab>
<Tab title="C#">
```csharp title="PreparedPaths.cs"
// Connection-scoped 6-byte Prepared Handle ("PH")
byte[] handle = await client.PreparePathAsync("sessions.$0.cart[?(@.qty > $1)].sku");
var skusS1 = await client.GetAsync(handle, @params: ["s1", 1L]);
var skusS2 = await client.GetAsync(handle, @params: ["s2", 5L]);

// Key-only handles (or raw "PI" byte[] plans) also work with writes like `SetAsync`, `IncrAsync`, and `DelAsync`
byte[] viewsHandle = await client.PreparePathAsync("sessions.$0.views");
await client.IncrAsync(viewsHandle, @params: ["s1"]);
```
</Tab>
<Tab title="PHP">
```php title="prepared_paths.php"
<?php

// Connection-scoped 6-byte Prepared Handle ("PH")
$handle = $client->preparePath('sessions.$0.cart[?(@.qty > $1)].sku');
$skusS1 = $client->get($handle, params: ['s1', 1]);
$skusS2 = $client->get($handle, params: ['s2', 5]);

// Key-only handles (or raw "PI" Bytes plans) also work with writes like `set`, `incr`, and `del`
$viewsHandle = $client->preparePath('sessions.$0.views');
$client->incr($viewsHandle, params: ['s1']);
```
</Tab>
</Tabs>

### Handling Reconnection & `UNKNOWNPLAN`

Because `"PH"` handles are scoped to a single connection (and LRU-evicted after 256 handles per connection), a reconnected socket or an evicted slot will respond with error code **`UNKNOWNPLAN`**. Wrap hot prepared-handle calls in a small helper that re-prepares automatically on `UNKNOWNPLAN`:

<Tabs sync="lang">
<Tab title="Crystal">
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
</Tab>
<Tab title="Ruby">
```ruby title="prepared_handle_recovery.rb"
class QueryCache
  def initialize(client, template)
    @client = client
    @template = template
    @handle = nil
  end

  def run(params)
    @handle ||= @client.prepare_path(@template)
    @client.get(@handle, params: params)
  rescue Tremula::ClientError => ex
    raise unless ex.code == "UNKNOWNPLAN"
    @handle = @client.prepare_path(@template)
    @client.get(@handle, params: params)
  end
end
```
</Tab>
<Tab title="TypeScript">
```ts title="prepared_handle_recovery.ts"
import { Client, ClientError, type TremulaValue } from "@tremula/client";

class QueryCache {
  private handle: Buffer | null = null;

  constructor(
    private readonly client: Client,
    private readonly template: string,
  ) {}

  async run(params: TremulaValue[]): Promise<TremulaValue> {
    this.handle ??= await this.client.preparePath(this.template);
    try {
      return await this.client.get(this.handle, { params });
    } catch (err) {
      if (!(err instanceof ClientError) || err.code !== "UNKNOWNPLAN") {
        throw err;
      }
      this.handle = await this.client.preparePath(this.template);
      return this.client.get(this.handle, { params });
    }
  }
}
```
</Tab>
<Tab title="Rust">
```rust title="prepared_handle_recovery.rs"
use tremula::{Client, Value};

struct QueryCache {
    client: Client,
    template: String,
    handle: Option<Vec<u8>>,
}

impl QueryCache {
    fn new(client: Client, template: impl Into<String>) -> Self {
        Self { client, template: template.into(), handle: None }
    }

    async fn run(&mut self, params: Vec<Value>) -> tremula::Result<Value> {
        let handle = match &self.handle {
            Some(h) => h.clone(),
            None => {
                let h = self.client.prepare_path(&self.template).await?;
                self.handle = Some(h.clone());
                h
            }
        };
        match self.client.call_plan("get", &handle, None, Some(params.clone()), None).await {
            Ok(val) => Ok(val),
            Err(err) if err.code() == Some("UNKNOWNPLAN") => {
                let fresh = self.client.prepare_path(&self.template).await?;
                self.handle = Some(fresh.clone());
                self.client.call_plan("get", &fresh, None, Some(params), None).await
            }
            Err(err) => Err(err),
        }
    }
}
```
</Tab>
<Tab title="Python">
```python title="prepared_handle_recovery.py"
from typing import Any
from tremula import Client, ClientError

class QueryCache:
    def __init__(self, client: Client, template: str) -> None:
        self._client = client
        self._template = template
        self._handle: bytes | None = None

    def run(self, params: list[Any]) -> Any:
        if self._handle is None:
            self._handle = self._client.prepare_path(self._template)
        try:
            return self._client.get(self._handle, params=params)
        except ClientError as ex:
            if ex.code != "UNKNOWNPLAN":
                raise
            self._handle = self._client.prepare_path(self._template)
            return self._client.get(self._handle, params=params)
```
</Tab>
<Tab title="Swift">
```swift title="prepared_handle_recovery.swift"
import Foundation
import Tremula

actor QueryCache {
    private let client: TremulaClient
    private let template: String
    private var handle: Data?

    init(client: TremulaClient, template: String) {
        self.client = client
        self.template = template
    }

    func run(params: [TremulaValue]) async throws -> TremulaValue {
        let current: Data
        if let existing = handle {
            current = existing
        } else {
            current = try await client.preparePath(template)
            handle = current
        }
        do {
            return try await client.get(planBytes: current, params: params)
        } catch let err as TremulaError where err.code == "UNKNOWNPLAN" {
            let fresh = try await client.preparePath(template)
            handle = fresh
            return try await client.get(planBytes: fresh, params: params)
        }
    }
}
```
</Tab>
<Tab title="Java">
```java title="QueryCache.java"
import dev.tremula.TremulaClient;
import dev.tremula.TremulaClientException;

import java.util.List;

final class QueryCache {
    private final TremulaClient client;
    private final String template;
    private volatile byte[] handle;

    QueryCache(TremulaClient client, String template) {
        this.client = client;
        this.template = template;
    }

    Object run(List<?> params) {
        byte[] current = this.handle;
        if (current == null) {
            current = this.handle = client.preparePath(template);
        }
        try {
            return client.get(current, params);
        } catch (TremulaClientException ex) {
            if (!"UNKNOWNPLAN".equals(ex.getCode())) {
                throw ex;
            }
            current = this.handle = client.preparePath(template);
            return client.get(current, params);
        }
    }
}
```
</Tab>
<Tab title="C#">
```csharp title="QueryCache.cs"
using Tremula;

sealed class QueryCache(TremulaClient client, string template)
{
    private byte[]? _handle;

    public async Task<object?> RunAsync(IList<object?> parameters, CancellationToken ct = default)
    {
        _handle ??= await client.PreparePathAsync(template, ct);
        try
        {
            return await client.GetAsync(_handle, @params: parameters, ct: ct);
        }
        catch (TremulaClientException ex) when (ex.Code == "UNKNOWNPLAN")
        {
            _handle = await client.PreparePathAsync(template, ct);
            return await client.GetAsync(_handle, @params: parameters, ct: ct);
        }
    }
}
```
</Tab>
<Tab title="PHP">
```php title="QueryCache.php"
<?php

declare(strict_types=1);

use Tremula\Bytes;
use Tremula\Client;
use Tremula\Exception\ClientException;

final class QueryCache
{
    private ?Bytes $handle = null;

    public function __construct(
        private readonly Client $client,
        private readonly string $template,
    ) {}

    /** @param list<mixed> $params */
    public function run(array $params): mixed
    {
        $this->handle ??= $this->client->preparePath($this->template);
        try {
            return $this->client->get($this->handle, params: $params);
        } catch (ClientException $ex) {
            if ($ex->getErrorCode() !== 'UNKNOWNPLAN') {
                throw $ex;
            }
            $this->handle = $this->client->preparePath($this->template);
            return $this->client->get($this->handle, params: $params);
        }
    }
}
```
</Tab>
</Tabs>

For the exact byte-level format of `"PI"` and `"PH"` payloads, see [Wire Protocol Specification — Paths](/reference/protocol/#paths).
