---
title: Consistency & Durability
description: Choosing write durability (eventual, replicated, durable), read consistency (eventual, primary), idempotent write retries, and how Tremula behaves during crashes, partitions, and object-store outages.
---

In standalone mode, Tremula is an in-memory single-node store. In cluster mode (when started with `--store`), every slot has a **primary** node, optional in-memory **replicas**, a local disk **journal**, and a shared **object store**—allowing you to choose the exact latency-vs.-durability trade-off per cluster or per individual command.

## Write Consistency Levels

Every mutating command accepts `consistency` (`opts["consistency"]`), overriding the server's `--write-consistency` default (normally `"durable"`):

| Level | Confirmed When | Typical Latency | Survives Primary Crash? | Survives Full Cluster Loss? |
|---|---|---|---|---|
| `"eventual"` | Applied on the primary (and appended to its local journal if enabled). Replicates and uploads asynchronously (`--flush-interval`, default 20 ms). | Sub-millisecond (memory speed) | No—unless recovered from local journal on restart | No (until next async upload) |
| `"replicated"` | Applied on the primary **and** every in-sync replica (or uploaded to the object store if no in-sync replica currently exists). | ~1 LAN RTT | Yes | No (until next async upload) |
| `"durable"` *(default)* | Applied on the primary **and** persisted to the shared object store (coalesced across concurrent writers). | 1 object-store PUT | Yes | Yes |

<Tabs sync="lang">
<Tab title="Crystal">
```crystal title="write_consistency.cr"
# Fast analytics counter: tolerate losing the last few milliseconds on a sudden crash
cluster.incr("metrics.homepage.views", consistency: "eventual")

# Low-latency session state: survives single-node failure at LAN speed
cluster.set("sessions.s1.prefs.theme", "dark", consistency: "replicated")

# Checkout record: confirmed only after reaching the object store
cluster.set("orders.o99.status", "paid", consistency: "durable")
```
</Tab>
<Tab title="Ruby">
```ruby title="write_consistency.rb"
# Fast analytics counter: tolerate losing the last few milliseconds on a sudden crash
cluster.incr("metrics.homepage.views", consistency: "eventual")

# Low-latency session state: survives single-node failure at LAN speed
cluster.set("sessions.s1.prefs.theme", "dark", consistency: "replicated")

# Checkout record: confirmed only after reaching the object store
cluster.set("orders.o99.status", "paid", consistency: "durable")
```
</Tab>
<Tab title="TypeScript">
```ts title="write_consistency.ts"
// Fast analytics counter: tolerate losing the last few milliseconds on a sudden crash
await cluster.incr("metrics.homepage.views", 1, { consistency: "eventual" });

// Low-latency session state: survives single-node failure at LAN speed
await cluster.set("sessions.s1.prefs.theme", "dark", { consistency: "replicated" });

// Checkout record: confirmed only after reaching the object store
await cluster.set("orders.o99.status", "paid", { consistency: "durable" });
```
</Tab>
<Tab title="Rust">
```rust title="write_consistency.rs"
use tremula::SetOptions;

// Fast analytics counter: tolerate losing the last few milliseconds on a sudden crash
cluster
    .incr_with_consistency("metrics.homepage.views", 1, Some("eventual"))
    .await?;

// Low-latency session state: survives single-node failure at LAN speed
cluster
    .set_with_options(
        "sessions.s1.prefs.theme",
        "dark",
        SetOptions::new().consistency("replicated"),
    )
    .await?;

// Checkout record: confirmed only after reaching the object store
cluster
    .set_with_options(
        "orders.o99.status",
        "paid",
        SetOptions::new().consistency("durable"),
    )
    .await?;
```
</Tab>
<Tab title="Python">
```python title="write_consistency.py"
# Fast analytics counter: tolerate losing the last few milliseconds on a sudden crash
cluster.incr("metrics.homepage.views", consistency="eventual")

# Low-latency session state: survives single-node failure at LAN speed
cluster.set("sessions.s1.prefs.theme", "dark", consistency="replicated")

# Checkout record: confirmed only after reaching the object store
cluster.set("orders.o99.status", "paid", consistency="durable")
```
</Tab>
<Tab title="Swift">
```swift title="write_consistency.swift"
// Fast analytics counter: tolerate losing the last few milliseconds on a sudden crash
try await cluster.incr("metrics.homepage.views", consistency: "eventual")

// Low-latency session state: survives single-node failure at LAN speed
try await cluster.set("sessions.s1.prefs.theme", value: "dark", consistency: "replicated")

// Checkout record: confirmed only after reaching the object store
try await cluster.set("orders.o99.status", value: "paid", consistency: "durable")
```
</Tab>
<Tab title="Java">
```java title="WriteConsistency.java"
import dev.tremula.SetOptions;

// Fast analytics counter: tolerate losing the last few milliseconds on a sudden crash
cluster.incr("metrics.homepage.views", 1L, "eventual");

// Low-latency session state: survives single-node failure at LAN speed
cluster.set("sessions.s1.prefs.theme", "dark", SetOptions.builder().consistency("replicated").build());

// Checkout record: confirmed only after reaching the object store
cluster.set("orders.o99.status", "paid", SetOptions.builder().consistency("durable").build());
```
</Tab>
<Tab title="C#">
```csharp title="WriteConsistency.cs"
// Fast analytics counter: tolerate losing the last few milliseconds on a sudden crash
await cluster.IncrAsync("metrics.homepage.views", consistency: "eventual");

// Low-latency session state: survives single-node failure at LAN speed
await cluster.SetAsync("sessions.s1.prefs.theme", "dark", consistency: "replicated");

// Checkout record: confirmed only after reaching the object store
await cluster.SetAsync("orders.o99.status", "paid", consistency: "durable");
```
</Tab>
<Tab title="PHP">
```php title="write_consistency.php"
<?php

// Fast analytics counter: tolerate losing the last few milliseconds on a sudden crash
$cluster->incr('metrics.homepage.views', consistency: 'eventual');

// Low-latency session state: survives single-node failure at LAN speed
$cluster->set('sessions.s1.prefs.theme', 'dark', consistency: 'replicated');

// Checkout record: confirmed only after reaching the object store
$cluster->set('orders.o99.status', 'paid', consistency: 'durable');
```
</Tab>
</Tabs>

