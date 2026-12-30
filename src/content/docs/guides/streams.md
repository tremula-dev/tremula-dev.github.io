---
title: Streams & Consumer Groups
description: Append-only structured event logs, retention trimming (max_len and max_age_ms), range scans, competing consumer groups, and recovering pending entries when a worker crashes.
---

Tremula **Streams** (`stream`) are append-only logs of structured payloads that can live at any path in the tree—whether as a global job log (`jobs.orders`) or an embedded activity feed inside a session (`sessions.s42.events`).

Each entry receives a strictly monotonic ID formatted as `<timestamp_ms>-<seq>` (for example `1700000040123-0`). If multiple events arrive within the same millisecond—or if the system clock steps backward—Tremula increments `<seq>` so IDs always stay strictly ordered.

## Appending & Trimming Entries

Pass `max_len` (maximum entry count) and/or `max_age_ms` (maximum entry age in milliseconds) on `stream_add` to bound memory automatically on every append, or trim on demand with `stream.trim`:

```crystal title="streams_append.cr"
# Append structured payloads while capping the stream to the latest 10,000 entries
id1 = client.stream_add(
  "jobs.orders",
  {"order_id" => 101_i64, "action" => "charge", "amount" => 29_i64},
  max_len: 10_000_i64,
)
id2 = client.stream_add(
  "jobs.orders",
  {"order_id" => 102_i64, "action" => "charge", "amount" => 45_i64},
  max_len: 10_000_i64,
)

# Trim explicitly by count or age (e.g. drop entries older than 24 hours)
removed = client.call(
  "stream.trim",
  "jobs.orders",
  opts: Hash(String, Tremula::Value){"max_age_ms" => 86_400_000_i64},
)
```

## Scanning Ranges

Read entries inclusively between any two ID bounds (`"-"` is the earliest entry, `"+"` is the latest):

```crystal title="streams_range.cr"
# Read up to 50 entries from the beginning
entries = client.stream_range("jobs.orders", start: "-", stop: "+", count: 50_i64)
entries.each do |raw|
  entry = raw.as(Hash(String, Tremula::Value))
  puts "[#{entry["id"]}] #{entry["payload"]}"
end

count = client.stream_len("jobs.orders")
```

For real-time push delivery with gapless replay from a saved ID, see [`stream.follow` in Live Subscriptions](../subscriptions/#following-streams-streamfollow).

## Competing Consumer Groups

When multiple worker processes should split a stream's entries so each job is processed once rather than broadcast to everyone, create a **consumer group**:

1. **`stream_group_create(path, group, start:, mkstream:)`** initializes the group's cursor:
   - `start: "0-0"` processes all existing entries from the start of the stream.
   - `start: "$"` (default) processes only new entries appended after group creation.
   - `mkstream: true` (default) creates an empty stream if `path` does not exist yet.
2. **`stream_group_read(path, group, consumer, count:)`** delivers the next `count` undelivered entries to `consumer`, advances the group cursor, and records each entry in the group's **Pending Entries List (PEL)** until acknowledged.
3. **`stream_group_ack(path, group, ids)`** removes completed IDs from the PEL.

```crystal title="streams_consumer_group.cr"
# Create a consumer group starting from the beginning of the stream
client.stream_group_create("jobs.orders", "billing-workers", start: "0-0")

# Worker A pulls up to 5 undelivered jobs
batch = client.stream_group_read("jobs.orders", "billing-workers", "worker-a", count: 5_i64)

processed_ids = Array(String).new
batch.each do |raw|
  entry = raw.as(Hash(String, Tremula::Value))
  id = entry["id"].as(String)
  payload = entry["payload"]
  puts "Processing #{id}: #{payload}"
  processed_ids << id
end

# Acknowledge completed entries so they leave the Pending Entries List
unless processed_ids.empty?
  acked = client.stream_group_ack("jobs.orders", "billing-workers", processed_ids)
  puts "Acknowledged #{acked} entries"
end
```

## What Happens When a Worker Dies?

If `worker-a` crashes after calling `stream_group_read` but **before** calling `stream_group_ack`, those entries remain in the consumer group's Pending Entries List (PEL)—they are not silently lost, and they are not automatically re-delivered to another consumer.

Each PEL entry records `id`, `consumer`, `delivered_at` (`Time`), and `deliveries` (`Int64`). Because Tremula does not yet expose an automatic claim/re-delivery command, a supervisor or recovery loop should periodically inspect `stream.group.pending`, look for entries whose `delivered_at` is older than your visibility timeout, fetch the original payload by ID with `stream_range`, reprocess (or re-enqueue) it, and acknowledge the old ID once handled:

```crystal title="streams_recover_pending.cr"
cutoff = Time.utc - 60.seconds

pending = client.call(
  "stream.group.pending",
  "jobs.orders",
  opts: Hash(String, Tremula::Value){"group" => "billing-workers"},
).as(Array(Tremula::Value))

stale_ids = Array(String).new
pending.each do |raw|
  item = raw.as(Hash(String, Tremula::Value))
  delivered_at = item["delivered_at"].as(Time)
  next unless delivered_at < cutoff

  entry_id = item["id"].as(String)
  # Fetch the original entry by exact ID bounds
  matches = client.stream_range("jobs.orders", start: entry_id, stop: entry_id, count: 1_i64)
  if original = matches.first?
    puts "Recovering stuck entry from #{item["consumer"]}: #{original}"
    # Reprocess idempotently (or re-enqueue onto the stream / dead-letter stream)
  end
  stale_ids << entry_id
end

client.stream_group_ack("jobs.orders", "billing-workers", stale_ids) unless stale_ids.empty?
```

:::tip[Retention vs. pending entries]
If `max_len` or `max_age_ms` trims an entry from the stream before a crashed worker's pending entry is recovered, `stream_range` for that ID will return an empty array—so keep your retention window comfortably larger than your pending-recovery interval, and always acknowledge stale IDs after recovery (or after logging them as expired) so the PEL stays bounded.
:::

## Next Steps

- Receive new stream entries in real time over push connections with [`stream.follow` in Live Subscriptions](../subscriptions/#following-streams-streamfollow).
- Coordinate exclusive ownership of a background recovery loop using [Distributed Leases](../leases/).
