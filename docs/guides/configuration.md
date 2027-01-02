---
title: Server Configuration & Security
description: Minimal and production YAML configurations, CLI flags, HTTP admin endpoints, prefix-scoped ACL token files, TLS, and live secret rotation.
---

Tremula can be configured through a strict YAML file (`--config tremula.yml`), CLI flags (which override YAML values), or both. Unknown YAML keys are rejected at startup so typos fail fast rather than silently falling back to defaults.

## Minimal Working Configuration

For local development or a simple standalone cache with metrics enabled:

```yaml title="tremula-dev.yml"
host: 127.0.0.1
port: 7420
admin_host: 127.0.0.1
admin_port: 9090
shard_depths:
  sessions: 2
```

Start the server with:

```bash
tremula --config tremula-dev.yml
```

## Production Cluster Configuration

A complete production node configuration with S3 durability, memory eviction, ACLs, TLS, graceful draining, and Prometheus metrics on `:9090`:

```yaml title="tremula-prod.yml"
host: 0.0.0.0
port: 7420
admin_host: 127.0.0.1
admin_port: 9090
workers: 4

# Sharding (pinned in the cluster manifest when first initializing the store)
slots: 256
default_depth: 1
shard_depths:
  sessions: 2
  tenants: 2

# Clustering & durability
store: s3://my-bucket/tremula-prod
replication_factor: 2
write_consistency: durable
drain_on_shutdown: true

# Memory & client limits
max_memory: 2147483648
eviction: allkeys-lru
max_connections: 4096
idle_timeout_s: 300

# Security & TLS (reloaded automatically every 10s and on SIGHUP)
acl_file: /etc/tremula/tokens.txt
tls_cert: /etc/tremula/tls.crt
tls_key: /etc/tremula/tls.key
peer_tls: true
```

## CLI Flags & YAML Reference

### Network, Workers, and Limits

