---
title: Lists, Sets, Sorted Sets & Analytics
description: Practical Crystal examples for Lists, Sets, Sorted Sets, Bloom Filters, HyperLogLogs, Time Series, and Bitmaps.
---

Every specialized structure in Tremula is a first-class tree node. You can nest a leaderboard under `games.chess.leaderboard`, a Bloom filter under `tenants.acme.seen_emails`, or a latency time series under `metrics.api.latency`, and each inherits its parent's slot, versioning, ACLs, and cascading TTL.

For append-only event logs and consumer groups, see the dedicated [Streams & Consumer Groups](../streams/) guide.

## Lists (`list`)

Lists act as both ordered JSON-style arrays (`orders.o1.items[0].sku`) and double-ended queues (`left: true | false`).

```crystal title="lists.cr"
# Push onto the right (tail) or left (head)
client.list_push("queues.emails", ["welcome@a.com", "reset@b.com"], left: false)
client.list_push("queues.emails", ["urgent@c.com"], left: true)

# Inspect length and inclusive range (-1 is the last element)
len = client.list_len("queues.emails")                 # => 3
all = client.list_range("queues.emails", 0_i64, -1_i64)
# => ["urgent@c.com", "welcome@a.com", "reset@b.com"]

# Pop from the head (FIFO queue) or tail (LIFO stack)
next_job = client.list_pop("queues.emails", left: true) # => "urgent@c.com"

# Lists of maps can also be updated in place by index
client.set("orders.o1.items", [{"sku" => "book", "qty" => 1_i64}])
client.incr("orders.o1.items[0].qty")                   # => 2
```

## Sets (`set`)

Unordered unique collections of any Tremula value (strings, numbers, maps, arrays).

```crystal title="sets.cr"
client.set_add("sessions.s1.roles", ["editor", "reviewer", "editor"]) # => 2 (newly added)
client.set_is_member?("sessions.s1.roles", "editor")                  # => true
client.set_card("sessions.s1.roles")                                  # => 2
client.set_members("sessions.s1.roles")                               # => Set{"editor", "reviewer"}
client.set_rem("sessions.s1.roles", ["reviewer"])                     # => 1 (removed)
```

## Sorted Sets (`zset`)

Ranked collections mapping unique members to `Float64` scores with `O(log N)` inserts, score updates, removals, rank lookups, and ranges in either direction.

- `NaN` scores are rejected with `BADREQUEST`.
- Equal scores break ties deterministically so ordering is identical across replicas and snapshots.

```crystal title="zsets.cr"
# Add a single member or a batch of {member, score} pairs
client.zset_add("leaderboards.daily", "alice", 120.0)
client.zset_add("leaderboards.daily", [{"bob", 95.5}, {"cara", 150.0}])

# Atomically adjust a member's score
new_score = client.call(
  "zset.incr",
  "leaderboards.daily",
  "bob",
  Hash(String, Tremula::Value){"delta" => 40.0},
) # => 135.5

# Top 3 players (descending)
top3 = client.zset_range("leaderboards.daily", 0_i64, 2_i64, reverse: true)
# => [{"member" => "cara", "score" => 150.0}, {"member" => "bob", "score" => 135.5}, {"member" => "alice", "score" => 120.0}]

# O(log N) rank & score lookups
rank  = client.zset_rank("leaderboards.daily", "bob", reverse: true) # => 1
score = client.zset_score("leaderboards.daily", "bob")               # => 135.5

# Score-bounded range (great for delayed jobs due at or before now)
due = client.call(
  "zset.range_by_score",
  "leaderboards.daily",
  opts: Hash(String, Tremula::Value){
    "min" => 100.0, "max" => 140.0, "limit" => 10_i64, "reverse" => true,
  },
)

# Atomic priority-queue pop (lowest or highest score)
lowest  = client.call("zset.pop_min", "leaderboards.daily", opts: Hash(String, Tremula::Value){"count" => 1_i64})
highest = client.call("zset.pop_max", "leaderboards.daily", opts: Hash(String, Tremula::Value){"count" => 1_i64})
```

## Bloom Filters (`bloom`)

Auto-scaling probabilistic membership filters for high-volume deduplication (seen URLs, processed webhook IDs, spam checks). When a layer reaches capacity, Tremula appends a new layer with `2×` capacity and `0.5×` error rate automatically—no manual resizing required.

### False Positives vs. False Negatives

Understanding a Bloom filter's asymmetric guarantee is essential:

- **No false negatives:** If `bloom_exists?` returns `false`, the item was **definitely never added**.
- **Possible false positives:** If `bloom_exists?` returns `true`, the item was *probably* added—with a small configurable false-positive probability (`error_rate`, default `0.01`, i.e. 1%). Lower `error_rate` values use slightly more memory.
- Items cannot be individually removed or enumerated from a Bloom filter; to start fresh, delete or expire the filter node.

