---
title: Storage & Cluster Internals
description: Deep dive into Tremula's sharded in-memory engine, lock-free fast paths, off-heap slab allocator, Paxos manifest elections, lease permits, object-store persistence, local journals, and partition salvage.
---

This page is for contributors, performance engineers, and operators who want to understand how Tremula works beneath the public API—from single-node memory layout and zero-allocation fast paths to Paxos elections, lease permits, replication, journals, and partition salvage.

For practical cluster setup and modeling guidance, see [Designing Your Tree](../../guides/designing-your-tree/) and [Running a Cluster](../../guides/clustering/).

## Single-Node Engine Internals

Every Tremula node runs the same multi-shard `Engine`, partitioned into `slot_count` (default 256) independent `Shard` instances.

### Sharded Concurrency & Shared Reader Locks

- Each `Shard` owns a reentrant `Sync::RWLock`, root `Node`, `SlabAllocator`, `ExpiryHeap`, LRU access map, and monotonic `UInt64` version counter.
- Concurrent reads on the same slot run in parallel under shared `Sync::RWLock` read locks, falling back to an exclusive write lock only when idle-TTL refreshes or LRU access tracking are active on that shard.
- Operations on paths under different ownership roots touch different shards and scale across worker threads (`-Dexecution_context --workers=N`).
- Every descendant of an ownership root lives in the same `Shard`, making single-root updates, cascading expiries, atomic `batch` transactions, `hll.merge`, and `bit.op` lock-local.

### Memory Layout & Performance Primitives

- **Off-heap `SlabAllocator`:** `String` and `Bytes` values live in off-heap `malloc`-backed slabs rather than Boehm GC heap objects. This keeps GC pointer-scan sets small and reuses existing slab slots in place when scalar `SET` updates stay within the same size class.
- **`FlatMap(Node)` & `KeyIntern`:** Maps use an open-addressing hash table (`FlatMap(Node)`) with a per-process randomly seeded 64-bit hash and zero-allocation `get_bytes?(Bytes)` lookups. A bounded 4,096-slot lock-free `KeyIntern` table deduplicates repeated short structural keys (`"user"`, `"name"`, `"prefs"`, `"cart"`, etc.) on CBOR decode and map insertion, shrinking GC live object counts and reducing p99 tail latency.
- **Zero-allocation server fast path (`Server#try_fast_path`):** Handles dotted text paths and `KEY_ONLY` Binary Path IR (`"PI"`) requests for `get`, `exists`, `incr`, `del`, scalar `set` (`set_dotted_raw`), and `stream.add` (`stream_add_dotted`, parsing `max_len`/`max_age_ms` without allocating an `opts` Hash and encoding `StreamId` via a stack buffer)—including ACL-enabled connections via pre-computed permission bitmasks and split prefix arrays.
- **Zero-allocation filter evaluation (`TreeNavigator`):** Evaluates query filter predicates (`[?(@.qty > 1)]`) directly against in-memory `Node`s and off-heap `SlabHandle` byte views without intermediate object allocation.
- **Lock-free observability & pipeline coalescing:** Lock-free atomic `Histogram` buckets, 16-way cache-line-padded `MetricsCollector` request counters, copy-on-write `AuthManager` and `PeerPool`, and coalesced pipelined frame writing (`Frame.append`) on both server and client.
- **Compact algorithmic collections:**
  - `StreamData` and `TimeSeriesData`: `Deque`-backed for `O(1)` retention trims, binary-searched range scans, and single-pass streaming window aggregations.
  - `SortedSetData`: compact order-statistic skip list with inline level-0 links for `O(log N)` updates, ranks, and ranges.
  - `HyperLogLogData`: `p = 14` (16,384 registers, ~0.81% standard error), using a sparse 12-byte/register representation that automatically promotes to a fixed 16 KiB dense array at 1,024 registers.
  - `BloomFilterData`: scalable double-hashing filter (FNV-1a + SplitMix64) that appends a new layer (`2×` capacity, `0.5×` error rate) whenever the active layer fills.
- **Clocks, Expiry, GC & PubSub:** Millisecond-resolution coarse UTC `FastClock`, per-shard lazy-compacting `ExpiryHeap`, periodic GC + `malloc_trim(0)` memory return on Linux (`ProcessMemory`), and bounded per-subscription queues with `Sync::RWLock` fan-out (`SubscriptionBroker`) so slow subscribers never stall writers.

## Distributed Cluster Architecture

Nodes pointed at the same `--store` URI form a cluster automatically using the object store as the sole shared coordination point.

### Slot Assignment & Hashing

For any path, Tremula resolves the longest matching `shard_depth` prefix rule, extracts that many leading keys as the ownership root, joins them with a `0x00` byte, and hashes the bytes with 64-bit FNV-1a (`hash % slot_count`).

Each slot maintains:
- One **primary** sequencing writes as `(term, seq)` entries.
- Up to `replication_factor - 1` **in-sync replicas** (`in_sync`).
- Transient **learners** receiving a full slot snapshot (`replica.load`) before joining `in_sync`.
- Transient **backups** assigned immediately on replica loss to buffer unpersisted writes and restore memory-speed `replicated` confirmations before the full transfer finishes.

## Consensus, Permits & Failover

