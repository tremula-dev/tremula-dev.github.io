---
title: Running a Cluster
description: Launch a 3-node local cluster backed by a shared object store, verify topology and ClusterClient routing, and understand slots, primaries, replicas, and failover.
---

Tremula clusters form **automatically**—there is no static seed list, ZooKeeper, or etcd to manage. Any nodes pointed at the same `--store` URI (`file://`, `s3://`, `gs://`, or `az://`) discover each other through the shared object store, coordinate slot ownership, replicate data in memory, and persist snapshots and logs.

## Hands-On: 3-Node Local Cluster

:::note[Stop any standalone server first]
If you still have a standalone Tremula node listening on port `7420` from the [Quickstart](../../getting-started/quickstart/), stop it (`Ctrl+C`) before starting the 3-node cluster below so ports `7420`, `7421`, and `7422` are free.
:::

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

Run a quick Crystal program using `Tremula::ClusterClient`, which learns the slot map from any seed node, routes writes directly to slot primaries, and retries idempotently across failovers:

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

### 4. Test Live Failover (Optional)

While the cluster is running, stop one node (or drain it cleanly with `./bin/tremula shell -p 7420 -e "drain n3"`). Within tens of milliseconds, the remaining two nodes elect new primaries for `n3`'s slots and continue serving reads and writes without data loss.

When finished, stop the background nodes (`pkill -f "tremula --port=742"`).

## How a Cluster Operates

### Slots, Primaries, Replicas, and Learners

Every cluster partitions the tree into **slots** (256 by default; see [Designing Your Tree](../designing-your-tree/)). Each slot has:

- **One primary:** Validates and applies writes, sequences them in order, streams them to replicas, and uploads batched logs and periodic snapshots to the object store.
- **In-sync replicas (`replication_factor - 1`, default 1):** Hold live in-memory copies of the slot, serve `"eventual"` reads, and take over immediately if the primary fails.
- **Learners (transient):** Nodes receiving a full slot transfer when joining or recovering before promotion to `in_sync`.
- **Backups (transient):** If a replica is lost, the cluster immediately assigns a temporary backup node to buffer incoming writes not yet in the object store so `"replicated"` writes stay fast while a full transfer runs.

### Any-Node Forwarding vs. `ClusterClient`

Every node in the cluster knows the full slot map (published in numbered immutable manifests in the object store):

- A plain `Tremula::Client` (or `tremula shell`) connected to *any* node works seamlessly—non-owning nodes transparently forward single-slot commands to the primary, scatter cross-slot reads/deletes, and relay live subscriptions.
- `Tremula::ClusterClient` eliminates that extra network hop by caching the topology locally, sending writes straight to slot primaries, balancing `"eventual"` reads across in-sync copies, and attaching `write_id`s for safe failover retries.

### Write Lifecycle

1. **Apply on primary:** The primary acquires the slot lock, executes the command, appends it to its replication log (and local disk journal unless `--no-journal` is set), and returns immediately if `consistency: "eventual"`.
2. **Replicate in memory:** The primary streams coalesced write batches to in-sync replicas (and any learners/backups). Once all in-sync replicas confirm, `consistency: "replicated"` writes reply.
3. **Persist to object store:** Batched log segments upload continuously (`--flush-interval`, default 20 ms) or immediately for `consistency: "durable"` writes. Every `--checkpoint-interval` (default 5 minutes), changed slots write full CRC-32 checksummed snapshots so older log segments can be reclaimed.

### Failover & Split-Brain Protection

With 3 or more nodes, cluster leadership uses **majority permits**:

- Peers continuously renew short-lived permits to every primary. A primary can only serve writes or `"primary"` reads while holding permits from a majority of voters.
- If a node crashes or becomes unreachable to a majority, voters stop renewing its permits, wait for existing permits to expire, and publish the next numbered manifest (using atomic create-if-absent in the object store) promoting an in-sync replica—ensuring two primaries never overlap for the same slot.
- If a partitioned node later rejoins with unpersisted writes, Tremula merges commutative operations cleanly via **salvage** (and never resurrects expired leases).

## Next Steps

- Prepare for production Kubernetes/Helm deployment, sizing, backups, and alerts in the [Operations Runbook](../operations/).
- Dive into Paxos manifest elections, lease permits, local journals, and `TRML` checksums in [Storage & Cluster Internals](../../internals/architecture/).