```crystal title="bloom.cr"
# Created automatically on first bloom_add (defaults: capacity=1024, error_rate=0.01)
added = client.bloom_add(
  "tenants.acme.seen_emails",
  ["a@x.com", "b@x.com"],
  capacity: 50_000_i64,
  error_rate: 0.001,
)

# Add a single item
client.bloom_add("tenants.acme.seen_emails", "c@x.com")

client.bloom_exists?("tenants.acme.seen_emails", "a@x.com") # => true (probably present)
client.bloom_exists?("tenants.acme.seen_emails", "z@x.com") # => false (definitely absent)

info = client.call("bloom.info", "tenants.acme.seen_emails")
# => {"layers" => 1, "count" => 3, "capacity" => 50000, "bytes" => ...}
```

## HyperLogLogs (`hll`)

Probabilistic distinct-element counters (`~0.81%` standard error) that stay compact for small cardinalities and cap at **16 KiB** even when counting millions of unique values.

```crystal title="hll.cr"
# Track unique visitors per hour under a single ownership root
client.hll_add("analytics.day1.h09", ["u1", "u2", "u3", "u1"])
client.hll_add("analytics.day1.h10", ["u3", "u4", "u5"])

hourly = client.hll_count("analytics.day1.h09") # => 3

# Merge multiple same-slot HLLs into a daily rollup
daily = client.call(
  "hll.merge",
  "analytics.day1.total",
  opts: Hash(String, Tremula::Value){
    "sources" => ["analytics.day1.h09".as(Tremula::Value), "analytics.day1.h10".as(Tremula::Value)],
  },
) # => 5
```

:::note[Same-slot requirement for `hll.merge`]
All `sources` and the destination path must map to the same slot (otherwise `hll.merge` returns `CROSSSLOT`). Keep rollup sources under the same ownership root—for example `analytics.day1.*` with `analytics` at depth 2.
:::

## Time Series (`ts`)

Sorted `(timestamp_ms, Float64)` buffers with automatic retention trimming (`max_len`, `max_age_ms`) and streaming window aggregations (`avg`, `sum`, `min`, `max`, `count`, `first`, `last`).

Buckets align to exact multiples of `bucket_ms` using integer floor division: `(timestamp_ms // bucket_ms) * bucket_ms`. For example, with `bucket_ms: 60_000_i64` (1 minute), timestamps in `1_700_000_040_000..1_700_000_099_999` fall into bucket `1_700_000_040_000`, and `1_700_000_100_000` starts the next minute bucket:

```crystal title="time_series.cr"
# Append numeric samples (timestamp_ms defaults to current UTC ms if omitted)
client.ts_add("metrics.api.latency", 12.4, timestamp_ms: 1_700_000_040_000_i64, max_len: 100_000_i64)
client.ts_add("metrics.api.latency", 18.6, timestamp_ms: 1_700_000_055_000_i64)
client.ts_add("metrics.api.latency", 9.2,  timestamp_ms: 1_700_000_100_000_i64)

# Read latest sample or a time-bounded range
latest = client.call("ts.latest", "metrics.api.latency")
# => [1700000100000, 9.2]

raw = client.call(
  "ts.range",
  "metrics.api.latency",
  opts: Hash(String, Tremula::Value){"from_ms" => 1_700_000_040_000_i64},
)

# Downsample into 1-minute (60,000 ms) average buckets
# Bucket 1700000040000 averages (12.4 + 18.6) / 2 = 15.5
# Bucket 1700000100000 averages 9.2
buckets = client.ts_aggregate("metrics.api.latency", agg: "avg", bucket_ms: 60_000_i64)
# => [[1700000040000, 15.5], [1700000100000, 9.2]]
```

## Bitmaps (on `bytes`)

Bit-level operations (`bit.set`, `bit.get`, `bit.count`, `bit.op`) run directly on standard `bytes` nodes (MSB-first within each byte, growing automatically up to 64 MiB / 536,870,912 bits).

```crystal title="bitmaps.cr"
# Track active user IDs as bit offsets
prev = client.bit_set("active.2026_12_28", offset: 42_i64, value: 1_i64) # => 0 (previous bit)
client.bit_set("active.2026_12_28", offset: 99_i64, value: 1_i64)
client.bit_set("active.2026_12_29", offset: 42_i64, value: 1_i64)

client.bit_get("active.2026_12_28", offset: 42_i64) # => 1
client.bit_count("active.2026_12_28")               # => 2

# Same-slot bitwise AND/OR/XOR/NOT across bitmaps
bytes_len = client.call(
  "bit.op",
  "active.both_days",
  opts: Hash(String, Tremula::Value){
    "op"      => "and",
    "sources" => ["active.2026_12_28".as(Tremula::Value), "active.2026_12_29".as(Tremula::Value)],
  },
)
retained = client.bit_count("active.both_days") # => 1
```

## Related Guides

- [Choosing a Data Type](../choosing-a-data-type/)
- [Streams & Consumer Groups](../streams/)
- [Command Reference](../../reference/commands/)
