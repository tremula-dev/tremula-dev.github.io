---
title: Command Reference
description: Complete reference for every Tremula client, subscription, index, sharding, and cluster administration command, including parameters, options, return shapes, ACL permissions, and error codes.
---

Every request in Tremula is a CBOR array `[op, path?, value?, opts?]` sent inside a framed request (see the [Wire Protocol Specification](../protocol/) for wire encoding and hex test vectors). This reference documents every client and administrative operation supported by Tremula, including parameters, options, defaults, return shapes, ACL permissions, batchability, and error conditions.

## Quick Command Finder

| Task | Commands | Guide |
|---|---|---|
| **Read, write & merge tree nodes** | `get`, `get_meta`, `set`, `merge`, `del`, `exists`, `type`, `children` | [The Tree & Data Types](../../guides/data-model/) |
| **Counters & booleans** | `incr`, `decr`, `incr_float`, `toggle` | [The Tree & Data Types](../../guides/data-model/) |
| **Expirations & sliding TTLs** | `expire`, `persist`, `touch`, `pttl` | [Expiration & Eviction](../../guides/expiration-and-eviction/) |
| **Atomic multi-path transactions** | `batch` *(with `guards`)* | [Batches & Optimistic Concurrency](../../guides/transactions-and-versioning/) |
| **Distributed locks** | `lease.acquire`, `lease.renew`, `lease.release` | [Distributed Leases](../../guides/leases/) |
| **Lists, sets & leaderboards** | `list.*`, `set.*`, `zset.*` | [Lists, Sets, Sorted Sets & Analytics](../../guides/specialized-structures/) |
| **Event logs & worker groups** | `stream.add`, `stream.range`, `stream.trim`, `stream.group.*` | [Streams & Consumer Groups](../../guides/streams/) |
| **Analytics & bitmaps** | `bloom.*`, `hll.*`, `ts.*`, `bit.*` | [Lists, Sets, Sorted Sets & Analytics](../../guides/specialized-structures/) |
| **Live push subscriptions** | `stream.follow`, `watch`, `live_query`, `unsubscribe` | [Live Subscriptions](../../guides/subscriptions/) |
| **Equality secondary indexes** | `index.create`, `index.query`, `index.list`, `index.drop` | [Secondary Indexes](../../guides/indexes/) |
| **Methods, gates & plugins** | `call`, `gate.check`, `plugin.*` | [Gates](../../guides/gates/), [Objects with Methods](../../guides/objects/) |
| **Auth, prepared paths & diagnostics** | `ping`, `hello`, `auth`, `path.prepare`, `info`, `metrics`, `memory.*` | [Clients, Shell & Prepared Paths](../../guides/clients/) |
| **Sharding & cluster administration** | `shard.*`, `cluster.topology`, `cluster.drain`, `cluster.upgrade`, `save` | [Running a Cluster](../../guides/clustering/) |

### Sections

