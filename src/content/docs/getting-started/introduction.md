---
title: What is Tremula?
description: Why a tree-structured in-memory store solves flat-keyspace pain, what Tremula is built for, when not to use it, and current prerelease status.
---

**Tremula** is an in-memory, tree-structured distributed cache and key/value store. Named after *Populus tremula* (the Eurasian aspen, whose groves share one connected root system across many stems), Tremula keeps hot application state in memory across nodes that all recover from a single shared object store.

## The Problem with Flat Keyspaces

Traditional in-memory caches force an awkward trade-off when modeling structured application state like an HTTP session, shopping cart, or tenant workspace:

1. **Store it as one serialized JSON or CBOR blob:** You get one TTL and one `DEL`, but every minor update—incrementing a page-view counter, toggling a feature flag, appending an activity event—requires reading the whole blob back, deserializing it, modifying it, and overwriting it, burning bandwidth and inviting lost-update races.
2. **Explode it into dozens of top-level keys (`session:42:user`, `session:42:views`, `session:42:cart`):** Updates become surgical, but you lose ownership. Expiring or invalidating the session means tracking every key manually, keeping their TTLs synchronized, and cleaning up orphans.

Tremula eliminates that trade-off by replacing the flat top-level keyspace with **one global hierarchical tree rooted at `.`**:

- **Every command targets a path** (`sessions.s42.views`, `sessions.s42.cart[0].qty`, `sessions.s42.events`).
- **Any node can own an entire subtree.** Setting a fixed or sliding idle TTL on `sessions.s42` automatically expires every counter, map, list, set, and stream beneath it—and reading or updating any child refreshes the parent's idle TTL.
- **Rich data structures live anywhere in the tree.** A stream, sorted set, Bloom filter, HyperLogLog, time series, or bitmap does not have to sit at the top level—it can live directly inside a session, tenant, or project node.

## What You Can Build with Tremula

- **Update nested state in place** without read-modify-write round trips—increment counters, toggle flags, deep-merge preferences, and query subtrees with filters and projections. See [The Tree & Data Types](../../guides/data-model/) and [Paths & Queries](../../guides/queries/).
- **Tie lifetimes to entities instead of individual keys** using fixed deadlines, sliding idle TTLs, and cascading ancestor expiry, with whole-entity memory eviction when RAM fills up. See [Expiration & Eviction](../../guides/expiration-and-eviction/).
- **Embed streams, leaderboards, and analytics directly inside your domain tree**—lists, sets, sorted sets, append-only streams with consumer groups, Bloom filters, HyperLogLogs, time series, and bitmaps all share the same path space. See [Choosing a Data Type](../../guides/choosing-a-data-type/).
- **Coordinate concurrent writers safely** with optimistic version checks, atomic single-slot batches with guards and full rollback, and distributed leases with monotonic fencing tokens. See [Batches & Optimistic Concurrency](../../guides/transactions-and-versioning/) and [Distributed Leases](../../guides/leases/).
- **React to changes in real time** over multiplexed push subscriptions (`stream.follow`, `watch`, and `live_query`), and locate entities by nested fields with opt-in secondary indexes. See [Live Subscriptions](../../guides/subscriptions/) and [Secondary Indexes](../../guides/indexes/).
- **Enforce your own rules next to the data** with WebAssembly plugins that validate changes, authorize users, or add atomic methods, and that can be replaced without a restart. See [Gates](../../guides/gates/) and [Objects with Methods](../../guides/objects/).
- **Scale across nodes without an external coordinator**—point servers at one S3, GCS, Azure, or filesystem object store for automatic clustering, in-memory replication, tunable durability, and failover. See [Consistency & Durability](../../guides/consistency-and-durability/) and [Running a Cluster](../../guides/clustering/).

## Good Fit vs. Poor Fit

| Good Fit | Poor Fit |
|---|---|
| **Sessions, carts, and user/tenant state** with mixed scalars, lists, and sliding idle expiration. | **Datasets much larger than cluster RAM.** Tremula is an in-memory store; object storage provides durability and recovery, not disk-backed paging. |
| **Real-time feeds, leaderboards, rate limiters, and feature flags** that benefit from live push updates and specialized structures. | **Complex cross-entity SQL joins or multi-shard ACID transactions.** Atomic `batch` transactions apply within a single ownership slot. |
| **Distributed coordination** via fenced leases, versioned compare-and-swap, and work-queue streams. | **Ad-hoc full-text search or analytical warehouse queries** across billions of historical rows. |
| **Teams wanting durable clustering without operating ZooKeeper or etcd**, using cloud object storage as the single source of truth. | **Environments whose object store lacks atomic create-if-absent (`If-None-Match: *`).** Cluster manifest consensus requires it. |

## Project Status & Client SDKs

:::note[Prerelease (`0.1.0`)]
Tremula is currently in active prerelease (`0.1.0`). Core storage, clustering, durability, security, and operational tooling are implemented and tested, while the ecosystem is still growing.
:::

- **Official client SDKs:** Full-featured `Client` and `ClusterClient` libraries are available for [Crystal](https://github.com/tremula-dev/tremula-crystal), [Ruby](https://github.com/tremula-dev/tremula-ruby), [Node.js / TypeScript](https://github.com/tremula-dev/tremula-node), [Rust](https://github.com/tremula-dev/tremula-rust), [Python](https://github.com/tremula-dev/tremula-python), [Swift](https://github.com/tremula-dev/tremula-swift), [Java](https://github.com/tremula-dev/tremula-java), [.NET](https://github.com/tremula-dev/tremula-dotnet), and [PHP](https://github.com/tremula-dev/tremula-php). See [Clients, Shell & Prepared Paths](../../guides/clients/).
- **Other languages:** The binary wire protocol is small, self-contained (8-byte framing + restricted CBOR payloads), and backed by hex test vectors in the [Wire Protocol Specification](../../reference/protocol/) so clients in Go or other languages can be implemented directly from the spec.

## Where to Go Next

- Start a node and try Tremula in two minutes with the [Quickstart](../quickstart/).
- Build an end-to-end session and cart application in [Build Your First App](../first-app/).
- Learn how paths, types, and ownership roots work in [The Tree & Data Types](../../guides/data-model/).