### Numbered Immutable Manifests

Cluster membership, slot placement, shard-depth rules, secondary index definitions, and active cluster format live in sequentially numbered manifests (`manifest/0000000000000001`, `manifest/0000000000000002`, ...):
- Every manifest is created once using atomic create-if-absent (`put_if_absent` / `If-None-Match: *`).
- Only one node can publish epoch `N + 1`, and no transition takes effect until epoch `N + 1` exists in the object store.

### Paxos Elections + Lease Permits

With 3 or more voting nodes (`Control::MIN_COUNCIL = 3`), `Control` and `Council` coordinate manifest changes via single-decree Paxos (`cluster.prepare` / `cluster.accept`) before writing epoch `N + 1`:
- **1–2 voting nodes (no peer majority):** Below `MIN_COUNCIL`, `Control#update` skips Paxos voting and relies on the object store's atomic create-if-absent (`manifest/<epoch+1>`) together with lease expiry/withdrawal (`lease_ttl_ms`). That lets a 1-node `--store` cluster scale cleanly to 2 nodes with full `replication_factor = 2` HA without requiring an odd node count.
- **Permits:** Every primary requires active permits from a majority of voters to execute writes or `"primary"` reads. Peers renew permits on every `cluster.ping` (`failover_timeout / 6`, default 10 ms), valid for `failover_timeout / 2` (default 30 ms).
- **Split-brain prevention:** When a majority votes to replace a silent node, voters stop granting it permits and wait for all previously granted permits to expire before finalizing `cluster.accept`—guaranteeing non-overlapping primaries.
- **Asymmetric network cuts:** Failure detection requires a majority of voters to report a node silent, ages third-party reports up to `failover_timeout / 3`, excuses local pauses, and routes around asymmetric cuts via `cluster.relay` through a mutually reachable peer.
- **No-majority arbitration:** Nodes losing majority contact withdraw after `4 × failover_timeout`, flush pending writes, and write a withdrawal segment; after `15 × failover_timeout`, surviving nodes with store access fence suspended nodes and publish the next manifest directly.
- **Unhealthy store takeover (`relieve`):** If one node loses object-store access while a majority retains it, peers take over its slots. Large snapshot uploads receive size-based transfer allowances and lightweight `probe` reads so slow uploads do not trigger false failovers.

## Replication, Object Store & Local Journals

1. **Primary log & local journal:** Each applied write gets a sequential `(term, seq)` entry in `SlotLog` and (unless `--no-journal`) is appended to per-node sequential `.log` files in `--journal` with CRC-32 record checksums (`--journal-sync` calls `fsync` before confirming).
2. **In-memory replication (`replica.append`):** Entries stream immediately to replicas, learners, and backups, coalescing concurrent writes into one batch per RTT.
3. **Object-store upload (`SlotStore`):** Batched log segments (`log/<node>/<seq>`) group writes across a primary's slots. `durable` writes trigger immediate coalesced uploads; `replicated` and `eventual` writes upload on `--flush-interval` (default 20 ms). Slow store requests are hedged at 250 ms and 1 s.
4. **Compaction & checkpoints:** Small log segments pack periodically, and changed slots write full snapshots (`snap/<slot>/...`) every `--checkpoint-interval` (default 5 min), enabling garbage collection of old segments and local journal files.
5. **Write idempotency (`WriteIds`):** Each slot retains recent `write_id` results for 1 hour (up to 4,096 client sessions per slot) across replicas and snapshots so retries after failover return the original response without re-applying mutations.
6. **Crash recovery:** On restart, a node locks its journal directory, uploads any unpersisted writes to the object store, buries its previous lease, and salvages writes whose slots moved to another primary. If local disk space runs out, `journal_healthy` drops to `0` while memory + object-store operation continues uninterrupted.

## Network Partitions & Salvage

When a partitioned node rejoins holding unpersisted writes that did not reach the new primary, it retains them in `LostWrites` and sends them via `replica.salvage`:
- **Commutative / additive operations merge cleanly:** `incr`, `decr`, `incr_float`, `toggle`, `list.push`, `set.add`, `stream.add`, `stream.group.create`, `stream.group.ack`, `zset.add`, `zset.incr`, `bloom.add`, `hll.add`, `hll.merge`, `ts.add`, and `bit.set`.
- **Overwrite operations (`set`, `merge`, `del`)** apply only to paths untouched since divergence; otherwise the newer primary wins (`conflicting_writes`).
- **Leases** are never resurrected during salvage.
- **Late unconfirmed non-idempotent writes** returning past the 1-hour `write_id` retention window are skipped (`abandoned_writes`).

## Checksummed `TRML` Envelopes & Format Upgrades

Every object written to the object store begins with a 20-byte `TRML` header containing the format version, head length (enabling range-GET metadata reads), and two CRC-32 checksums (header+head and body). Corrupted objects increment `tremula_store_damaged_objects_total`, prevent loading damaged state, and can be repaired in place via `tremula shell -e "save all"` while healthy copies exist in memory.

During rolling upgrades, newer binaries continue writing the cluster's active manifest `format`, report `tremula_cluster_upgradable = 1` once every node supports a newer format, and transition atomically when an operator runs `tremula shell -e upgrade`.