- [Common Rules and Options](#common-rules-and-options)
- [Tree and Document Operations](#tree-and-document-operations)
- [Atomic Batches and Guards](#atomic-batches-and-guards)
- [Distributed Leases](#distributed-leases)
- [Lists](#lists)
- [Sets](#sets)
- [Sorted Sets](#sorted-sets)
- [Streams and Consumer Groups](#streams-and-consumer-groups)
- [Bloom Filters](#bloom-filters)
- [HyperLogLogs](#hyperloglogs)
- [Time Series](#time-series)
- [Bitmaps](#bitmaps)
- [Subscriptions](#subscriptions)
- [Secondary Indexes](#secondary-indexes)
- [Connection, Server, and Memory](#connection-server-and-memory)
- [Sharding and Slot Routing](#sharding-and-slot-routing)
- [Cluster Administration](#cluster-administration)
- [Error Codes](#error-codes)

---

## Common Rules and Options

### Common options (`consistency`, `write_id`, and `params`)

All data operations (every batchable operation plus `batch`, `children`, `flush`, and `index.query`) accept two cluster options in `opts`, plus `params` when using pre-compiled binary path plans:

- **`params`** (`array` of `text | int | float | bool | null`):
  - Binds positional parameter slots (`$0`, `$1`, ...) in a pre-compiled Binary Path IR (`"PI"`) plan or prepared path handle (`"PH"`).
  - Passing `params` with a plain text path fails with `BADREQUEST`.
- **`consistency`** (`text`):
  - For **writes** (cluster mode only; standalone rejects `replicated` and `durable`):
    - `"durable"` (default unless `--write-consistency` overrides): waits until the write is stored in the object store.
    - `"replicated"`: waits until every in-sync replica has applied it (or the object store if there is no in-sync replica).
    - `"eventual"`: replies once the primary has applied it (and written it to its local journal if enabled).
  - For **reads**:
    - `"eventual"` (default): answered by the primary or any up-to-date replica (within ~1 second of the primary).
    - `"primary"`: answered only by the slot's primary so it reflects all confirmed writes.
  - Inside a `batch`, `consistency` goes on the outer `batch` request, never on nested operations.
- **`identity`** (any value but null, at most 8 KiB; for every operation): the user on whose behalf the application sends this, for [gates and methods](../../guides/gates/#identities). Not inside a batch. `NOPERM` for admin commands.
- **`write_id`** (`array`: `[session : text, number : int, oldest : int]`):
  - Accepted on **write** operations in cluster mode for idempotent retries after connection loss or failover (rejected on reads, inside nested batch ops, or on standalone servers).
  - `session` is a 1–64 byte client-unique string; `number` is strictly increasing per session; `oldest` (<= `number`) lets the server garbage-collect older remembered results. Results are retained for 1 hour (up to 4,096 active sessions per slot).

### ACL permissions

When authentication is enabled (`--acl-file` / `--acl`), every operation requires one of five prefix-scoped permissions on every path it touches (including `sources`, batch operations, and batch guards):
- **Public (no auth required):** `ping`, `hello`, `auth`
- **Auth only (any valid token):** `unsubscribe`, `path.prepare`
- **Read (`r`):** read-only data operations, `index.list`, `index.query`, `info`, `metrics`, `dbsize`, `memory.*`, `shard.rules`, `shard.route`, `shard.stats`
- **Write (`w`):** all mutating data operations, `batch`, `lease.*`, `stream.group.*` writes
- **Call (`c`):** `call`. `w` doesn't include it, nor the other way round
- **Subscribe (`s`):** `stream.follow`, `watch`, `live_query`
- **Admin (`a`):** `flush`, `save`, `shard.set_depth`, `shard.del_depth`, `index.create`, `index.drop`, `gate.check`, `plugin.*`, `cluster.topology`, `cluster.drain`, `cluster.upgrade` (`plugin.*` and the cluster admin commands require `a` on `*`)

### Batchability

Every operation marked **Batchable: yes** can execute inside a `batch` transaction. Operations marked **Batchable: no** (`children`, `batch`, `call`, subscriptions, secondary indexes, connection/server/sharding/cluster commands) are rejected inside a batch with `BADREQUEST`.

---

## Tree and Document Operations

### `get`
Reads the value at `path`. Supports concrete paths and `pathological` read expressions (wildcards, slices, recursive descent, filters, multi-select).
- **Path:** required | **Value:** none | **Options:** common only | **ACL:** `r` | **Batchable:** yes
- **Returns:** the materialized `Value`, an `Array(Value)` for multi-match expressions, or `null` if missing/expired.
- **Notes:** Accessing a path refreshes any `idle_ttl_ms` on traversed nodes. Raises `WRONGTYPE` if a concrete path traverses through a scalar; raises `BADREQUEST` for >2 recursive descent segments or `TOOBIG` if >50,000 nodes are visited.

### `get_meta`
Reads a node's value together with its metadata.
- **Path:** required | **Value:** none | **Options:** common only | **ACL:** `r` | **Batchable:** yes
- **Returns:** `{"value" => Value, "version" => Int64, "type" => String, "pttl" => Int64, "approx_bytes" => Int64}`, or `null` if missing/expired.
- **Notes:** `pttl` is the effective minimum remaining TTL across the node and its ancestors (`-1` if no expiry). `version` can be passed to `set` (`if_version`) or `batch` (`version` guard).

### `set`
Creates or replaces the node at concrete `path` with any non-null `value`. Auto-creates missing parent maps.
- **Path:** required (concrete) | **Value:** `any` (non-null) | **ACL:** `w` | **Batchable:** yes
- **Options:**
  - `ttl_ms` (`int`): relative expiry in milliseconds (`-MAX_TTL_MS..MAX_TTL_MS`).
  - `idle_ttl_ms` (`int`): sliding idle expiry in milliseconds (`1..MAX_TTL_MS`). Sets initial expiry to `now + idle_ttl_ms` unless `expires_at`/`ttl_ms` is also given.
  - `expires_at` (`time`): absolute expiry timestamp; overrides `ttl_ms` if both are present.
  - `nx` (`bool`): only write if the path does **not** currently exist (or has expired).
  - `xx` (`bool`): only write if the path **already** exists (and has not expired).
  - `keep_ttl` (`bool`): preserve the existing node's `expires_at` and `idle_ttl_ms` when overwriting.
  - `if_version` (`int`): optimistic lock — only write if the existing node's `version` equals `if_version`.
- **Returns:** `true` if written, `false` if prevented by `nx`, `xx`, or `if_version`.
- **Notes:** `set` of a map above ownership roots fans out child-by-child across slots (not atomic across slots).

### `merge`
Recursively deep-merges a map into an existing map at concrete `path`. If the path does not exist or currently holds a non-map value (or `value` is not a map), replaces the node while preserving its existing expiry unless a new expiry option is given.
- **Path:** required (concrete) | **Value:** `any` (non-null) | **ACL:** `w` | **Batchable:** yes
- **Options:** `ttl_ms` (`int`), `expires_at` (`time`)
- **Returns:** `true`.
- **Notes:** Null values inside a map are skipped rather than stored.

### `del`
Deletes the node at concrete `path` and its entire subtree (or all root keys if `path` is `.`).
- **Path:** required (concrete) | **Value:** none | **Options:** common only | **ACL:** `w` | **Batchable:** yes
- **Returns:** `Int64` — number of nodes removed directly (`0` or `1` for a concrete path; number of live root children for `.`), not counting descendants.

### `exists`
Checks whether `path` currently exists and is not expired.
- **Path:** required | **Value:** none | **Options:** common only | **ACL:** `r` | **Batchable:** yes
- **Returns:** `Bool`.

### `type`
Returns the stored type name at `path`.
- **Path:** required | **Value:** none | **Options:** common only | **ACL:** `r` | **Batchable:** yes
- **Returns:** one of `"string"`, `"bytes"`, `"integer"`, `"float"`, `"boolean"`, `"timestamp"`, `"map"`, `"list"`, `"set"`, `"zset"`, `"stream"`, `"bloom"`, `"hll"`, `"ts"`, or `"none"`.

### `children`
Lists the immediate non-expired child keys of a map at `path` (default `.`).
- **Path:** optional (default `"."`) | **Value:** none | **Options:** common only | **ACL:** `r` | **Batchable:** no
- **Returns:** `Array(String)` of child keys.

### `incr` / `decr`
Atomically adds (`incr`) or subtracts (`decr`) an integer delta at concrete `path`. Initializes a missing path to `0` before applying the delta.
- **Path:** required (concrete) | **Value:** `int?` (default `1`) | **Options:** common only | **ACL:** `w` | **Batchable:** yes
- **Returns:** `Int64` — the new value.
- **Errors:** `WRONGTYPE` if existing value is not an integer; `ERR` on 64-bit integer overflow (original value is left unchanged).

### `incr_float`
Atomically adds a floating-point delta at concrete `path`. Initializes a missing path to `0.0`; promotes an existing `Int64` to `Float64`.
- **Path:** required (concrete) | **Value:** `number` (`int` or `float`) | **Options:** common only | **ACL:** `w` | **Batchable:** yes
- **Returns:** `Float64` — the new value.
- **Errors:** `WRONGTYPE` if existing value is not numeric.

### `toggle`
Atomically negates a boolean at concrete `path`. Initializes a missing path to `true`.
- **Path:** required (concrete) | **Value:** none | **Options:** common only | **ACL:** `w` | **Batchable:** yes
- **Returns:** `Bool` — the new value.
- **Errors:** `WRONGTYPE` if existing value is not a boolean.

### `expire`
Sets or updates the expiration on an existing node at concrete `path`.
- **Path:** required (concrete) | **Value:** none | **ACL:** `w` | **Batchable:** yes
- **Options:** at least one of `ttl_ms` (`int`), `idle_ttl_ms` (`int`, `1..MAX_TTL_MS`), or `expires_at` (`time`) is required.
- **Returns:** `true` if the node existed and was updated (or removed if the computed expiry is `<= now`), `false` if missing.
- **Notes:** Supplying only `ttl_ms` or `expires_at` clears any previous `idle_ttl_ms`.

### `persist`
Removes any expiration (`expires_at` and `idle_ttl_ms`) directly attached to the node at concrete `path`.
- **Path:** required (concrete) | **Value:** none | **Options:** common only | **ACL:** `w` | **Batchable:** yes
- **Returns:** `true` if the node had an expiry that was removed, `false` otherwise.

### `touch`
Refreshes any `idle_ttl_ms` expirations along concrete `path` (and replicates the touch in cluster mode) without returning the value.
- **Path:** required (concrete) | **Value:** none | **Options:** common only | **ACL:** `w` | **Batchable:** yes
- **Returns:** `true` if the path exists, `false` otherwise.

### `pttl`
Returns the effective remaining lifetime in milliseconds at `path` (minimum across the node and all its ancestors).
- **Path:** required | **Value:** none | **Options:** common only | **ACL:** `r` | **Batchable:** yes
- **Returns:** `Int64` — remaining milliseconds (`>= 0`), `-1` if no expiry applies, `-2` if the path does not exist or has expired.

---

## Atomic Batches and Guards

### `call`
Runs a method of an object, which is a component of the server. See [Objects with Behaviour](../../guides/objects/).
- **Path:** required, `<object>.<method>` | **Value:** `map?` (arguments) | **Options:** common only | **ACL:** `c` on `<object>.<method>` | **Batchable:** no
- **Returns:** whatever the method answers.
- **Notes:** Everything that the method changes is applied together, or nothing at all. Unlike other writes, the default consistency is `durable` whatever `--write-consistency` says. With a `write_id`, a repeated call returns the first answer without running again.

### `batch`
Executes an array of operations atomically under a single slot's lock. If any guard fails, nothing runs; if any operation fails, every prior mutation in the batch is rolled back (including versions, expiry schedules, and secondary indexes) and no watch events are emitted.
- **Path:** optional | **Value:** `array` of nested request payloads `[op, path?, value?, opts?]` (must be non-empty) | **ACL:** checked per nested operation and guard | **Batchable:** no
- **Options:**
  - `guards` (`array` of guard maps `{"path" => String, "op" => String?, "value" => Value?}`):
    - `"exists"` (default): path exists and is not expired.
    - `"not_exists"`: path does not exist or is expired.
    - `"version"`: `get_meta(path)["version"] == value`.
    - `"=="`, `"!="`: value equality against `get(path)`.
    - `"<"`, `"<="`, `">"`, `">="`: numeric comparison against `get(path)` (fails if either side is non-numeric).
  - Common options (`consistency`, `write_id`) apply to the batch as a whole.
- **Returns:**
  - `{"committed" => true, "results" => Array(Value)}` on success.
  - `{"committed" => false, "failed_guard" => Int64}` (0-based index of the first failing guard) if a guard does not hold.
  - On operation error, returns that operation's error frame after rolling back all prior changes.
- **Errors:** `CROSSSLOT` if any operation, source, or guard path routes to a different slot; `INVALIDPATH` if a path is above ownership roots; `BADREQUEST` if empty, containing non-batchable ops, or containing per-op `consistency`/`write_id`/`identity`.

---

## Distributed Leases

Leases provide time-bounded exclusive locks with monotonically increasing **fencing tokens** (`fence : Int64`) derived from the shard version, stored as an expiring map node `{"owner" => String, "fence" => Int64}` at `path`.

### `lease.acquire`
Attempts to acquire a lease at concrete `path`.
- **Path:** required (concrete) | **Value:** `text` (`owner` identifier) | **ACL:** `w` | **Batchable:** yes
- **Options:** `ttl_ms` (`int`, required, `1..MAX_TTL_MS`)
- **Returns:**
  - Acquired: `{"acquired" => true, "owner" => String, "fence" => Int64, "expires_at" => Time}`
  - Already held: `{"acquired" => false, "owner" => Value}`

### `lease.renew`
Extends an active lease if and only if the supplied `fence` matches the current fence token, issuing a new higher fence token.
- **Path:** required (concrete) | **Value:** `int` (current `fence`) | **ACL:** `w` | **Batchable:** yes
- **Options:** `ttl_ms` (`int`, required, `1..MAX_TTL_MS`)
- **Returns:**
  - Renewed: `{"renewed" => true, "fence" => Int64, "expires_at" => Time}`
  - Expired or wrong fence: `{"renewed" => false}`

### `lease.release`
Releases (deletes) an active lease if and only if the supplied `fence` matches the current fence token.
- **Path:** required (concrete) | **Value:** `int` (current `fence`) | **Options:** common only | **ACL:** `w` | **Batchable:** yes
- **Returns:** `true` if released, `false` if missing or fence mismatch.

---

## Lists

### `list.push`
Appends (or prepends with `left: true`) one or more non-null elements to the list at concrete `path`, creating the list if absent.
- **Path:** required (concrete) | **Value:** `array` (non-empty, no nulls) | **ACL:** `w` | **Batchable:** yes
- **Options:** `left` (`bool`, default `false`)
- **Returns:** `Int64` — new list length.

### `list.pop`
Removes and returns one element from the tail (or head with `left: true`) of the list at concrete `path`.
- **Path:** required (concrete) | **Value:** none | **ACL:** `w` | **Batchable:** yes
- **Options:** `left` (`bool`, default `false`)
- **Returns:** popped `Value`, or `null` if the list is missing or empty.

### `list.range`
Returns a slice of elements from the list at `path`.
- **Path:** required | **Value:** none | **ACL:** `r` | **Batchable:** yes
- **Options:** `start` (`int`, default `0`), `stop` (`int`, default `-1`) — inclusive indices; negative values count from the end.
- **Returns:** `Array(Value)` (empty array if missing or out of range).

### `list.len`
Returns the number of elements in the list at `path` (`0` if missing).
- **Path:** required | **Value:** none | **Options:** common only | **ACL:** `r` | **Batchable:** yes
- **Returns:** `Int64`.

---

## Sets

### `set.add`
Adds one or more members to the set at concrete `path`, creating the set if absent.
- **Path:** required (concrete) | **Value:** `array` (non-empty; `NaN` rejected) | **Options:** common only | **ACL:** `w` | **Batchable:** yes
- **Returns:** `Int64` — count of newly added members.

### `set.rem`
Removes one or more members from the set at concrete `path`.
- **Path:** required (concrete) | **Value:** `array` (non-empty) | **Options:** common only | **ACL:** `w` | **Batchable:** yes
- **Returns:** `Int64` — count of members actually removed.

### `set.members`
Returns all members of the set at `path`.
- **Path:** required | **Value:** none | **Options:** common only | **ACL:** `r` | **Batchable:** yes
- **Returns:** `Set(Value)` (CBOR tag 258; empty set if missing).

### `set.is_member`
Checks whether `value` is a member of the set at `path`.
- **Path:** required | **Value:** `any` | **Options:** common only | **ACL:** `r` | **Batchable:** yes
- **Returns:** `Bool`.

### `set.card`
Returns the cardinality of the set at `path` (`0` if missing).
- **Path:** required | **Value:** none | **Options:** common only | **ACL:** `r` | **Batchable:** yes
- **Returns:** `Int64`.

---

## Sorted Sets

### `zset.add`
Adds or updates `[member, score]` pairs in the sorted set at concrete `path`, creating it if absent.
- **Path:** required (concrete) | **Value:** `array` of `[member : Value, score : Number]` pairs (non-empty; `NaN` rejected) | **Options:** common only | **ACL:** `w` | **Batchable:** yes
- **Returns:** `Int64` — count of newly added members (updates to existing members are not counted).

### `zset.rem`
Removes one or more members from the sorted set at concrete `path`.
- **Path:** required (concrete) | **Value:** `array` of members (non-empty) | **Options:** common only | **ACL:** `w` | **Batchable:** yes
- **Returns:** `Int64` — count of members removed.

### `zset.score`
Returns the score of `value` in the sorted set at `path`.
- **Path:** required | **Value:** `any` (member) | **Options:** common only | **ACL:** `r` | **Batchable:** yes
- **Returns:** `Float64`, or `null` if the sorted set or member does not exist.

### `zset.rank`
Returns the 0-based rank of `value` in the sorted set at `path`.
- **Path:** required | **Value:** `any` (member) | **ACL:** `r` | **Batchable:** yes
- **Options:** `reverse` (`bool`, default `false` — `true` ranks highest score as `0`)
- **Returns:** `Int64`, or `null` if missing.

### `zset.range`
Returns members by inclusive rank range `[start, stop]`.
- **Path:** required | **Value:** none | **ACL:** `r` | **Batchable:** yes
- **Options:** `start` (`int`, default `0`), `stop` (`int`, default `-1`), `reverse` (`bool`, default `false`)
- **Returns:** `Array({"member" => Value, "score" => Float64})`.

### `zset.range_by_score`
Returns members whose scores lie in `[min, max]` (inclusive).
- **Path:** required | **Value:** none | **ACL:** `r` | **Batchable:** yes
- **Options:** `min` (`number`, default `-Infinity`), `max` (`number`, default `+Infinity`), `limit` (`int`, optional), `reverse` (`bool`, default `false`)
- **Returns:** `Array({"member" => Value, "score" => Float64})`.

### `zset.incr`
Adds `delta` to the score of member `value` (initializing to `0.0` if absent, creating the sorted set if needed).
- **Path:** required (concrete) | **Value:** `any` (member) | **ACL:** `w` | **Batchable:** yes
- **Options:** `delta` (`number`, required)
- **Returns:** `Float64` — the member's new score.

### `zset.card`
Returns the number of members in the sorted set at `path` (`0` if missing).
- **Path:** required | **Value:** none | **Options:** common only | **ACL:** `r` | **Batchable:** yes
- **Returns:** `Int64`.

### `zset.pop_min` / `zset.pop_max`
Atomically removes and returns up to `count` lowest-scored (`zset.pop_min`) or highest-scored (`zset.pop_max`) members.
- **Path:** required (concrete) | **Value:** none | **ACL:** `w` | **Batchable:** yes
- **Options:** `count` (`int`, default `1`)
- **Returns:** `Array({"member" => Value, "score" => Float64})`.

---

## Streams and Consumer Groups

### `stream.add`
Appends an entry to the stream at concrete `path`, creating it if absent, and notifies `stream.follow` / `watch` subscribers.
- **Path:** required (concrete) | **Value:** `any?` (entry payload; may be omitted/`null`) | **ACL:** `w` | **Batchable:** yes
- **Options:**
  - `id` (`text`): explicit `timestamp_ms-seq` ID (must be strictly greater than the stream's last ID).
  - `max_len` (`int`, `>= 0`): trim oldest entries after appending to keep at most `max_len`.
  - `max_age_ms` (`int`, `>= 0`): trim entries older than `now_ms - max_age_ms`.
- **Returns:** `String` — assigned entry ID (e.g. `"1735200000000-0"`).

### `stream.range`
Reads entries whose IDs fall within `[start, end]` (inclusive).
- **Path:** required | **Value:** none | **ACL:** `r` | **Batchable:** yes
- **Options:** `start` (`text`, default `"-"`), `end` (`text`, default `"+"`), `count` (`int`, optional max entries)
- **Returns:** `Array({"id" => String, "payload" => Value})`.

### `stream.len`
Returns the number of entries currently retained in the stream (`0` if missing).
- **Path:** required | **Value:** none | **Options:** common only | **ACL:** `r` | **Batchable:** yes
- **Returns:** `Int64`.

### `stream.trim`
Trims entries from the stream by count and/or age.
- **Path:** required (concrete) | **Value:** none | **ACL:** `w` | **Batchable:** yes
- **Options:** `max_len` (`int`, `>= 0`), `max_age_ms` (`int`, `>= 0`)
- **Returns:** `Int64` — number of entries removed.

### `stream.group.create`
Creates a named consumer group on the stream at concrete `path`.
- **Path:** required (concrete) | **Value:** none | **ACL:** `w` | **Batchable:** yes
- **Options:**
  - `group` (`text`, required): unique group name within the stream.
  - `start` (`text`, default `"$"`): starting ID (`"$"` for future entries only, `"0-0"` or `"-"` for all existing entries, or a specific entry ID).
  - `mkstream` (`bool`, default `true`): if `true`, creates an empty stream when `path` does not exist; if `false`, fails if the stream is missing.
- **Returns:** `true`.
- **Errors:** `BUSYGROUP` if the group already exists.

### `stream.group.read`
Delivers up to `count` unread entries in `group` to `consumer` and adds them to the group's pending list.
- **Path:** required (concrete) | **Value:** none | **ACL:** `w` | **Batchable:** yes
- **Options:** `group` (`text`, required), `consumer` (`text`, required), `count` (`int`, default `10`)
- **Returns:** `Array({"id" => String, "payload" => Value})`.
- **Errors:** `NOGROUP` if the group does not exist.

### `stream.group.ack`
Acknowledges one or more entry IDs in `group`, removing them from the pending list.
- **Path:** required (concrete) | **Value:** `array` of entry ID strings (non-empty) | **ACL:** `w` | **Batchable:** yes
- **Options:** `group` (`text`, required)
- **Returns:** `Int64` — number of entries acknowledged.
- **Errors:** `NOGROUP` if the group does not exist.

### `stream.group.pending`
Lists unacknowledged entries in `group`, optionally filtered by `consumer`.
- **Path:** required | **Value:** none | **ACL:** `r` | **Batchable:** yes
- **Options:** `group` (`text`, required), `consumer` (`text`, optional)
- **Returns:** `Array({"id" => String, "consumer" => String, "delivered_at" => Time, "deliveries" => Int64})`.
- **Errors:** `NOGROUP` if the group does not exist.

---

## Bloom Filters

### `bloom.add`
Adds one or more items to the Bloom filter at concrete `path`, creating it on first use.
- **Path:** required (concrete) | **Value:** `array` (non-empty) | **ACL:** `w` | **Batchable:** yes
- **Options:**
  - `capacity` (`int`, default `1024`, range `1..100_000_000`): initial layer capacity (only used when creating a new filter).
  - `error_rate` (`number`, default `0.01`, range `(0, 1)`): target false-positive rate for the initial layer.
- **Returns:** `Int64` — count of items that were not already probably present.

### `bloom.exists`
Tests whether `value` may be in the Bloom filter at `path`.
- **Path:** required | **Value:** `any` | **Options:** common only | **ACL:** `r` | **Batchable:** yes
- **Returns:** `Bool` (`false` if definitely absent or filter missing; `true` if probably present).

### `bloom.info`
Returns filter sizing metadata for `path`.
- **Path:** required | **Value:** none | **Options:** common only | **ACL:** `r` | **Batchable:** yes
- **Returns:** `{"layers" => Int64, "count" => Int64, "capacity" => Int64, "bytes" => Int64}`, or `null` if missing.

---

## HyperLogLogs

### `hll.add`
Adds one or more items to the HyperLogLog at concrete `path`, creating it if absent.
- **Path:** required (concrete) | **Value:** `array` (non-empty) | **Options:** common only | **ACL:** `w` | **Batchable:** yes
- **Returns:** `Bool` — `true` if any internal register changed, `false` otherwise.

### `hll.count`
Returns the estimated cardinality of the HyperLogLog at `path` (`0` if missing).
- **Path:** required | **Value:** none | **Options:** common only | **ACL:** `r` | **Batchable:** yes
- **Returns:** `Int64`.

### `hll.merge`
Merges one or more source HyperLogLogs into concrete destination `path` (creating or updating it).
- **Path:** required (concrete destination) | **Value:** none | **ACL:** `w` on destination, `r` on every path in `sources` | **Batchable:** yes
- **Options:** `sources` (`array` of path strings, required; all sources and destination must be in the same slot)
- **Returns:** `Int64` — merged cardinality estimate.
- **Errors:** `CROSSSLOT` if destination and sources do not share a slot; `WRONGTYPE` if any existing source/destination is not an HLL.

---

## Time Series

### `ts.add`
Records a numeric sample in the time series at concrete `path`, creating it if absent.
- **Path:** required (concrete) | **Value:** `number` (`int` or `float`) | **ACL:** `w` | **Batchable:** yes
- **Options:**
  - `timestamp_ms` (`int`): sample timestamp in Unix milliseconds (defaults to server UTC now).
  - `max_age_ms` (`int`, `>= 0`): drop samples older than `now_ms - max_age_ms`.
  - `max_len` (`int`, `>= 0`): keep at most `max_len` newest samples.
- **Returns:** `[timestamp_ms : Int64, value : Float64]`.

### `ts.range`
Returns all samples in `[from_ms, to_ms]` (inclusive).
- **Path:** required | **Value:** none | **ACL:** `r` | **Batchable:** yes
- **Options:** `from_ms` (`int`, default `Int64::MIN`), `to_ms` (`int`, default `Int64::MAX`)
- **Returns:** `Array([timestamp_ms : Int64, value : Float64])`.

### `ts.latest`
Returns the most recent sample in the time series at `path`.
- **Path:** required | **Value:** none | **Options:** common only | **ACL:** `r` | **Batchable:** yes
- **Returns:** `[timestamp_ms : Int64, value : Float64]`, or `null` if missing/empty.

### `ts.aggregate`
Downsamples samples in `[from_ms, to_ms]` into fixed buckets of `bucket_ms` milliseconds.
- **Path:** required | **Value:** none | **ACL:** `r` | **Batchable:** yes
- **Options:**
  - `bucket_ms` (`int`, required, `> 0`): bucket width in milliseconds.
  - `agg` (`text`, default `"avg"`): one of `"avg"`, `"sum"`, `"min"`, `"max"`, `"count"`, `"first"`, `"last"`.
  - `from_ms` (`int`, default `Int64::MIN`), `to_ms` (`int`, default `Int64::MAX`).
- **Returns:** `Array([bucket_start_ms : Int64, value : Float64])` sorted ascending by bucket start.

### `ts.len`
Returns the number of samples in the time series (`0` if missing).
- **Path:** required | **Value:** none | **Options:** common only | **ACL:** `r` | **Batchable:** yes
- **Returns:** `Int64`.

---

## Bitmaps

### `bit.get`
Reads the bit (`0` or `1`) at `offset` from the `bytes` node at `path`.
- **Path:** required | **Value:** none | **ACL:** `r` | **Batchable:** yes
- **Options:** `offset` (`int`, required, `>= 0`)
- **Returns:** `Int64` (`0` or `1`; returns `0` if path is missing or `offset` is past the end).

### `bit.set`
Sets the bit at `offset` to `0` or `1` on the `bytes` node at concrete `path`, creating or zero-extending the byte buffer as needed.
- **Path:** required (concrete) | **Value:** `int` (`0` or `1`) | **ACL:** `w` | **Batchable:** yes
- **Options:** `offset` (`int`, required, `0 <= offset < 536_870_912`)
- **Returns:** `Int64` — previous bit value (`0` or `1`).

### `bit.count`
Counts the number of set (`1`) bits in the `bytes` node at `path` across inclusive byte indices `[start, end]`.
- **Path:** required | **Value:** none | **ACL:** `r` | **Batchable:** yes
- **Options:** `start` (`int`, default `0`), `end` (`int`, default `-1`) — byte offsets (negative counts from the end).
- **Returns:** `Int64`.

### `bit.op`
Performs a bitwise operation across same-slot `bytes` paths and stores the result at concrete destination `path`.
- **Path:** required (concrete destination) | **Value:** none | **ACL:** `w` on destination, `r` on every path in `sources` | **Batchable:** yes
- **Options:**
  - `op` (`text`, required): `"and"`, `"or"`, `"xor"`, or `"not"` (`"not"` requires exactly one source).
  - `sources` (`array` of path strings, required; must share a slot with destination).
- **Returns:** `Int64` — byte length of the resulting `bytes` value.

---

## Subscriptions

Subscriptions reuse the request's `id` to deliver `Push` frames on the same multiplexed connection. A subscription request must **not** set `NO_REPLY`.

### `stream.follow`
Subscribes to a stream at `path`, optionally replaying historical entries first and then pushing live entries seamlessly without duplicates or gaps.
- **Path:** required | **Value:** none | **ACL:** `s` | **Batchable:** no
- **Options:** `after` (`text`, default `"$"` — exclusive lower-bound entry ID to replay from, or `"$"` for new entries only); `node` (`text`, internal peer relay only)
- **Ack response:** `{"path" => String}`
- **Push events:** `{"kind" => "stream", "event" => "entry", "path" => String, "id" => String, "payload" => Value}`

### `watch`
Watches a subtree rooted at `path` (default `.` for the whole tree) for mutations, deletions, and expirations at, below, or above `path`.
- **Path:** optional (default `"."`) | **Value:** none | **ACL:** `s` | **Batchable:** no
- **Options:** `node` (`text`, internal peer relay only)
- **Ack response:** `{"path" => String}`
- **Push events:** `{"kind" => "watch", "event" => "change", "path" => String, "op" => String, "value" => Value?}` (expirations/evictions arrive with `op: "expired"`).

### `live_query`
Evaluates a read query `path` immediately, sends an `initial` push event, and re-runs the query whenever anything changes under the leading concrete prefix of `path`, pushing an `update` event whenever the result changes.
- **Path:** required (query path) | **Value:** none | **ACL:** `s` on `path` | **Batchable:** no
- **Options:** `node` (`text`, internal peer relay only)
- **Ack response:** `{"path" => String}`
- **Push events:** `{"kind" => "live_query", "event" => "initial" | "update", "path" => String, "value" => Value}`

### `unsubscribe`
Cancels an active subscription on the current connection. No further `Push` frames for that ID arrive after its `Response`.
- **Path:** forbidden | **Value:** `int` (subscription request ID, `1..65535`) | **Options:** none | **ACL:** authenticated | **Batchable:** no
- **Returns:** `true` if cancelled, `false` if no active subscription had that ID.

### Subscription close events
When the server closes a subscription, it sends a final `Push` frame with `END_OF_STREAM` (`0x08`):
`{"kind" => "stream" | "watch" | "live_query", "event" => "closed", "path" => String, "reason" => String}`

Close reasons: `"del"`, `"flush"`, `"expired"`, `"moved"` (slot primary moved), `"lagged"` (slow consumer dropped events), `"failed"` (`live_query` re-evaluation failed, or a gate couldn't decide what the user may see), `"refused"` (a gate no longer lets the user follow this), `"node_lost"` (relayed peer connection lost).

---

## Secondary Indexes

Secondary indexes provide O(1) equality lookup over a field inside every direct child of a simple-key prefix (for example, prefix `"sessions"`, field `"user.email"` indexes each `sessions.<id>` by its `user.email`). In a cluster, index definitions are stored in the manifest and maintained across all slots.

### `index.create`
Creates and backfills a secondary index on all children under simple-key `path`.
- **Path:** required (simple-key prefix) | **Value:** none | **ACL:** `a` | **Batchable:** no
- **Options:** `name` (`text`, required, unique), `field` (`text`, required, path inside each child entity)
- **Returns:** `{"name" => String, "prefix" => String, "field_path" => String, "entries" => Int64}`.

### `index.drop`
Drops an existing secondary index by name.
- **Path:** forbidden | **Value:** none | **ACL:** `a` | **Batchable:** no
- **Options:** `name` (`text`, required)
- **Returns:** `true` if dropped, `false` if not found.

### `index.list`
Lists all defined secondary indexes.
- **Path:** forbidden | **Value:** none | **Options:** none | **ACL:** `r` | **Batchable:** no
- **Returns:** `Array({"name", "prefix", "field_path", "entries"})`.

### `index.query`
Finds all live (non-expired) entities under the index's prefix whose indexed field equals `value`.
- **Path:** forbidden | **Value:** `any` (field value to match) | **ACL:** `r` | **Batchable:** no
- **Options:** `name` (`text`, required), `include_values` (`bool`, default `false`), plus `consistency`
- **Returns:**
  - `include_values: false`: `Array(String)` of matching entity paths (e.g. `["sessions.s1", "sessions.s4"]`).
  - `include_values: true`: `Hash(String, Value)` mapping each matching entity path to its full value.

---

## Connection, Server, and Memory

### `hello`
Optional handshake returning server capabilities and optionally authenticating the connection.
- **Path:** forbidden | **Value:** none | **ACL:** public | **Batchable:** no
- **Options:** `token` (`text`, optional)
- **Returns:** `{"server" => "tremula", "version" => String, "wire_version" => 1, "encoding" => "cbor", "max_frame_bytes" => Int64, "slots" => Int64}`.

### `auth`
Authenticates the current connection with a client token (or peer secret).
- **Path:** forbidden | **Value:** `text` (token) | **Options:** none | **ACL:** public | **Batchable:** no
- **Returns:** `{"authenticated" => true, "name" => String}`.
- **Notes:** Failed attempts are rate-limited per source IP; unauthenticated connections are closed after 10 seconds (`HANDSHAKE_TIMEOUT`) when ACLs are enabled or the server is at `max_connections`.

### `ping`
Liveness check.
- **Path:** forbidden | **Value:** `any?` | **Options:** none | **ACL:** public | **Batchable:** no
- **Returns:** echoes `value` if provided, otherwise `"pong"`.

### `path.prepare`
Compiles and registers a path template (text path or Binary Path IR `"PI"` bytes) on the current connection, returning a compact 6-byte prepared handle (`"PH"` + big-endian `UInt32`) reusable in subsequent requests' `path` slot (up to 256 per connection, oldest evicted first).
- **Path:** required (text or `"PI"` bytes) | **Value:** none | **Options:** none | **ACL:** auth only | **Batchable:** no
- **Returns:** `Bytes` (6-byte `"PH"` handle).

### `info`
Returns summary statistics for the receiving node.
- **Path:** forbidden | **Value:** none | **Options:** none | **ACL:** `r` | **Batchable:** no
- **Returns:** `{"version", "slot_count", "default_shard_depth", "used_memory", "expiry_entries", "subscriptions", "root_keys", "path_cache"}`.

### `metrics`
Returns request throughput, error counts by code, rolling latency percentiles (`p50`/`p95`/`p99` in microseconds), sampled per-op counts, memory/subscription counts, path cache stats, and (in cluster mode) `held_writes`, `salvaged_writes`, `conflicting_writes`, `abandoned_writes`, and `journal_healthy`.
- **Path:** forbidden | **Value:** none | **Options:** none | **ACL:** `r` | **Batchable:** no
- **Returns:** `Hash(String, Value)`.

### `dbsize`
Returns the count of live top-level root keys across all slots.
- **Path:** forbidden | **Value:** none | **Options:** none | **ACL:** `r` | **Batchable:** no
- **Returns:** `Int64`.

### `flush`
Removes all data from all slots.
- **Path:** forbidden | **Value:** none | **Options:** common only | **ACL:** `a` | **Batchable:** no
- **Returns:** `true`.

### `save`
Writes complete snapshots of changed slots to the object store (cluster mode only; errors on standalone servers without `--store`).
- **Path:** forbidden | **Value:** none | **ACL:** `a` | **Batchable:** no
- **Options:** `all` (`bool`, default `false` — when `true`, verifies/writes every slot and repairs any damaged objects in the object store)
- **Returns:** `Int64` — number of slots saved.

### `memory.usage`
Returns the approximate memory usage in bytes of the subtree at `path`.
- **Path:** required | **Value:** none | **Options:** none | **ACL:** `r` | **Batchable:** no
- **Returns:** `Int64`, or `null` if missing.

### `memory.stats`
Returns memory totals for the receiving node.
- **Path:** forbidden | **Value:** none | **Options:** none | **ACL:** `r` | **Batchable:** no
- **Returns:** `{"used_bytes" => Int64, "expiry_entries" => Int64}`.

### `memory.top`
Returns the largest top-level subtrees on the receiving node, sorted descending by byte size.
- **Path:** forbidden | **Value:** none | **ACL:** `r` | **Batchable:** no
- **Options:** `limit` (`int`, default `10`)
- **Returns:** `Array({"prefix" => String, "bytes" => Int64})`.

---

## Sharding and Slot Routing

### `shard.set_depth`
Configures the ownership-root depth for prefix `path`. Only allowed when `path` currently holds no data.
- **Path:** required (simple-key prefix) | **Value:** `int` (depth `>= 1`) | **Options:** none | **ACL:** `a` | **Batchable:** no
- **Returns:** `true`.

### `shard.del_depth`
Removes a custom shard-depth rule for prefix `path`. Only allowed when `path` currently holds no data.
- **Path:** required (simple-key prefix) | **Value:** none | **Options:** none | **ACL:** `a` | **Batchable:** no
- **Returns:** `true` if a rule existed and was removed, `false` otherwise.

### `shard.rules`
Returns all configured namespace shard-depth rules.
- **Path:** forbidden | **Value:** none | **Options:** none | **ACL:** `r` | **Batchable:** no
- **Returns:** `Hash(String, Int64)` mapping prefix to depth.

### `shard.route`
Computes the slot routing for `path` without touching data.
- **Path:** required | **Value:** none | **Options:** none | **ACL:** `r` | **Batchable:** no
- **Returns:** `{"single_shard" => Bool, "slot" => Int64?, "owner_key" => String?}`.

### `shard.stats`
Returns per-slot memory and expiry-heap statistics for the receiving node.
- **Path:** forbidden | **Value:** none | **Options:** none | **ACL:** `r` | **Batchable:** no
- **Returns:** `Array({"id" => Int64, "used_bytes" => Int64, "expiry_entries" => Int64})`.

---

## Cluster Administration

Cluster administration commands require a clustered node (`--store`) and `a` (admin) permission on `*`. Internal peer-to-peer commands (`cluster.scatter`, `cluster.write`, `cluster.relay`, `cluster.ping`, `cluster.prepare`, `cluster.accept`, `cluster.manifest`, `replica.append`, `replica.salvage`, `replica.load`) are restricted to cluster nodes and documented in the [Wire Protocol Specification — Between Nodes](../protocol/#between-nodes).

### `cluster.topology`
Returns the cluster's current manifest topology, used by `ClusterClient` and operators to inspect node health, versions, formats, and slot placement.
- **Path:** forbidden | **Value:** none | **Options:** none | **ACL:** `a` on `*` | **Batchable:** no
- **Returns:**
  ```text
  {
    "epoch"              => Int64,
    "format"             => Int64,
    "node"               => String,              # receiving node's ID
    "slot_count"         => Int64,
    "replication_factor" => Int64,
    "default_depth"      => Int64,
    "rules"              => Hash(String, Int64),
    "nodes" => {
      node_id => {
        "name"      => String,
        "host"      => String,
        "port"      => Int64,
        "tls_name"  => String?,
        "leaving"   => Bool,
        "suspended" => Bool,
        "version"   => String,
        "formats"   => [oldest : Int64, newest : Int64]
      }
    },
    "slots" => [
      {"primary" => String?, "term" => Int64, "in_sync" => Array(String), "learners" => Array(String)}
    ]
  }
  ```

### `gate.check`
Asks the gates whether they would accept the objects at or below the path as they are, for example before a gate is enforced. Changes nothing. See [Gates](../../guides/gates/).
- **Path:** optional (default: everything) | **Value:** none | **Options:** `examples` int (default 20) | **ACL:** `a` on the path | **Batchable:** no
- **Returns:** `{"checked" => Int64, "refused" => Int64, "failed" => Int64, "problems" => [{"path" => String, "gate" => String, "code" => String, "problem" => String}]}`.

### `plugin.put`
Stores a component or its settings under its hash. That alone changes nothing. For this and the next four, see [Attaching a gate](../../guides/gates/#attaching-it). The requests of one connection for these five are carried out one after the other, in order, without holding up others.
- **Path:** forbidden | **Value:** `bytes` or `text`, at most 16 MiB | **Options:** none | **ACL:** `a` on `*`, without an identity | **Batchable:** no
- **Returns:** `{"digest" => String, "bytes" => Int64}`. **Errors:** `TOOBIG`, `NOSTORE`, `SWITCHING`.

### `plugin.attach`
Attaches a component to all objects that match a pattern, or changes the one with this pattern and name, on all nodes.
- **Path:** forbidden | **Value:** none | **Options:** `pattern` text and `name` text (required), `component` and `settings` text (hashes of `plugin.put`; an empty text removes the settings), `mode` text (`enforce` or `report`), `instructions` int (1,000 to 100,000,000,000), `isolated` bool, `former` bool (the version before the last change; all but `force` is ignored then), `force` bool | **ACL:** `a` on `*`, without an identity | **Batchable:** no
- **Returns:** `{"digest" => String, "changed" => Bool, "unconfirmed" => Array(String)}`, and for an enforced gate that checks changes `before` and `late` like the result of `gate.check`. If `late` has a text `incomplete`, the change was made, but not everything that was written in the meantime could be checked: use `gate.check` later.
- **Errors:** `BADPLUGIN`, `INVALIDDATA`, `NOTREADY`, `SWITCHING`, `NOSTORE`: nothing has changed. After `TRYAGAIN`, or if the connection was lost, look at `plugin.list` or repeat it. **Don't repeat it with `former`**: that swaps two versions, so doing it twice leads back.

### `plugin.detach`
- **Path:** forbidden | **Value:** none | **Options:** `pattern` text and `name` text (required) | **ACL:** `a` on `*`, without an identity | **Batchable:** no
- **Returns:** `{"changed" => true, "unconfirmed" => Array(String)}`. **Errors:** `BADPLUGIN`, `SWITCHING`. Repeated after a lost connection, it says `BADPLUGIN` if it had worked.

### `plugin.list`
- **Path:** forbidden | **Value:** none | **Options:** none | **ACL:** `a` on `*`, without an identity | **Batchable:** no
- **Returns:** `{"plugins" => [{"pattern", "name", "component", "settings", "interfaces", "mode", "instructions", "isolated", "digest", "missing_on" => Array(String), "former" => map?}], "stored" => [{"digest" => String, "used" => Bool}]}`, and `"pending" => {"node", "plugins", "problems"}` during a change.

### `plugin.prune`
Deletes stored components and settings that are neither attached, nor a former version, nor part of a change.
- **Path:** forbidden | **Value:** none | **Options:** none | **ACL:** `a` on `*`, without an identity | **Batchable:** no
- **Returns:** `{"deleted" => Array(String)}`.

### `cluster.drain`
Marks a node as leaving so the cluster hands off all of its primary and replica slots to other nodes before shutdown.
- **Path:** forbidden | **Value:** `text?` (target node name; defaults to the receiving node) | **Options:** none | **ACL:** `a` on `*` | **Batchable:** no
- **Returns:** `{"node" => String, "leaving" => Bool}`.

### `cluster.upgrade`
Advances the cluster's active storage/wire format to the highest format supported by all current nodes after a rolling upgrade.
- **Path:** forbidden | **Value:** none | **Options:** none | **ACL:** `a` on `*` | **Batchable:** no
- **Returns:** `{"format" => Int64}`, and `"waiting_for" => Array(String)` if there are nodes with an older version, even if they are down. Until they have been replaced or given up, nothing changes.

---

## Error Codes

| Code | Meaning | Connection State |
|---|---|---|
| `BADREQUEST` | Invalid CBOR payload, schema violation, unknown option, out-of-range argument, or too many recursive descent segments | Stays open |
| `UNKNOWNOP` | Operation name does not exist | Stays open |
| `INVALIDPATH` | Malformed path, depth > 128 segments, or non-concrete write path / unsupported write above ownership roots | Stays open |
| `UNKNOWNPLAN` | Prepared path handle (`"PH"`) is unknown or was evicted on this connection | Stays open |
| `WRONGTYPE` | Existing value at path is incompatible with the operation | Stays open |
| `NOAUTH` | Missing or invalid authentication token | Stays open (closed after 10s without auth) |
| `NOPERM` | Token lacks required `r`/`w`/`c`/`s`/`a` permission on one or more accessed paths | Stays open |
| `REFUSED` | A method or a [gate](../../guides/gates/) doesn't accept this | Stays open |
| `DENIED` | A gate doesn't let the user with this identity do this with this object | Stays open |
| `GATEFAILED` | A gate couldn't decide, so nothing has happened | Stays open |
| `GATELIMIT` | Too many objects in one request for gates to look at | Stays open |
| `NOGATE` | The node lacks a gate or a class that the data needs | Stays open |
| `BADPLUGIN` | A component or its settings can't be used, or there is no such plugin. Nothing has changed | Stays open |
| `INVALIDDATA` | A new gate would refuse what is there already. Nothing has changed | Stays open |
| `NOTREADY` | A node couldn't load a new plugin in time. Nothing has changed | Stays open |
| `SWITCHING` | Somebody else is changing the plugins, or this change was cancelled | Stays open |
| `OOM` | Memory limit reached and nothing can be evicted | Stays open |
| `CROSSSLOT` | Paths in one `batch`, `hll.merge`, or `bit.op` belong to different slots | Stays open |
| `BUSYGROUP` | Consumer group already exists | Stays open |
| `NOGROUP` | Consumer group does not exist | Stays open |
| `TRYAGAIN` | No primary currently available for the slot, or node is shutting down | Stays open |
| `REFUSED` | The method of an object returned an error. The message starts with its code, e.g. `sold-out: only 0 left`. Nothing has changed | Stays open |
| `FAILED` | The class of an object failed or took too much time, memory, or instructions. Nothing has changed | Stays open |
| `NOCLASS` | The node has no class for this object | Stays open |
| `OVERDUE` | Something in the object has expired, but its class couldn't deal with that yet. It is tried again | Stays open |
| `NOSTORE` | Object store unreachable for a write that requires durability | Stays open |
| `TIMEOUT` | Write could not be confirmed within `--write-timeout` | Stays open |
| `NOREPLICAS` | `replicated` write sent to a standalone server | Stays open |
| `TOOBIG` | Request exceeds `--max-request-bytes`, encoded response exceeds 64 MiB, or read query exceeds 50,000 visited nodes | Stays open |
| `BUSY` | Server reached `--max-connections` | Closed by server |
| `PROTOCOL` | Frame header violation, payload over max limit, invalid ID 0 usage (sent with frame ID 0) | Closed by server |
| `ERR` | Other runtime errors (overflow, invalid stream ID, duplicate index name, etc.) | Stays open |

### Retry Safety on Ambiguous Errors

Not all transient errors guarantee that a write had no effect:

- **`TRYAGAIN`:** Safe to retry on another node (or after refreshing topology). If the error occurred while forwarding or during a failover, attach the **same `write_id`** so an already-applied mutation is not executed twice.
- **`TIMEOUT` and `NOSTORE`:** The write may already have been applied on the primary (and even replicated to peers) while waiting for durability confirmation. Always retry with the **same `write_id`** (as `ClusterClient` does automatically) or inspect state before re-issuing non-idempotent commands like `incr`, `decr`, `list.push`, or `stream.add`.
- **Deterministic errors (`BADREQUEST`, `INVALIDPATH`, `WRONGTYPE`, `NOPERM`, `CROSSSLOT`, `OOM`):** The mutation was rejected before taking effect; fix the request or resource condition rather than blindly retrying.
