---
title: Choosing a Data Type
description: Task-oriented decision tables comparing Tremula's Lists, Streams, Sorted Sets, Sets, Bloom Filters, HyperLogLogs, Time Series, and Bitmaps.
---

Because Tremula places every data structure inside the same hierarchical tree, you can embed a queue, leaderboard, activity log, or analytics sketch directly inside a session, tenant, or project node. Use the decision tables below to pick the right structure for each task.

## Queues, Feeds & Leaderboards: List vs. Stream vs. Sorted Set

| Need | Best Choice | Why |
|---|---|---|
| **Simple FIFO queue or LIFO stack** (single consumer pool, pop-and-discard) | **List** (`list`) | `list.push` / `list.pop` on either end with `left: true | false`, plus indexed access (`items[0]`). Consumed items are removed immediately. |
| **Nested JSON-style array of objects** (`cart[0].qty`, `cart[?(@.qty > 1)]`) | **List** (`list`) | Supports path indexing, slices, wildcards, and filter expressions directly on element fields. |
| **Durable append-only event log or activity feed** with replay and live tailing | **Stream** (`stream`) | Monotonic `<timestamp_ms>-<seq>` IDs, bounded retention (`max_len` / `max_age_ms`), gapless replay via `stream.follow`, and competing consumer groups with acknowledgment tracking. |
| **Fan-out to multiple independent consumers** (audit log + webhooks + analytics) | **Stream** (`stream`) | Each consumer group or `stream.follow` subscriber maintains its own position without removing entries for others. |
| **Leaderboard, priority queue, or delayed job scheduler** | **Sorted Set** (`zset`) | Unique members ordered by a `Float64` score with `O(log N)` rank lookup, score ranges (`zset.range_by_score`), and atomic `zset.pop_min` / `zset.pop_max`. |

## Membership & Cardinality: Set vs. Bloom Filter vs. HyperLogLog

| Need | Best Choice | Memory Profile | Accuracy | Can Remove / Enumerate? |
|---|---|---|---|---|
| **Exact membership, tags, roles, small-to-medium unique lists** | **Set** (`set`) | Proportional to total member bytes | 100% exact | Yes (`set.rem`, `set.members`) |
| **High-scale "have we seen this?" deduplication** (millions of URLs, emails, message IDs) | **Bloom Filter** (`bloom`) | ~1–2 bytes per item (auto-scaling layers) | Small configurable **false-positive** rate; **zero false negatives** | No removals or enumeration |
| **Approximate distinct counts** (daily unique visitors, unique IPs per tenant) | **HyperLogLog** (`hll`) | Sparse for small sets; fixed **16 KiB** max even at millions of uniques | ~0.81% standard error | No membership checks or enumeration; supports same-slot `hll.merge` rollups |
| **Dense integer-ID flags** (user ID `42` active today, feature flags by numeric ID) | **Bitmap** (`bytes` + `bit.*`) | 1 bit per offset (up to 64 MiB / 536M bits) | 100% exact | Exact bit `get`/`set`, `bit.count`, and bitwise `AND`/`OR`/`XOR`/`NOT` across bitmaps |

## Events vs. Metrics: Stream vs. Time Series

| Need | Best Choice | Why |
|---|---|---|
| **Structured payloads over time** (`{"type" => "checkout", "sku" => "book-1", "user" => "u42"}`) | **Stream** (`stream`) | Stores arbitrary maps, lists, or scalars per entry; supports consumer groups and live push following (`stream.follow`). |
| **Numeric measurements over time** (latency ms, CPU %, sensor readings) with downsampling | **Time Series** (`ts`) | Compact `(timestamp_ms, Float64)` samples with `max_len` / `max_age_ms` retention and single-pass window aggregations (`avg`, `sum`, `min`, `max`, `count`, `first`, `last`). |

## Next Steps

- Hands-on code examples for lists, sets, sorted sets, Bloom filters, HyperLogLogs, time series, and bitmaps: [Lists, Sets, Sorted Sets & Analytics](/guides/specialized-structures/).
- Event logs, retention trimming, and consumer groups: [Streams & Consumer Groups](/guides/streams/).
- Filtering and projecting nested maps and lists: [Paths & Queries](/guides/queries/).
