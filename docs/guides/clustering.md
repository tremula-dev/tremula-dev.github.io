---
title: Running a Cluster
description: Start with a single node or a multi-node cluster backed by a shared object store, scale across odd or even node counts without downtime, and understand slots, replication, and failover.
---

Tremula clusters form **automatically**—there is no static seed list, ZooKeeper, or etcd to manage. Any nodes pointed at the same `--store` URI (`file://`, `s3://`, `gs://`, or `az://`) discover each other through the shared object store, coordinate slot ownership, replicate data in memory, and persist snapshots and logs.

## Starting Small & Scaling Up

You do not need to deploy three nodes on day one. Choose the single-node mode that fits whether you plan to add nodes later:

### Option A: Single-Node Cluster (`--store=...`) — Recommended if You Plan to Scale Out

Point a single node at an object store (for example `s3://`, `gs://`, `az://`, or a shared `file://` directory):

```bash
./bin/tremula \
  --store=s3://my-bucket/tremula \
  --advertise-host=10.0.1.10 \
  --advertise-port=7420 \
  --write-consistency=eventual # optional: memory-speed writes with async flush
```

- **Works cleanly with 1 node:** The cluster initializes the manifest and assigns all slots to the lone node (`min(replication_factor, available_nodes)`). Even with the default `--replication-factor=2`, writes never stall waiting for nonexistent replicas: `"eventual"` writes return from memory immediately, while `"replicated"` and `"durable"` writes confirm once flushed to the object store.
- **Zero-downtime scale-out:** Whenever you need more capacity or high availability, start node 2 (and later node 3, 4, …) pointed at the same `--store` URI. New nodes join automatically, take over a balanced share of primary slots, and replicate in-memory copies up to `replication_factor` without restarting node 1.
- **Moving from `file://` to S3/GCS/Azure later:** If you start with a local `file://` directory on one host and later expand across machines, migrate the dataset into a cloud bucket with `tremula backup` and `tremula restore` (see [Backups & Restores](/guides/operations/#backups--restores)).

### Option B: Pure Standalone (No `--store`)

Starting `tremula` without `--store` runs a single purely in-memory process with no object store, journal, or cluster background tasks.

<Caution title="Standalone nodes cannot live-join a cluster">
Because cluster membership, leases, and split-brain fencing are anchored on the shared object store, you cannot attach additional nodes to a running standalone process. Switching from standalone to a cluster requires restarting with `--store=...` (starting empty or repopulating from your application). If you expect to scale out later, start with a single node using `--store`.
</Caution>

## Hands-On: 3-Node Local Cluster

<Note title="Stop any standalone server first">
If you still have a standalone Tremula node listening on port `7420` from the [Quickstart](/getting-started/quickstart/), stop it (`Ctrl+C`) before starting the 3-node cluster below so ports `7420`, `7421`, and `7422` are free.
</Note>

### 1. Create a Shared Local Store and Launch 3 Nodes

Using `file://` lets you exercise the full cluster stack—manifests, Paxos elections, replication, local journals, and failover—on one machine:

```bash
rm -rf /tmp/tremula-store && mkdir -p /tmp/tremula-store

./bin/tremula --port=7420 --admin-port=9090 --node-name=n1 --store=file:///tmp/tremula-store --shard-depth=sessions=2 &
./bin/tremula --port=7421 --admin-port=9091 --node-name=n2 --store=file:///tmp/tremula-store &
./bin/tremula --port=7422 --admin-port=9092 --node-name=n3 --store=file:///tmp/tremula-store &
```

Notice that `--shard-depth=sessions=2` only needs to be specified when initializing the store—the first node records it in the cluster manifest and the other nodes adopt it automatically.

### 2. Inspect Cluster Topology

Query any node with `tremula shell` to verify all three nodes joined and divided the 256 slots across primaries and in-sync replicas:

```bash
./bin/tremula shell -p 7420 -e "cluster"
```

You can also check readiness and Prometheus metrics on each node's admin port:

```bash
curl http://127.0.0.1:9090/readyz
curl http://127.0.0.1:9091/readyz
curl http://127.0.0.1:9092/readyz
```

### 3. Verify Routing & Durability with `ClusterClient`

Run a quick program using `ClusterClient`, which learns the slot map from any seed node, routes writes directly to slot primaries, and retries idempotently across failovers:

<Tabs sync="lang">
<Tab title="Crystal">
```crystal title="verify_cluster.cr"
require "tremula"

cluster = Tremula::ClusterClient.new(
  seeds: [{"127.0.0.1", 7420}, {"127.0.0.1", 7421}, {"127.0.0.1", 7422}],
  write_timeout: 15.seconds,
)

begin
  cluster.set("sessions.s1", {"user" => "Ada", "views" => 0_i64}, consistency: "durable")
  cluster.incr("sessions.s1.views", consistency: "replicated")
  puts "Views: #{cluster.get("sessions.s1.views")}" # => 1
  puts "Active nodes: #{cluster.nodes.map(&.name).sort}"
ensure
  cluster.close
end
```
</Tab>
<Tab title="Ruby">
```ruby title="verify_cluster.rb"
require "tremula"

Tremula::ClusterClient.open(
  seeds: [["127.0.0.1", 7420], ["127.0.0.1", 7421], ["127.0.0.1", 7422]],
  write_timeout: 15.0
) do |cluster|
  cluster.set("sessions.s1", { "user" => "Ada", "views" => 0 }, consistency: "durable")
  cluster.incr("sessions.s1.views", consistency: "replicated")
  puts "Views: #{cluster.get("sessions.s1.views")}" # => 1
  puts "Active nodes: #{cluster.nodes.map(&:name).sort}"
end
```
</Tab>
<Tab title="TypeScript">
```ts title="verify_cluster.ts"
import { ClusterClient } from "@tremula/client";

const cluster = await ClusterClient.connect({
  seeds: [
    ["127.0.0.1", 7420],
    ["127.0.0.1", 7421],
    ["127.0.0.1", 7422],
  ],
  writeTimeoutMs: 15_000,
});

try {
  await cluster.set("sessions.s1", { user: "Ada", views: 0 }, { consistency: "durable" });
  await cluster.incr("sessions.s1.views", 1, { consistency: "replicated" });
  console.log("Views:", await cluster.get("sessions.s1.views")); // 1
  console.log("Active nodes:", cluster.nodes.map((n) => n.name).sort());
} finally {
  await cluster.close();
}
```
</Tab>
<Tab title="Rust">
```rust title="verify_cluster.rs"
use std::time::Duration;
use tremula::{tremula_map, ClusterClient, ClusterConfig, SetOptions};

#[tokio::main]
async fn main() -> tremula::Result<()> {
    let config = ClusterConfig::new(vec![
        ("127.0.0.1".into(), 7420),
        ("127.0.0.1".into(), 7421),
        ("127.0.0.1".into(), 7422),
    ])
    .with_write_timeout(Duration::from_secs(15));

    let cluster = ClusterClient::connect_with_config(config).await?;

    cluster
        .set_with_options(
            "sessions.s1",
            tremula_map! { "user" => "Ada", "views" => 0_i64 },
            SetOptions::new().consistency("durable"),
        )
        .await?;
    cluster
        .incr_with_consistency("sessions.s1.views", 1, Some("replicated"))
        .await?;
    println!("Views: {}", cluster.get("sessions.s1.views").await?); // 1

    let mut names: Vec<String> = cluster.nodes().into_iter().map(|n| n.name).collect();
    names.sort();
    println!("Active nodes: {names:?}");

    cluster.close().await;
    Ok(())
}
```
</Tab>
<Tab title="Python">
```python title="verify_cluster.py"
from tremula import ClusterClient

with ClusterClient(
    seeds=[("127.0.0.1", 7420), ("127.0.0.1", 7421), ("127.0.0.1", 7422)],
    write_timeout=15.0,
) as cluster:
    cluster.set("sessions.s1", {"user": "Ada", "views": 0}, consistency="durable")
    cluster.incr("sessions.s1.views", consistency="replicated")
    print("Views:", cluster.get("sessions.s1.views"))  # 1
    print("Active nodes:", sorted(n.name for n in cluster.nodes))
```
</Tab>
<Tab title="Swift">
```swift title="verify_cluster.swift"
import Tremula

let cluster = try await TremulaClusterClient.connect(
    seeds: [("127.0.0.1", 7420), ("127.0.0.1", 7421), ("127.0.0.1", 7422)],
    writeTimeout: .seconds(15)
)
defer { cluster.closeSync() }

try await cluster.set("sessions.s1", value: ["user": "Ada", "views": 0], consistency: "durable")
try await cluster.incr("sessions.s1.views", consistency: "replicated")
print("Views: \(try await cluster.get("sessions.s1.views"))") // 1
print("Active nodes: \(cluster.nodes.map(\.name).sorted())")
```
</Tab>
<Tab title="Java">
```java title="VerifyCluster.java"
import dev.tremula.SetOptions;
import dev.tremula.TremulaClusterClient;

import java.time.Duration;
import java.util.List;
import java.util.Map;

try (TremulaClusterClient cluster = TremulaClusterClient.builder()
        .addSeed("127.0.0.1", 7420)
        .addSeed("127.0.0.1", 7421)
        .addSeed("127.0.0.1", 7422)
        .writeTimeout(Duration.ofSeconds(15))
        .build()) {

    cluster.set(
            "sessions.s1",
            Map.of("user", "Ada", "views", 0L),
            SetOptions.builder().consistency("durable").build()
    );
    cluster.incr("sessions.s1.views", 1L, "replicated");
    System.out.println("Views: " + cluster.get("sessions.s1.views")); // 1

    List<String> names = cluster.getNodes().stream()
            .map(TremulaClusterClient.NodeInfo::name)
            .sorted()
            .toList();
    System.out.println("Active nodes: " + names);
}
```
</Tab>
<Tab title="C#">
```csharp title="VerifyCluster.cs"
using Tremula;

await using var cluster = await TremulaClusterClient.ConnectAsync(
    seeds: [("127.0.0.1", 7420), ("127.0.0.1", 7421), ("127.0.0.1", 7422)],
    writeTimeout: TimeSpan.FromSeconds(15));

await cluster.SetAsync(
    "sessions.s1",
    new Dictionary<string, object?> { ["user"] = "Ada", ["views"] = 0L },
    consistency: "durable");
await cluster.IncrAsync("sessions.s1.views", consistency: "replicated");
Console.WriteLine($"Views: {await cluster.GetAsync("sessions.s1.views")}"); // 1

var names = cluster.Nodes.Select(n => n.Name).Order().ToList();
Console.WriteLine($"Active nodes: [{string.Join(", ", names)}]");
```
</Tab>
<Tab title="PHP">
```php title="verify_cluster.php"
<?php

declare(strict_types=1);

use Tremula\ClusterClient;

$cluster = new ClusterClient(
    seeds: [
        ['127.0.0.1', 7420],
        ['127.0.0.1', 7421],
        ['127.0.0.1', 7422],
    ],
    writeTimeout: 15.0,
);

try {
    $cluster->set('sessions.s1', ['user' => 'Ada', 'views' => 0], consistency: 'durable');
    $cluster->incr('sessions.s1.views', consistency: 'replicated');
    echo 'Views: ' . $cluster->get('sessions.s1.views') . "\n"; // 1

    $names = array_column($cluster->getNodes(), 'name');
    sort($names);
    echo 'Active nodes: ' . json_encode($names) . "\n";
} finally {
    $cluster->close();
}
```
</Tab>
</Tabs>

### 4. Test Live Failover (Optional)

While the cluster is running, stop one node (or drain it cleanly with `./bin/tremula shell -p 7420 -e "drain n3"`). Within tens of milliseconds, the remaining two nodes elect new primaries for `n3`'s slots and continue serving reads and writes without data loss.

When finished, stop the background nodes (`pkill -f "tremula --port=742"`).

## How a Cluster Operates

### Slots, Primaries, Replicas, and Learners

Every cluster partitions the tree into **slots** (256 by default; see [Designing Your Tree](/guides/designing-your-tree/)). Each slot has:

- **One primary:** Validates and applies writes, sequences them in order, streams them to replicas, and uploads batched logs and periodic snapshots to the object store.
- **In-sync replicas (`replication_factor - 1`, default 1):** Hold live in-memory copies of the slot, serve `"eventual"` reads, and take over immediately if the primary fails.
- **Learners (transient):** Nodes receiving a full slot transfer when joining or recovering before promotion to `in_sync`.
- **Backups (transient):** If a replica is lost, the cluster immediately assigns a temporary backup node to buffer incoming writes not yet in the object store so `"replicated"` writes stay fast while a full transfer runs.

### Any-Node Forwarding vs. `ClusterClient`

Every node in the cluster knows the full slot map (published in numbered immutable manifests in the object store):

- A plain `Client` (or `tremula shell`) connected to *any* node works seamlessly—non-owning nodes transparently forward single-slot commands to the primary, scatter cross-slot reads/deletes, and relay live subscriptions.
- `ClusterClient` eliminates that extra network hop by caching the topology locally, sending writes straight to slot primaries, balancing `"eventual"` reads across in-sync copies, and attaching `write_id`s for safe failover retries.

### Write Lifecycle

1. **Apply on primary:** The primary acquires the slot lock, executes the command, appends it to its replication log (and local disk journal unless `--no-journal` is set), and returns immediately if `consistency: "eventual"`.
2. **Replicate in memory:** The primary streams coalesced write batches to in-sync replicas (and any learners/backups). Once all in-sync replicas confirm, `consistency: "replicated"` writes reply.
3. **Persist to object store:** Batched log segments upload continuously (`--flush-interval`, default 20 ms) or immediately for `consistency: "durable"` writes. Every `--checkpoint-interval` (default 5 minutes), changed slots write full CRC-32 checksummed snapshots so older log segments can be reclaimed.

### Failover, Node Counts & Split-Brain Protection

**Uneven (odd) node counts are not required.** You can scale cleanly through `1 → 2 → 3 → 4 → …` nodes without risking split-brain or deadlocking on an even-sized network split, because Tremula combines peer-majority voting with atomic object-store arbitration:

| Node Count | Safe & HA? | How Failover & Split-Brain Protection Work |
|---|---|---|
| **1 node** (`--store`) | Durable via store (no in-memory replica) | Owns all slots. On restart, reloads snapshots and log segments from the object store and local journal. |
| **2 nodes** | Yes (`replication_factor = 2` fully active) | Below 3 voters there is no peer majority when a node fails, so the **object store arbitrates** via atomic create-if-absent on `manifest/<epoch+1>`. After waiting out the failed node's lease/withdrawal (`~lease_ttl_ms`, default 10 s), the surviving node takes over all slots safely. |
| **3 nodes** | Yes (sweet spot for fastest failover) | Uses **Council majority permits**: peers continuously renew short-lived permits to every primary. When 1 node crashes or partitions, the surviving 2-of-3 majority revokes its permits and promotes an in-sync replica in tens to hundreds of milliseconds (`~failover_timeout_ms`) without waiting for object-store leases. |
| **4+ nodes (even or odd)** | Yes | Any single-node failure (and up to `⌊(N-1)/2⌋` failures) uses fast peer-majority failover (e.g., 3 of 4 alive). If an even cluster splits cleanly in half (such as 2 vs. 2) so neither side has a majority, nodes without a majority **withdraw** (stop serving, flush pending writes to the store) and fall back to **object-store arbitration**, allowing one side to resume cleanly instead of stalling indefinitely. |

If a partitioned node later rejoins holding unpersisted writes, Tremula merges commutative operations cleanly via **salvage** (and never resurrects expired leases).

## Next Steps

- Prepare for production Kubernetes/Helm deployment, sizing, backups, and alerts in the [Operations Runbook](/guides/operations/).
- Dive into Paxos manifest elections, lease permits, local journals, and `TRML` checksums in [Storage & Cluster Internals](/internals/architecture/).
