---
title: Streams & Consumer Groups
description: Append-only structured event logs, retention trimming (max_len and max_age_ms), range scans, competing consumer groups, and recovering pending entries when a worker crashes.
---

Tremula **Streams** (`stream`) are append-only logs of structured payloads that can live at any path in the tree—whether as a global job log (`jobs.orders`) or an embedded activity feed inside a session (`sessions.s42.events`).

Each entry receives a strictly monotonic ID formatted as `<timestamp_ms>-<seq>` (for example `1700000040123-0`). If multiple events arrive within the same millisecond—or if the system clock steps backward—Tremula increments `<seq>` so IDs always stay strictly ordered.

## Appending & Trimming Entries

Pass `max_len` (maximum entry count) and/or `max_age_ms` (maximum entry age in milliseconds) on `stream.add` to bound memory automatically on every append, or trim on demand with `stream.trim`:

<Tabs sync="lang">
<Tab title="Crystal">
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
</Tab>
<Tab title="Ruby">
```ruby title="streams_append.rb"
# Append structured payloads while capping the stream to the latest 10,000 entries
id1 = client.stream_add(
  "jobs.orders",
  { "order_id" => 101, "action" => "charge", "amount" => 29 },
  max_len: 10_000,
)
id2 = client.stream_add(
  "jobs.orders",
  { "order_id" => 102, "action" => "charge", "amount" => 45 },
  max_len: 10_000,
)

# Trim explicitly by count or age (e.g. drop entries older than 24 hours)
removed = client.stream_trim("jobs.orders", max_age_ms: 86_400_000)
```
</Tab>
<Tab title="TypeScript">
```ts title="streams_append.ts"
// Append structured payloads while capping the stream to the latest 10,000 entries
const id1 = await client.streamAdd(
  "jobs.orders",
  { order_id: 101, action: "charge", amount: 29 },
  { maxLen: 10_000 },
);
const id2 = await client.streamAdd(
  "jobs.orders",
  { order_id: 102, action: "charge", amount: 45 },
  { maxLen: 10_000 },
);

// Trim explicitly by count or age (e.g. drop entries older than 24 hours)
const removed = await client.streamTrim("jobs.orders", { maxAgeMs: 86_400_000 });
```
</Tab>
<Tab title="Rust">
```rust title="streams_append.rs"
use tremula::{tremula_map, StreamAddOptions};

// Append structured payloads while capping the stream to the latest 10,000 entries
let id1 = client
    .stream_add(
        "jobs.orders",
        Some(tremula_map! { "order_id" => 101, "action" => "charge", "amount" => 29 }.into()),
        StreamAddOptions::new().max_len(10_000),
    )
    .await?;
let id2 = client
    .stream_add(
        "jobs.orders",
        Some(tremula_map! { "order_id" => 102, "action" => "charge", "amount" => 45 }.into()),
        StreamAddOptions::new().max_len(10_000),
    )
    .await?;

// Trim explicitly by count or age (e.g. drop entries older than 24 hours)
let removed = client
    .stream_trim("jobs.orders", None, Some(86_400_000))
    .await?;
```
</Tab>
<Tab title="Python">
```python title="streams_append.py"
# Append structured payloads while capping the stream to the latest 10,000 entries
id1 = client.stream_add(
    "jobs.orders",
    {"order_id": 101, "action": "charge", "amount": 29},
    max_len=10_000,
)
id2 = client.stream_add(
    "jobs.orders",
    {"order_id": 102, "action": "charge", "amount": 45},
    max_len=10_000,
)

# Trim explicitly by count or age (e.g. drop entries older than 24 hours)
removed = client.stream_trim("jobs.orders", max_age_ms=86_400_000)
```
</Tab>
<Tab title="Swift">
```swift title="streams_append.swift"
// Append structured payloads while capping the stream to the latest 10,000 entries
let id1 = try await client.streamAdd(
    "jobs.orders",
    payload: ["order_id": 101, "action": "charge", "amount": 29],
    maxLen: 10_000
)
let id2 = try await client.streamAdd(
    "jobs.orders",
    payload: ["order_id": 102, "action": "charge", "amount": 45],
    maxLen: 10_000
)

// Trim explicitly by count or age (e.g. drop entries older than 24 hours)
let removed = try await client.streamTrim("jobs.orders", maxAgeMs: 86_400_000)
```
</Tab>
<Tab title="Java">
```java title="StreamsAppend.java"
// Append structured payloads while capping the stream to the latest 10,000 entries
String id1 = client.streamAdd(
        "jobs.orders",
        Map.of("order_id", 101L, "action", "charge", "amount", 29L),
        10_000L, null, null
);
String id2 = client.streamAdd(
        "jobs.orders",
        Map.of("order_id", 102L, "action", "charge", "amount", 45L),
        10_000L, null, null
);

// Trim explicitly by count or age (e.g. drop entries older than 24 hours)
long removed = client.streamTrim("jobs.orders", null, 86_400_000L);
```
</Tab>
<Tab title="C#">
```csharp title="StreamsAppend.cs"
// Append structured payloads while capping the stream to the latest 10,000 entries
var id1 = await client.StreamAddAsync(
    "jobs.orders",
    new Dictionary<string, object?> { ["order_id"] = 101L, ["action"] = "charge", ["amount"] = 29L },
    maxLen: 10_000);
var id2 = await client.StreamAddAsync(
    "jobs.orders",
    new Dictionary<string, object?> { ["order_id"] = 102L, ["action"] = "charge", ["amount"] = 45L },
    maxLen: 10_000);

// Trim explicitly by count or age (e.g. drop entries older than 24 hours)
var removed = await client.StreamTrimAsync("jobs.orders", maxAgeMs: 86_400_000);
```
</Tab>
<Tab title="PHP">
```php title="streams_append.php"
// Append structured payloads while capping the stream to the latest 10,000 entries
$id1 = $client->streamAdd(
    'jobs.orders',
    ['order_id' => 101, 'action' => 'charge', 'amount' => 29],
    maxLen: 10_000,
);
$id2 = $client->streamAdd(
    'jobs.orders',
    ['order_id' => 102, 'action' => 'charge', 'amount' => 45],
    maxLen: 10_000,
);

// Trim explicitly by count or age (e.g. drop entries older than 24 hours)
$removed = $client->streamTrim('jobs.orders', maxAgeMs: 86_400_000);
```
</Tab>
</Tabs>