| CLI Flag | YAML Key | Default | Values | Description |
|---|---|---|---|---|
| `-c`, `--config=FILE` | — | — | file path | Load strict YAML configuration file. |
| `-h`, `--host=HOST` | `host` | `127.0.0.1` | IP / hostname | Bind address (also overridable via `TREMULA_HOST`). |
| `-p`, `--port=PORT` | `port` | `7420` | port | TCP listen port for the binary wire protocol. |
| `--admin-host=HOST` | `admin_host` | `127.0.0.1` | IP / hostname | Bind address for the HTTP admin server. |
| `--admin-port=PORT` | `admin_port` | disabled | port | Enable HTTP admin server (`/healthz`, `/readyz`, `/metrics`). Recommended: `9090`. |
| `-w`, `--workers=N` | `workers` | CPU count | `>= 1` | Parallel worker threads when built with `-Dexecution_context`. |
| `--max-memory=BYTES` | `max_memory` | `0` (unlimited) | `>= 0` | Byte budget for stored data (including replicas). See [Sizing](/guides/operations/#sizing). |
| `--eviction=POLICY` | `eviction` | `noeviction` | `noeviction`, `allkeys-lru`, `volatile-ttl` | Eviction policy when `max_memory` is reached. |
| `--max-connections=N` | `max_connections` | `0` (unlimited) | `0..Int32::MAX` | Maximum concurrent client connections (cluster peers always admitted via a 256-slot reserve). |
| `--max-requests-per-second=N` | `max_requests_per_second` | `0` (unlimited) | `0..100_000_000` | Per-client rate limit (1 unit per 16 KiB; 1s burst). Clients wait rather than erroring. |
| `--max-request-bytes=N` | `max_request_bytes` | `67_108_864` (64 MiB) | `1024..67_108_864` | Reject larger requests with `TOOBIG` while keeping the connection open. |
| `--idle-timeout=SECS` | `idle_timeout_s` | disabled | seconds | Disconnect idle clients after N seconds of inactivity. |

### Sharding and Cluster Creation

<Note title="Manifest-pinned settings">
`--slots`, `--default-depth`, `--shard-depth`, `--lease-ttl`, and `--failover-timeout` are written into the cluster manifest when the first node initializes a new object store. Subsequent nodes inherit the manifest's values automatically.
</Note>

| CLI Flag | YAML Key | Default | Values | Description |
|---|---|---|---|---|
| `--slots=N` | `slots` | `256` | `1..65_536` | Number of slots. Change later via `tremula restore --slots=N`. |
| `--default-depth=N` | `default_depth` | `1` | `>= 1` | Default leading path keys forming an ownership root. |
| `--shard-depth=PREFIX=N` | `shard_depths` | `{}` | map | Repeatable per-prefix depth override, e.g. `--shard-depth=sessions=2`. |
| `--lease-ttl=MS` | `lease_ttl_ms` | `10_000` | `500..3_600_000` | Node lease duration (ms) in the object store. |
| `--failover-timeout=MS` | `failover_timeout_ms` | `60` | `20..60_000` | Silence duration (ms) before a majority elects new primaries. |

### Clustering, Durability, and Local Journal

| CLI Flag | YAML Key | Default | Values | Description |
|---|---|---|---|---|
| `--store=URI` | `store` | disabled | `file://`, `s3://`, `gs://`, `az://`, `mem://` | Object store URI. Nodes sharing the same URI auto-form a cluster. |
| `--node-name=NAME` | `node_name` | `host:port` | string | Human-readable node name (`cluster.drain`, topology). |
| `--advertise-host=HOST` | `advertise_host` | bind host | IP / hostname | Address advertised to peers and `ClusterClient`. |
| `--advertise-port=PORT` | `advertise_port` | bind port | port | Port advertised to peers and `ClusterClient`. |
| `--advertise-tls-name=NAME` | `advertise_tls_name` | `nil` | hostname | Expected TLS server name when different from `advertise_host`. |
| `--replication-factor=N` | `replication_factor` | `2` | `1..16` | Total in-memory copies per slot (primary + replicas). |
| `--write-consistency=LEVEL` | `write_consistency` | `durable` | `eventual`, `replicated`, `durable` | Default write confirmation level. |
| `--flush-interval=MS` | `flush_interval_ms` | `20` | `1..3_600_000` | Minimum interval between batched uploads for non-durable writes. |
| `--checkpoint-interval=SECS` | `checkpoint_interval_s` | `300` | `1..86_400` | Full slot snapshot interval to the object store. |
| `--journal=DIR` | `journal` | `tremula-journal/<port>` | directory path | Per-node local disk directory for writes not yet in the object store. |
| `--no-journal` | `journal_enabled: false` | enabled with `--store` | bool | Disable local disk journal. |
| `--journal-sync` | `journal_sync` | `false` | bool | `fsync` local journal on every primary write. |
| `--recovery-wait=SECS` | `recovery_wait_s` | `0` | `0..86_400` | How long slots wait for a down node whose journal may hold newer writes. |
| `--store-timeout=MS` | `store_timeout_ms` | `2_000` | `100..3_600_000` | Store outage duration before `durable` writes fail fast with `NOSTORE`. |
| `--write-timeout=MS` | `write_timeout_ms` | `15_000` | `100..86_400_000` | Maximum wait for write confirmation before returning `TIMEOUT`. |
| `--drain-on-shutdown` | `drain_on_shutdown` | `false` | bool | On `SIGTERM`/`SIGINT`, drain slots to peers (up to 120s) before closing. |

### Plugins

What is attached to paths belongs to the cluster, and [`plugin attach`](/guides/gates/#attaching-it) changes it without a restart. These options are only for a new cluster, or for a single node to develop with. Later, they have no effect but a warning.

| CLI Flag | YAML Key | Default | Description |
|---|---|---|---|
| `--object-class=PATTERN=FILE` | `object_classes` | `[]` | [Gate](/guides/gates/) or [class](/guides/objects/) for the objects that match, e.g. `orders.*=order_gate.wasm`. Can be followed by `,settings=FILE`, `,mode=report`, and `,name=NAME`. Repeatable; needs `--store`. |
| `--methods-only=PATTERN` | `methods_only` | `[]` | Objects that only methods can change. Repeatable; needs `--store`. |
| `--object-instructions=N` | `object_instructions` | `10_000_000` | Instructions that one call or decision of these plugins may take. |
| `--object-isolation` | `object_isolation` | `false` | Fresh memory for each call, which takes about 1 ms more. |

### Security and TLS Flags

| CLI Flag | YAML Key | Default | Description |
|---|---|---|---|
| `--acl-file=FILE` | `acl_file` | `nil` | Path to newline-delimited ACL token file (hot-reloaded every 10s and on `SIGHUP`). |
| `--acl=SPEC` | `acls` | `[]` | Repeatable inline ACL spec (prefer `--acl-file` so secrets stay out of `ps`). |
| `--allow-unauthenticated` | `allow_unauthenticated` | `false` | Required to bind a non-loopback `--host` without tokens. |
| `--tls-cert=FILE` | `tls_cert` | `nil` | Server TLS certificate chain PEM (hot-reloaded). |
| `--tls-key=FILE` | `tls_key` | `nil` | Server TLS private key PEM (hot-reloaded). |
| `--peer-tls` | `peer_tls` | `false` | Use TLS for inter-node peer connections. |
| `--peer-tls-ca=FILE` | `peer_tls_ca` | `nil` | Custom CA PEM for verifying peer certificates (implies `--peer-tls`; hot-reloaded). |
| `--peer-secret-file=FILE` | `peer_secret_file` | `nil` | File of shared peer secrets (first line sent, all lines accepted; `@store` selects the store secret; hot-reloaded). |

### Process Signals

- **`SIGTERM` / `SIGINT`**: Graceful shutdown (drains slots first if `--drain-on-shutdown` is enabled, up to 120s; a second signal aborts the drain and exits immediately).
- **`SIGHUP`**: Immediately reloads `--acl-file`, `--tls-cert`, `--tls-key`, `--peer-tls-ca`, and `--peer-secret-file`.

## HTTP Admin Endpoints

Enabled by setting `--admin-port` (for example `9090`). The admin server is unauthenticated—bind `--admin-host` to `127.0.0.1` or an internal pod network interface only.

| Endpoint | Success | Failure | Response Body |
|---|---|---|---|
| `GET /healthz` | `200 OK` | — | `{"status":"ok","node_id":<string\|null>,"version":"<ver>"}` |
| `GET /readyz` | `200 OK` | `503` while loading or closing | `{"status":"ready","connections":N,"slots":N}` |
| `GET /metrics` | `200 OK` | — | Prometheus text exposition (`0.0.4`) |

## ACL Token File Format

Tremula refuses to bind a non-loopback interface (`0.0.0.0`, LAN IP) unless you configure authentication (`--acl-file` / `--acl`) or explicitly opt in with `--allow-unauthenticated`.

Each non-empty, non-comment (`#`) line in `--acl-file` defines one token:

```text
TOKEN:NAME:PREFIX=PERMS[,PREFIX2=PERMS...]
sha256:HEX_DIGEST:NAME:PREFIX=PERMS[,PREFIX2=PERMS...]
```

- **Permissions:**
  - `r` — Read (`get`, `exists`, `children`, `index.query`, `info`, `metrics`, etc.)
  - `w` — Write (`set`, `merge`, `incr`, `del`, `batch`, `lease.*`, etc.)
  - `c` — Call [methods of objects](/guides/objects/) (`call`; `w` doesn't include it)
  - `s` — Subscribe (`stream.follow`, `watch`, `live_query`)
  - `a` — Admin (implies `r`, `w`, `c`, `s`, plus `flush`, `save`, `shard.set_depth`, `index.create`/`drop`, and, when granted on `*`, `plugin.*` and `cluster.*`)
- **Permissions of single users:** Tokens are for applications. To decide by user and by what is in an object, use [gates and identities](/guides/gates/#identities).
- **Prefixes:** `*` or `.` matches the entire tree; a prefix like `sessions` matches `sessions`, `sessions.*`, and `sessions[*]`.
- **Pre-hashed tokens (recommended):** Store only the 64-character lowercase SHA-256 hex digest (`sha256:...`) so plaintext tokens never sit on server disks:

```bash
# Generate a random token and its SHA-256 hash
TOKEN=$(openssl rand -hex 24)
HASH=$(printf '%s' "$TOKEN" | shasum -a 256 | awk '{print $1}')
echo "Client token: $TOKEN"
echo "ACL line:     sha256:${HASH}:web:sessions=rws,config=r"
```

Example `/etc/tremula/tokens.txt`:

```text title="tokens.txt"
# Web application: read/write/subscribe under sessions, read-only under config
sha256:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855:web:sessions=rws,config=r

# Operator / CI admin token: full access including cluster.* commands
sha256:8f434346648f6b96df89dda901c5176b10a6d83961dd3c1ac88b59b2dc327aa4:ops:*=rwsa
```

Unauthenticated connections are capped at 64 KiB frame payloads and closed if they do not authenticate within 10 seconds.

## TLS & Live Secret Rotation

- **Client TLS:** Pass `--tls-cert` and `--tls-key` to encrypt client connections. Connect with `Tremula::Client.new(host, port, tls: true)` or `tremula shell --tls`.
- **Peer TLS:** Add `--peer-tls` (and `--peer-tls-ca` if using a private CA) to encrypt node-to-node replication and control traffic.
- **Zero-downtime rotation:** Tremula polls `--acl-file`, `--tls-cert`, `--tls-key`, `--peer-tls-ca`, and `--peer-secret-file` every **10 seconds** and reloads immediately on **`SIGHUP`**. If a reload encounters a syntax or certificate error, Tremula keeps the previous valid secrets active and sets `tremula_secrets_failing = 1`.

For step-by-step rotation procedures (tokens, CAs, and peer secrets), see [Live Rotation in the Operations Runbook](/guides/operations/#live-rotation-of-tokens-certificates--secrets).