<Note title="Standalone vs. single-node cluster">
A pure standalone server (without `--store`) only accepts `"eventual"` (or omitted) write consistency; requesting `"replicated"` fails with `NOREPLICAS` and requesting `"durable"` fails with `NOSTORE`. On a **1-node cluster** started with `--store`, all three consistency levels work: `"replicated"` detects that no replica exists yet and confirms once flushed to the object store. Inside an atomic `batch`, set `consistency` on the outer `batch` call—not on individual nested operations.
</Note>

## Read Consistency Levels

Every read command accepts `consistency`:

| Level | Served By | Behavior |
|---|---|---|
| `"eventual"` *(default)* | Slot primary or any in-sync replica within ~1 second of the primary. | Scales read throughput across replicas. When using `ClusterClient`, reads to a slot you wrote within the last **1,500 ms** automatically route to the primary for read-your-writes consistency. |
| `"primary"` | Slot primary only (verifying active majority permits). | Always reflects every previously confirmed write on that slot, even from other clients. |

<Tabs sync="lang">
<Tab title="Crystal">
```crystal title="read_consistency.cr"
# Eventual read (may hit an in-sync replica)
theme = cluster.get("sessions.s1.prefs.theme")

# Primary read (always sees the latest confirmed write from any client)
status = cluster.get("orders.o99.status", consistency: "primary")
```
</Tab>
<Tab title="Ruby">
```ruby title="read_consistency.rb"
# Eventual read (may hit an in-sync replica)
theme = cluster.get("sessions.s1.prefs.theme")

# Primary read (always sees the latest confirmed write from any client)
status = cluster.get("orders.o99.status", consistency: "primary")
```
</Tab>
<Tab title="TypeScript">
```ts title="read_consistency.ts"
// Eventual read (may hit an in-sync replica)
const theme = await cluster.get("sessions.s1.prefs.theme");

// Primary read (always sees the latest confirmed write from any client)
const status = await cluster.get("orders.o99.status", { consistency: "primary" });
```
</Tab>
<Tab title="Rust">
```rust title="read_consistency.rs"
// Eventual read (may hit an in-sync replica)
let theme = cluster.get("sessions.s1.prefs.theme").await?;

// Primary read (always sees the latest confirmed write from any client)
let status = cluster
    .get_with_consistency("orders.o99.status", Some("primary"))
    .await?;
```
</Tab>
<Tab title="Python">
```python title="read_consistency.py"
# Eventual read (may hit an in-sync replica)
theme = cluster.get("sessions.s1.prefs.theme")

# Primary read (always sees the latest confirmed write from any client)
status = cluster.get("orders.o99.status", consistency="primary")
```
</Tab>
<Tab title="Swift">
```swift title="read_consistency.swift"
// Eventual read (may hit an in-sync replica)
let theme = try await cluster.get("sessions.s1.prefs.theme")

// Primary read (always sees the latest confirmed write from any client)
let status = try await cluster.get("orders.o99.status", consistency: "primary")
```
</Tab>
<Tab title="Java">
```java title="ReadConsistency.java"
// Eventual read (may hit an in-sync replica)
Object theme = cluster.get("sessions.s1.prefs.theme");

// Primary read (always sees the latest confirmed write from any client)
Object status = cluster.get("orders.o99.status", "primary");
```
</Tab>
<Tab title="C#">
```csharp title="ReadConsistency.cs"
// Eventual read (may hit an in-sync replica)
var theme = await cluster.GetAsync("sessions.s1.prefs.theme");

// Primary read (always sees the latest confirmed write from any client)
var status = await cluster.GetAsync("orders.o99.status", consistency: "primary");
```
</Tab>
<Tab title="PHP">
```php title="read_consistency.php"
<?php

// Eventual read (may hit an in-sync replica)
$theme = $cluster->get('sessions.s1.prefs.theme');

// Primary read (always sees the latest confirmed write from any client)
$status = $cluster->get('orders.o99.status', consistency: 'primary');
```
</Tab>
</Tabs>