## Scanning Ranges

Read entries inclusively between any two ID bounds (`"-"` is the earliest entry, `"+"` is the latest):

<Tabs sync="lang">
<Tab title="Crystal">
```crystal title="streams_range.cr"
# Read up to 50 entries from the beginning
entries = client.stream_range("jobs.orders", start: "-", stop: "+", count: 50_i64)
entries.each do |raw|
  entry = raw.as(Hash(String, Tremula::Value))
  puts "[#{entry["id"]}] #{entry["payload"]}"
end

count = client.stream_len("jobs.orders")
```
</Tab>
<Tab title="Ruby">
```ruby title="streams_range.rb"
# Read up to 50 entries from the beginning
entries = client.stream_range("jobs.orders", start: "-", stop: "+", count: 50)
entries.each do |entry|
  puts "[#{entry["id"]}] #{entry["payload"]}"
end

count = client.stream_len("jobs.orders")
```
</Tab>
<Tab title="TypeScript">
```ts title="streams_range.ts"
// Read up to 50 entries from the beginning
const entries = await client.streamRange("jobs.orders", {
  start: "-",
  end: "+",
  count: 50,
});
for (const entry of entries) {
  console.log(`[${entry["id"]}]`, entry["payload"]);
}

const count = await client.streamLen("jobs.orders");
```
</Tab>
<Tab title="Rust">
```rust title="streams_range.rs"
// Read up to 50 entries from the beginning
let entries = client.stream_range("jobs.orders", "-", "+", Some(50)).await?;
for raw in &entries {
    if let Some(entry) = raw.as_map() {
        println!("[{}] {}", entry["id"], entry["payload"]);
    }
}

let count = client.stream_len("jobs.orders").await?;
```
</Tab>
<Tab title="Python">
```python title="streams_range.py"
# Read up to 50 entries from the beginning
entries = client.stream_range("jobs.orders", start="-", stop="+", count=50)
for entry in entries:
    print(f"[{entry['id']}] {entry['payload']}")

count = client.stream_len("jobs.orders")
```
</Tab>
<Tab title="Swift">
```swift title="streams_range.swift"
// Read up to 50 entries from the beginning
let entries = try await client.streamRange("jobs.orders", start: "-", stop: "+", count: 50)
for entry in entries {
    if let id = entry["id"]?.stringValue, let payload = entry["payload"] {
        print("[\(id)] \(payload)")
    }
}

let count = try await client.streamLen("jobs.orders")
```
</Tab>
<Tab title="Java">
```java title="StreamsRange.java"
// Read up to 50 entries from the beginning
List<Object> entries = client.streamRange("jobs.orders", "-", "+", 50L);
for (Object raw : entries) {
    @SuppressWarnings("unchecked")
    Map<String, Object> entry = (Map<String, Object>) raw;
    System.out.println("[" + entry.get("id") + "] " + entry.get("payload"));
}

long count = client.streamLen("jobs.orders");
```
</Tab>
<Tab title="C#">
```csharp title="StreamsRange.cs"
// Read up to 50 entries from the beginning
var entries = await client.StreamRangeAsync("jobs.orders", start: "-", stop: "+", count: 50);
foreach (var raw in entries)
{
    var entry = (Dictionary<string, object?>)raw!;
    Console.WriteLine($"[{entry["id"]}] {entry["payload"]}");
}

var count = await client.StreamLenAsync("jobs.orders");
```
</Tab>
<Tab title="PHP">
```php title="streams_range.php"
// Read up to 50 entries from the beginning
$entries = $client->streamRange('jobs.orders', start: '-', stop: '+', count: 50);
foreach ($entries as $entry) {
    echo "[{$entry['id']}] " . json_encode($entry['payload']) . "\n";
}

$count = $client->streamLen('jobs.orders');
```
</Tab>
</Tabs>

For real-time push delivery with gapless replay from a saved ID, see [`stream.follow` in Live Subscriptions](/guides/subscriptions/#following-streams-streamfollow).

## Competing Consumer Groups

When multiple worker processes should split a stream's entries so each job is processed once rather than broadcast to everyone, create a **consumer group**:

1. **`stream.group.create`** initializes the group's cursor:
   - `start: "0-0"` processes all existing entries from the start of the stream.
   - `start: "$"` (default) processes only new entries appended after group creation.
   - `mkstream: true` (default) creates an empty stream if `path` does not exist yet.
2. **`stream.group.read`** delivers the next `count` undelivered entries to `consumer`, advances the group cursor, and records each entry in the group's **Pending Entries List (PEL)** until acknowledged.
3. **`stream.group.ack`** removes completed IDs from the PEL.

<Tabs sync="lang">
<Tab title="Crystal">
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
</Tab>
<Tab title="Ruby">
```ruby title="streams_consumer_group.rb"
# Create a consumer group starting from the beginning of the stream
client.stream_group_create("jobs.orders", "billing-workers", start: "0-0")

# Worker A pulls up to 5 undelivered jobs
batch = client.stream_group_read("jobs.orders", "billing-workers", "worker-a", count: 5)

processed_ids = []
batch.each do |entry|
  id = entry["id"]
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
</Tab>
<Tab title="TypeScript">
```ts title="streams_consumer_group.ts"
// Create a consumer group starting from the beginning of the stream
await client.streamGroupCreate("jobs.orders", "billing-workers", { start: "0-0" });

// Worker A pulls up to 5 undelivered jobs
const batch = await client.streamGroupRead("jobs.orders", "billing-workers", "worker-a", {
  count: 5,
});

const processedIds: string[] = [];
for (const entry of batch) {
  const id = entry["id"] as string;
  console.log(`Processing ${id}:`, entry["payload"]);
  processedIds.push(id);
}

// Acknowledge completed entries so they leave the Pending Entries List
if (processedIds.length > 0) {
  const acked = await client.streamGroupAck("jobs.orders", "billing-workers", processedIds);
  console.log(`Acknowledged ${acked} entries`);
}
```
</Tab>
<Tab title="Rust">
```rust title="streams_consumer_group.rs"
// Create a consumer group starting from the beginning of the stream
client
    .stream_group_create("jobs.orders", "billing-workers", "0-0", true)
    .await?;

// Worker A pulls up to 5 undelivered jobs
let batch = client
    .stream_group_read("jobs.orders", "billing-workers", "worker-a", 5)
    .await?;

let mut processed_ids: Vec<String> = Vec::new();
for raw in &batch {
    if let Some(entry) = raw.as_map() {
        let id = entry["id"].as_str().unwrap();
        println!("Processing {id}: {}", entry["payload"]);
        processed_ids.push(id.to_owned());
    }
}

// Acknowledge completed entries so they leave the Pending Entries List
if !processed_ids.is_empty() {
    let id_refs: Vec<&str> = processed_ids.iter().map(String::as_str).collect();
    let acked = client
        .stream_group_ack("jobs.orders", "billing-workers", &id_refs)
        .await?;
    println!("Acknowledged {acked} entries");
}
```
</Tab>
<Tab title="Python">
```python title="streams_consumer_group.py"
# Create a consumer group starting from the beginning of the stream
client.stream_group_create("jobs.orders", "billing-workers", start="0-0")

# Worker A pulls up to 5 undelivered jobs
batch = client.stream_group_read("jobs.orders", "billing-workers", "worker-a", count=5)

processed_ids: list[str] = []
for entry in batch:
    entry_id = entry["id"]
    print(f"Processing {entry_id}: {entry['payload']}")
    processed_ids.append(entry_id)

# Acknowledge completed entries so they leave the Pending Entries List
if processed_ids:
    acked = client.stream_group_ack("jobs.orders", "billing-workers", processed_ids)
    print(f"Acknowledged {acked} entries")
```
</Tab>
<Tab title="Swift">
```swift title="streams_consumer_group.swift"
// Create a consumer group starting from the beginning of the stream
try await client.streamGroupCreate("jobs.orders", group: "billing-workers", start: "0-0")

// Worker A pulls up to 5 undelivered jobs
let batch = try await client.streamGroupRead(
    "jobs.orders",
    group: "billing-workers",
    consumer: "worker-a",
    count: 5
)

var processedIds: [String] = []
for entry in batch {
    if let id = entry["id"]?.stringValue, let payload = entry["payload"] {
        print("Processing \(id): \(payload)")
        processedIds.append(id)
    }
}

// Acknowledge completed entries so they leave the Pending Entries List
if !processedIds.isEmpty {
    let acked = try await client.streamGroupAck(
        "jobs.orders",
        group: "billing-workers",
        ids: processedIds
    )
    print("Acknowledged \(acked) entries")
}
```
</Tab>
<Tab title="Java">
```java title="StreamsConsumerGroup.java"
// Create a consumer group starting from the beginning of the stream
client.streamGroupCreate("jobs.orders", "billing-workers", "0-0", true);

// Worker A pulls up to 5 undelivered jobs
List<Object> batch = client.streamGroupRead("jobs.orders", "billing-workers", "worker-a", 5L);

List<String> processedIds = new ArrayList<>();
for (Object raw : batch) {
    @SuppressWarnings("unchecked")
    Map<String, Object> entry = (Map<String, Object>) raw;
    String id = (String) entry.get("id");
    System.out.println("Processing " + id + ": " + entry.get("payload"));
    processedIds.add(id);
}

// Acknowledge completed entries so they leave the Pending Entries List
if (!processedIds.isEmpty()) {
    long acked = client.streamGroupAck("jobs.orders", "billing-workers", processedIds);
    System.out.println("Acknowledged " + acked + " entries");
}
```
</Tab>
<Tab title="C#">
```csharp title="StreamsConsumerGroup.cs"
// Create a consumer group starting from the beginning of the stream
await client.StreamGroupCreateAsync("jobs.orders", "billing-workers", start: "0-0");

// Worker A pulls up to 5 undelivered jobs
var batch = await client.StreamGroupReadAsync("jobs.orders", "billing-workers", "worker-a", count: 5);

var processedIds = new List<string>();
foreach (var raw in batch)
{
    var entry = (Dictionary<string, object?>)raw!;
    var id = (string)entry["id"]!;
    Console.WriteLine($"Processing {id}: {entry["payload"]}");
    processedIds.Add(id);
}

// Acknowledge completed entries so they leave the Pending Entries List
if (processedIds.Count > 0)
{
    var acked = await client.StreamGroupAckAsync("jobs.orders", "billing-workers", processedIds);
    Console.WriteLine($"Acknowledged {acked} entries");
}
```
</Tab>
<Tab title="PHP">
```php title="streams_consumer_group.php"
// Create a consumer group starting from the beginning of the stream
$client->streamGroupCreate('jobs.orders', 'billing-workers', start: '0-0');

// Worker A pulls up to 5 undelivered jobs
$batch = $client->streamGroupRead('jobs.orders', 'billing-workers', 'worker-a', count: 5);

$processedIds = [];
foreach ($batch as $entry) {
    $id = (string) $entry['id'];
    echo "Processing {$id}: " . json_encode($entry['payload']) . "\n";
    $processedIds[] = $id;
}

// Acknowledge completed entries so they leave the Pending Entries List
if ($processedIds !== []) {
    $acked = $client->streamGroupAck('jobs.orders', 'billing-workers', $processedIds);
    echo "Acknowledged {$acked} entries\n";
}
```
</Tab>
</Tabs>

## What Happens When a Worker Dies?

If `worker-a` crashes after calling `stream.group.read` but **before** calling `stream.group.ack`, those entries remain in the consumer group's Pending Entries List (PEL)—they are not silently lost, and they are not automatically re-delivered to another consumer.

Each PEL entry records `id`, `consumer`, `delivered_at` (UTC timestamp), and `deliveries` (integer). Because Tremula does not yet expose an automatic claim/re-delivery command, a supervisor or recovery loop should periodically inspect `stream.group.pending`, look for entries whose `delivered_at` is older than your visibility timeout, fetch the original payload by ID with `stream.range`, reprocess (or re-enqueue) it, and acknowledge the old ID once handled:

<Tabs sync="lang">
<Tab title="Crystal">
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
</Tab>
<Tab title="Ruby">
```ruby title="streams_recover_pending.rb"
cutoff = Time.now.utc - 60

pending = client.stream_group_pending("jobs.orders", "billing-workers")

stale_ids = []
pending.each do |item|
  next unless item["delivered_at"] < cutoff

  entry_id = item["id"]
  # Fetch the original entry by exact ID bounds
  matches = client.stream_range("jobs.orders", start: entry_id, stop: entry_id, count: 1)
  if (original = matches.first)
    puts "Recovering stuck entry from #{item["consumer"]}: #{original}"
    # Reprocess idempotently (or re-enqueue onto the stream / dead-letter stream)
  end
  stale_ids << entry_id
end

client.stream_group_ack("jobs.orders", "billing-workers", stale_ids) unless stale_ids.empty?
```
</Tab>
<Tab title="TypeScript">
```ts title="streams_recover_pending.ts"
const cutoff = new Date(Date.now() - 60_000);

const pending = await client.streamGroupPending("jobs.orders", "billing-workers");

const staleIds: string[] = [];
for (const item of pending) {
  const deliveredAt = item["delivered_at"] as Date;
  if (deliveredAt >= cutoff) continue;

  const entryId = item["id"] as string;
  // Fetch the original entry by exact ID bounds
  const matches = await client.streamRange("jobs.orders", {
    start: entryId,
    end: entryId,
    count: 1,
  });
  if (matches[0]) {
    console.log(`Recovering stuck entry from ${item["consumer"]}:`, matches[0]);
    // Reprocess idempotently (or re-enqueue onto the stream / dead-letter stream)
  }
  staleIds.push(entryId);
}

if (staleIds.length > 0) {
  await client.streamGroupAck("jobs.orders", "billing-workers", staleIds);
}
```
</Tab>
<Tab title="Rust">
```rust title="streams_recover_pending.rs"
use std::time::{SystemTime, UNIX_EPOCH};
use tremula::Value;

let cutoff_secs = SystemTime::now()
    .duration_since(UNIX_EPOCH)
    .unwrap()
    .as_secs() as i64
    - 60;
let cutoff = Value::time_from_unix_secs(cutoff_secs);
let cutoff_rfc3339 = cutoff.as_time().unwrap();

let pending = client
    .stream_group_pending("jobs.orders", "billing-workers", None)
    .await?;

let mut stale_ids: Vec<String> = Vec::new();
for raw in &pending {
    let Some(item) = raw.as_map() else { continue };
    let Some(delivered_at) = item["delivered_at"].as_time() else { continue };
    if delivered_at >= cutoff_rfc3339 {
        continue;
    }

    let entry_id = item["id"].as_str().unwrap();
    // Fetch the original entry by exact ID bounds
    let matches = client
        .stream_range("jobs.orders", entry_id, entry_id, Some(1))
        .await?;
    if let Some(original) = matches.first() {
        println!(
            "Recovering stuck entry from {}: {original}",
            item["consumer"]
        );
        // Reprocess idempotently (or re-enqueue onto the stream / dead-letter stream)
    }
    stale_ids.push(entry_id.to_owned());
}

if !stale_ids.is_empty() {
    let id_refs: Vec<&str> = stale_ids.iter().map(String::as_str).collect();
    client
        .stream_group_ack("jobs.orders", "billing-workers", &id_refs)
        .await?;
}
```
</Tab>
<Tab title="Python">
```python title="streams_recover_pending.py"
from datetime import datetime, timedelta, timezone

cutoff = datetime.now(timezone.utc) - timedelta(seconds=60)

pending = client.stream_group_pending("jobs.orders", "billing-workers")

stale_ids: list[str] = []
for item in pending:
    if item["delivered_at"] >= cutoff:
        continue

    entry_id = item["id"]
    # Fetch the original entry by exact ID bounds
    matches = client.stream_range("jobs.orders", start=entry_id, stop=entry_id, count=1)
    if matches:
        print(f"Recovering stuck entry from {item['consumer']}: {matches[0]}")
        # Reprocess idempotently (or re-enqueue onto the stream / dead-letter stream)
    stale_ids.append(entry_id)

if stale_ids:
    client.stream_group_ack("jobs.orders", "billing-workers", stale_ids)
```
</Tab>
<Tab title="Swift">
```swift title="streams_recover_pending.swift"
import Foundation

let cutoff = Date().addingTimeInterval(-60)

let pending = try await client.streamGroupPending("jobs.orders", group: "billing-workers")

var staleIds: [String] = []
for item in pending {
    guard let deliveredAt = item["delivered_at"]?.timeValue, deliveredAt < cutoff,
          let entryId = item["id"]?.stringValue else {
        continue
    }

    // Fetch the original entry by exact ID bounds
    let matches = try await client.streamRange(
        "jobs.orders",
        start: entryId,
        stop: entryId,
        count: 1
    )
    if let original = matches.first {
        print("Recovering stuck entry from \(item["consumer"] ?? ""): \(original)")
        // Reprocess idempotently (or re-enqueue onto the stream / dead-letter stream)
    }
    staleIds.append(entryId)
}

if !staleIds.isEmpty {
    try await client.streamGroupAck("jobs.orders", group: "billing-workers", ids: staleIds)
}
```
</Tab>
<Tab title="Java">
```java title="StreamsRecoverPending.java"
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

Instant cutoff = Instant.now().minusSeconds(60);

List<Object> pending = client.streamGroupPending("jobs.orders", "billing-workers");

List<String> staleIds = new ArrayList<>();
for (Object raw : pending) {
    @SuppressWarnings("unchecked")
    Map<String, Object> item = (Map<String, Object>) raw;
    Instant deliveredAt = (Instant) item.get("delivered_at");
    if (!deliveredAt.isBefore(cutoff)) {
        continue;
    }

    String entryId = (String) item.get("id");
    // Fetch the original entry by exact ID bounds
    List<Object> matches = client.streamRange("jobs.orders", entryId, entryId, 1L);
    if (!matches.isEmpty()) {
        System.out.println("Recovering stuck entry from " + item.get("consumer") + ": " + matches.get(0));
        // Reprocess idempotently (or re-enqueue onto the stream / dead-letter stream)
    }
    staleIds.add(entryId);
}

if (!staleIds.isEmpty()) {
    client.streamGroupAck("jobs.orders", "billing-workers", staleIds);
}
```
</Tab>
<Tab title="C#">
```csharp title="StreamsRecoverPending.cs"
var cutoff = DateTimeOffset.UtcNow.AddSeconds(-60);

var pending = await client.StreamGroupPendingAsync("jobs.orders", "billing-workers");

var staleIds = new List<string>();
foreach (var raw in pending)
{
    var item = (Dictionary<string, object?>)raw!;
    var deliveredAt = (DateTimeOffset)item["delivered_at"]!;
    if (deliveredAt >= cutoff)
        continue;

    var entryId = (string)item["id"]!;
    // Fetch the original entry by exact ID bounds
    var matches = await client.StreamRangeAsync("jobs.orders", start: entryId, stop: entryId, count: 1);
    if (matches.Count > 0)
    {
        Console.WriteLine($"Recovering stuck entry from {item["consumer"]}: {matches[0]}");
        // Reprocess idempotently (or re-enqueue onto the stream / dead-letter stream)
    }
    staleIds.Add(entryId);
}

if (staleIds.Count > 0)
{
    await client.StreamGroupAckAsync("jobs.orders", "billing-workers", staleIds);
}
```
</Tab>
<Tab title="PHP">
```php title="streams_recover_pending.php"
$cutoff = (new \DateTimeImmutable('now', new \DateTimeZone('UTC')))->modify('-60 seconds');

$pending = $client->streamGroupPending('jobs.orders', 'billing-workers');

$staleIds = [];
foreach ($pending as $item) {
    /** @var \DateTimeImmutable $deliveredAt */
    $deliveredAt = $item['delivered_at'];
    if ($deliveredAt >= $cutoff) {
        continue;
    }

    $entryId = (string) $item['id'];
    // Fetch the original entry by exact ID bounds
    $matches = $client->streamRange('jobs.orders', start: $entryId, stop: $entryId, count: 1);
    if ($matches !== []) {
        echo "Recovering stuck entry from {$item['consumer']}: " . json_encode($matches[0]) . "\n";
        // Reprocess idempotently (or re-enqueue onto the stream / dead-letter stream)
    }
    $staleIds[] = $entryId;
}

if ($staleIds !== []) {
    $client->streamGroupAck('jobs.orders', 'billing-workers', $staleIds);
}
```
</Tab>
</Tabs>

<Tip title="Retention vs. pending entries">
If `max_len` or `max_age_ms` trims an entry from the stream before a crashed worker's pending entry is recovered, `stream.range` for that ID will return an empty array—so keep your retention window comfortably larger than your pending-recovery interval, and always acknowledge stale IDs after recovery (or after logging them as expired) so the PEL stays bounded.
</Tip>

## Next Steps

- Receive new stream entries in real time over push connections with [`stream.follow` in Live Subscriptions](/guides/subscriptions/#following-streams-streamfollow).
- Coordinate exclusive ownership of a background recovery loop using [Distributed Leases](/guides/leases/).