## Idempotent Write Retries (`write_id`)

When a network glitch or primary failover interrupts a write in flight, the client cannot tell whether the primary applied the mutation before failing. Retrying a non-idempotent command like `incr` or `list.push` blindly could apply it twice.

Tremula solves this with **`write_id`**:

- `ClusterClient` attaches a per-slot `write_id` (`[session, number, oldest]`) automatically to every write and retries safely across failovers until the cluster confirms it (or `write_timeout` expires).
- Each slot remembers recent `write_id` results for **1 hour** (up to 4,096 active client sessions per slot), replicating and persisting them alongside the data.
- If a retry reaches the primary (or a newly elected primary) for a `write_id` that already succeeded, Tremula returns the **original result without re-executing the mutation**.

If you are building a custom client, see [`write_id` in the Command Reference](/reference/commands/#common-options-consistency-write_id-and-params) and [Error Retry Safety](/reference/commands/#error-codes).

## What Happens During Failures?

Understanding failure behavior helps you pick the right `consistency` level and operational alerts:

| Failure Scenario | What Happens to Reads | What Happens to Writes | Recovery Behavior |
|---|---|---|---|
| **Single node crashes** (3+ node cluster, `replication_factor >= 2`) | Surviving replicas continue serving `eventual` reads immediately; `primary` reads resume after fast peer-quorum failover (~40–100 ms). | `ClusterClient` retries in-flight writes automatically on the newly elected primary with the same `write_id`. Any `replicated` or `durable` write already confirmed is preserved. | A majority of voters revokes the crashed node's permits and elects an in-sync replica as primary. Replicas rebuild automatically. |
| **Single node crashes** (2-node cluster, `replication_factor = 2`) | Surviving replica continues serving `eventual` reads immediately; `primary` reads resume once the survivor takes over via object-store arbitration (`~lease_ttl_ms`). | `ClusterClient` retries in-flight writes automatically with the same `write_id`. Confirmed `replicated` and `durable` writes are preserved. | With fewer than 3 voters, the object store arbitrates manifest creation after waiting out the dead node's lease/withdrawal, and the survivor takes over all slots safely. |
| **Network partition (minority or even 2-vs-2 split)** | Nodes without a majority stop receiving permits and withdraw from serving `primary` reads after `4 × failover_timeout`. | Nodes without a majority stop accepting writes once permits expire. Any unpersisted `eventual` writes made before withdrawal are retained for salvage. | If a majority side exists, it fails over immediately; in an exact even split (no majority), withdrawing nodes flush to the store and one side resumes via object-store arbitration. When connectivity returns, rejoined nodes replay retained writes via **salvage** (additive ops merge; overwrites apply only if untouched; **leases are never resurrected**). |
| **Object-store outage** | All reads continue normally from in-memory primaries and replicas while leases remain valid. | `durable` writes fail fast with `NOSTORE` after `--store-timeout` (default 2 s). `replicated` and `eventual` writes continue in memory (and local journal) while the cluster stays up. | Once the object store returns, queued writes flush automatically. **Do not restart nodes during an object-store outage**, as restarting nodes cannot reload state without the store. |
| **Local journal disk fills or fails** | Unaffected. | Unaffected—memory replication and object-store uploads continue normally. | `tremula_journal_healthy` drops to `0` and recovers automatically once disk space returns. |
| **Full cluster power loss** | Unavailable until nodes restart. | Any `durable` write is safe in the object store; any `eventual` / `replicated` write persisted with `--journal-sync` is uploaded from surviving local journals on restart. | Nodes restart against `--store`, load snapshots and log segments from the object store, and upload any remaining journal entries. |

## Next Steps

- Ready to launch a multi-node cluster? Follow [Running a Cluster](/guides/clustering/).
- Curious how Paxos elections, lease permits, journals, and salvage work internally? Read [Storage & Cluster Internals](/internals/architecture/).
