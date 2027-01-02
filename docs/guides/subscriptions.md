---
title: Live Subscriptions
description: Multiplexed real-time push subscriptions comparing stream.follow, watch, and live_query, with event shapes, backpressure, and disconnect recovery.
---

Tremula pushes real-time events over the **same TCP, TLS, or Unix connection** you use for ordinary commands. While one task or thread listens to a subscription, other concurrent operations can keep running `get`, `set`, `incr`, and `pipeline` calls over the same client connection without blocking.

## Comparing `stream.follow`, `watch`, and `live_query`

| Subscription | What It Tracks | History / Replay | Event Payload Shape | If Disconnected or Lagged |
|---|---|---|---|---|
| **`stream.follow`** | New entries appended to one `stream` path | **Yes** — replays entries strictly after `after` (`"0-0"` for all retained entries, a saved Stream ID, or `"$"` for live-only) | `{"kind" => "stream", "event" => "entry", "path", "id", "payload"}` | Re-subscribe with `after: last_seen_id` for gapless resume (as long as retention hasn't trimmed past it). |
| **`watch`** | Mutations and expirations at, below, or above a path (default `.`) | **No** — `watch` does **not** store history; only changes occurring after subscribing are pushed | `{"kind" => "watch", "event" => "change", "op", "path", "value"?}` | Re-subscribe and fetch fresh state with `get` to resynchronize. |
| **`live_query`** | Re-evaluated result of any query expression | **Initial snapshot** — immediately sends an `"initial"` event, then pushes `"update"` only when the result changes | `{"kind" => "live_query", "event" => "initial" \| "update", "path", "value"}` | Re-subscribe; the server immediately pushes a fresh `"initial"` snapshot. |

<Note title="Subscriptions in a cluster">
Open subscriptions with a standalone `Client` connected to **any** cluster node. If the target path belongs to another node—or spans multiple slots (like `watch(".")` or a multi-slot `live_query`)—the connected node transparently relays or fans out across all owning primaries and merges events onto your connection.
</Note>

## Following Streams (`stream.follow`)

`stream.follow` replays historical entries strictly after `after` and then streams new entries live without gaps or duplicates:

<Tabs sync="lang">
<Tab title="Crystal">
```crystal title="follow_stream.cr"
sub = client.stream_follow("jobs.events", after: "$")

# Write on the exact same multiplexed connection
client.stream_add("jobs.events", {"task" => "send_invoice", "order_id" => 101_i64})

# Receive deterministically with a timeout (no arbitrary sleeps)
if raw = sub.receive?(2.seconds)
  event = raw.as(Hash(String, Tremula::Value))
  if event["event"]? == "entry"
    puts "[#{event["id"]}] #{event["payload"]}"
  end
end

client.unsubscribe(sub)
```
</Tab>
<Tab title="Ruby">
```ruby title="follow_stream.rb"
sub = client.stream_follow("jobs.events", after: "$")

# Write on the exact same multiplexed connection
client.stream_add("jobs.events", { "task" => "send_invoice", "order_id" => 101 })

# Receive deterministically with a timeout (no arbitrary sleeps)
if (event = sub.receive(timeout: 2.0))
  if event["event"] == "entry"
    puts "[#{event["id"]}] #{event["payload"]}"
  end
end

client.unsubscribe(sub)
```
</Tab>
<Tab title="TypeScript">
```ts title="follow_stream.ts"
const sub = await client.streamFollow("jobs.events", "$");

// Write on the exact same multiplexed connection
await client.streamAdd("jobs.events", { task: "send_invoice", order_id: 101 });

// Receive deterministically with a timeout (no arbitrary sleeps)
const event = await sub.next(2_000);
if (event && event.event === "entry") {
  console.log(`[${event.id}]`, event.payload);
}

await sub.unsubscribe();
```
</Tab>
<Tab title="Rust">
```rust title="follow_stream.rs"
use std::time::Duration;
use tremula::{tremula_map, StreamAddOptions};

let mut sub = client.stream_follow("jobs.events", "$").await?;

// Write on the exact same multiplexed connection
client
    .stream_add(
        "jobs.events",
        Some(tremula_map! { "task" => "send_invoice", "order_id" => 101 }.into()),
        StreamAddOptions::new(),
    )
    .await?;

// Receive deterministically with a timeout (no arbitrary sleeps)
if let Some(raw) = sub.recv_timeout(Duration::from_secs(2)).await {
    if let Some(event) = raw.as_map() {
        if event.get("event").and_then(|v| v.as_str()) == Some("entry") {
            println!("[{}] {}", event["id"], event["payload"]);
        }
    }
}

client.unsubscribe(&mut sub).await?;
```
</Tab>
<Tab title="Python">
```python title="follow_stream.py"
sub = client.stream_follow("jobs.events", after="$")

# Write on the exact same multiplexed connection
client.stream_add("jobs.events", {"task": "send_invoice", "order_id": 101})

# Receive deterministically with a timeout (no arbitrary sleeps)
event = sub.receive(timeout=2.0)
if event and event.get("event") == "entry":
    print(f"[{event['id']}] {event['payload']}")

client.unsubscribe(sub)
```
</Tab>
<Tab title="Swift">
```swift title="follow_stream.swift"
let sub = try await client.streamFollow("jobs.events", after: "$")

// Write on the exact same multiplexed connection
try await client.streamAdd("jobs.events", payload: ["task": "send_invoice", "order_id": 101])

// Receive deterministically with a timeout (no arbitrary sleeps)
if let event = await sub.next(timeout: .seconds(2)),
   event["event"]?.stringValue == "entry",
   let id = event["id"]?.stringValue,
   let payload = event["payload"] {
    print("[\(id)] \(payload)")
}

try await client.unsubscribe(sub)
```
</Tab>
<Tab title="Java">
```java title="FollowStream.java"
import dev.tremula.TremulaSubscription;
import java.time.Duration;
import java.util.Map;

try (TremulaSubscription sub = client.streamFollow("jobs.events", "$")) {
    // Write on the exact same multiplexed connection
    client.streamAdd("jobs.events", Map.of("task", "send_invoice", "order_id", 101L));

    // Receive deterministically with a timeout (no arbitrary sleeps)
    Object raw = sub.receive(Duration.ofSeconds(2));
    if (raw instanceof Map<?, ?> event && "entry".equals(event.get("event"))) {
        System.out.println("[" + event.get("id") + "] " + event.get("payload"));
    }
}
```
</Tab>
<Tab title="C#">
```csharp title="FollowStream.cs"
var sub = await client.StreamFollowAsync("jobs.events", after: "$");

// Write on the exact same multiplexed connection
await client.StreamAddAsync("jobs.events", new Dictionary<string, object?>
{
    ["task"] = "send_invoice",
    ["order_id"] = 101L,
});

// Receive deterministically with a timeout (no arbitrary sleeps)
if (await sub.ReceiveAsync(TimeSpan.FromSeconds(2)) is Dictionary<string, object?> ev
    && ev.GetValueOrDefault("event") as string == "entry")
{
    Console.WriteLine($"[{ev["id"]}] {ev["payload"]}");
}

await client.UnsubscribeAsync(sub);
```
</Tab>
<Tab title="PHP">
```php title="follow_stream.php"
$sub = $client->streamFollow('jobs.events', after: '$');

// Write on the exact same multiplexed connection
$client->streamAdd('jobs.events', ['task' => 'send_invoice', 'order_id' => 101]);

// Receive deterministically with a timeout (no arbitrary sleeps)
$event = $sub->receive(timeoutSeconds: 2.0);
if (is_array($event) && ($event['event'] ?? null) === 'entry') {
    echo "[{$event['id']}] " . json_encode($event['payload']) . "\n";
}

$client->unsubscribe($sub);
```
</Tab>
</Tabs>

To resume after a reconnect without missing events, save each `event["id"]` you process and pass it back as `after: last_id`.

## Watching Subtrees (`watch`)

`watch` emits a `"change"` event whenever any node at, below, or above the watched path is mutated or expires (`op: "set"`, `"incr"`, `"del"`, `"expired"`, etc.). Remember that `watch` does **not** buffer past history—subscribe before making changes or fetch a baseline snapshot right after subscribing:

<Tabs sync="lang">
<Tab title="Crystal">
```crystal title="watch_subtree.cr"
sub = client.watch("sessions.s42")

client.set("sessions.s42.views", 1_i64)
client.incr("sessions.s42.views")

2.times do
  break unless raw = sub.receive?(2.seconds)
  event = raw.as(Hash(String, Tremula::Value))
  puts "#{event["op"]?} at #{event["path"]?} -> #{event["value"]?}"
end

client.unsubscribe(sub)
```
</Tab>
<Tab title="Ruby">
```ruby title="watch_subtree.rb"
sub = client.watch("sessions.s42")

client.set("sessions.s42.views", 1)
client.incr("sessions.s42.views")

2.times do
  break unless (event = sub.receive(timeout: 2.0))
  puts "#{event["op"]} at #{event["path"]} -> #{event["value"]}"
end

client.unsubscribe(sub)
```
</Tab>
<Tab title="TypeScript">
```ts title="watch_subtree.ts"
const sub = await client.watch("sessions.s42");

await client.set("sessions.s42.views", 1);
await client.incr("sessions.s42.views");

for (let i = 0; i < 2; i++) {
  const event = await sub.next(2_000);
  if (!event) break;
  console.log(`${event.op} at ${event.path} ->`, event.value);
}

await sub.unsubscribe();
```
</Tab>
<Tab title="Rust">
```rust title="watch_subtree.rs"
use std::time::Duration;

let mut sub = client.watch("sessions.s42").await?;

client.set("sessions.s42.views", 1).await?;
client.incr("sessions.s42.views", 1).await?;

for _ in 0..2 {
    let Some(raw) = sub.recv_timeout(Duration::from_secs(2)).await else {
        break;
    };
    if let Some(event) = raw.as_map() {
        println!(
            "{:?} at {:?} -> {:?}",
            event.get("op"),
            event.get("path"),
            event.get("value")
        );
    }
}

client.unsubscribe(&mut sub).await?;
```
</Tab>
<Tab title="Python">
```python title="watch_subtree.py"
sub = client.watch("sessions.s42")

client.set("sessions.s42.views", 1)
client.incr("sessions.s42.views")

for _ in range(2):
    event = sub.receive(timeout=2.0)
    if event is None:
        break
    print(f"{event.get('op')} at {event.get('path')} -> {event.get('value')}")

client.unsubscribe(sub)
```
</Tab>
<Tab title="Swift">
```swift title="watch_subtree.swift"
let sub = try await client.watch("sessions.s42")

try await client.set("sessions.s42.views", value: 1)
try await client.incr("sessions.s42.views")

for _ in 0..<2 {
    guard let event = await sub.next(timeout: .seconds(2)) else { break }
    print("\(event["op"] ?? .null) at \(event["path"] ?? .null) -> \(event["value"] ?? .null)")
}

try await client.unsubscribe(sub)
```
</Tab>
<Tab title="Java">
```java title="WatchSubtree.java"
import dev.tremula.TremulaSubscription;
import java.time.Duration;
import java.util.Map;

try (TremulaSubscription sub = client.watch("sessions.s42")) {
    client.set("sessions.s42.views", 1L);
    client.incr("sessions.s42.views");

    for (int i = 0; i < 2; i++) {
        Object raw = sub.receive(Duration.ofSeconds(2));
        if (!(raw instanceof Map<?, ?> event)) break;
        System.out.println(event.get("op") + " at " + event.get("path") + " -> " + event.get("value"));
    }
}
```
</Tab>
<Tab title="C#">
```csharp title="WatchSubtree.cs"
var sub = await client.WatchAsync("sessions.s42");

await client.SetAsync("sessions.s42.views", 1L);
await client.IncrAsync("sessions.s42.views");

for (int i = 0; i < 2; i++)
{
    if (await sub.ReceiveAsync(TimeSpan.FromSeconds(2)) is not Dictionary<string, object?> ev)
        break;
    Console.WriteLine($"{ev.GetValueOrDefault("op")} at {ev.GetValueOrDefault("path")} -> {ev.GetValueOrDefault("value")}");
}

await client.UnsubscribeAsync(sub);
```
</Tab>
<Tab title="PHP">
```php title="watch_subtree.php"
$sub = $client->watch('sessions.s42');

$client->set('sessions.s42.views', 1);
$client->incr('sessions.s42.views');

for ($i = 0; $i < 2; $i++) {
    $event = $sub->receive(timeoutSeconds: 2.0);
    if (!is_array($event)) {
        break;
    }
    echo ($event['op'] ?? '') . ' at ' . ($event['path'] ?? '') . ' -> ' . json_encode($event['value'] ?? null) . "\n";
}

$client->unsubscribe($sub);
```
</Tab>
</Tabs>

Deleting, overwriting, flushing, or expiring an **ancestor** of a watched path also emits a `change` event (and closes any `stream.follow` beneath the removed subtree).

## Reactive Live Queries (`live_query`)

`live_query` tracks any read query expression—including wildcards, slices, filters, and projections. Tremula derives the watched subtree automatically from the leading keys of `query_path`, immediately pushes an `"initial"` snapshot, and re-evaluates the query whenever relevant data changes—emitting `"update"` **only when `event["value"]` actually changes**:

<Tabs sync="lang">
<Tab title="Crystal">
```crystal title="live_query.cr"
client.set(
  "sessions.s42.cart",
  [
    {"sku" => "book-1", "qty" => 1_i64},
    {"sku" => "pen-9",  "qty" => 3_i64},
  ],
)

sub = client.live_query("sessions.s42.cart[?(@.qty > 1)].sku")

# 1. First event is always the "initial" snapshot under `event["value"]`
initial = sub.receive?(2.seconds).not_nil!.as(Hash(String, Tremula::Value))
puts "Initial (#{initial["event"]}): #{initial["value"]}" # => ["pen-9"]

# 2. Mutating a matching item pushes an "update" event with the new result
client.incr("sessions.s42.cart[0].qty") # book-1 qty becomes 2 (> 1)

if raw = sub.receive?(2.seconds)
  update = raw.as(Hash(String, Tremula::Value))
  puts "Update (#{update["event"]}): #{update["value"]}" # => ["book-1", "pen-9"]
end

client.unsubscribe(sub)
```
</Tab>
<Tab title="Ruby">
```ruby title="live_query.rb"
client.set(
  "sessions.s42.cart",
  [
    { "sku" => "book-1", "qty" => 1 },
    { "sku" => "pen-9",  "qty" => 3 },
  ],
)

sub = client.live_query("sessions.s42.cart[?(@.qty > 1)].sku")

# 1. First event is always the "initial" snapshot under `event["value"]`
initial = sub.receive(timeout: 2.0)
puts "Initial (#{initial["event"]}): #{initial["value"]}" # => ["pen-9"]

# 2. Mutating a matching item pushes an "update" event with the new result
client.incr("sessions.s42.cart[0].qty") # book-1 qty becomes 2 (> 1)

if (update = sub.receive(timeout: 2.0))
  puts "Update (#{update["event"]}): #{update["value"]}" # => ["book-1", "pen-9"]
end

client.unsubscribe(sub)
```
</Tab>
<Tab title="TypeScript">
```ts title="live_query.ts"
await client.set("sessions.s42.cart", [
  { sku: "book-1", qty: 1 },
  { sku: "pen-9",  qty: 3 },
]);

const sub = await client.liveQuery("sessions.s42.cart[?(@.qty > 1)].sku");

// 1. First event is always the "initial" snapshot under `event.value`
const initial = (await sub.next(2_000))!;
console.log(`Initial (${initial.event}):`, initial.value); // ["pen-9"]

// 2. Mutating a matching item pushes an "update" event with the new result
await client.incr("sessions.s42.cart[0].qty"); // book-1 qty becomes 2 (> 1)

const update = await sub.next(2_000);
if (update) {
  console.log(`Update (${update.event}):`, update.value); // ["book-1", "pen-9"]
}

await sub.unsubscribe();
```
</Tab>
<Tab title="Rust">
```rust title="live_query.rs"
use std::time::Duration;
use tremula::{tremula_map, Value};

client
    .set(
        "sessions.s42.cart",
        vec![
            Value::from(tremula_map! { "sku" => "book-1", "qty" => 1 }),
            Value::from(tremula_map! { "sku" => "pen-9",  "qty" => 3 }),
        ],
    )
    .await?;

let mut sub = client
    .live_query("sessions.s42.cart[?(@.qty > 1)].sku")
    .await?;

// 1. First event is always the "initial" snapshot under `event["value"]`
let initial = sub.recv_timeout(Duration::from_secs(2)).await.unwrap();
let initial_map = initial.as_map().unwrap();
println!("Initial ({}): {}", initial_map["event"], initial_map["value"]); // ["pen-9"]

// 2. Mutating a matching item pushes an "update" event with the new result
client.incr("sessions.s42.cart[0].qty", 1).await?; // book-1 qty becomes 2 (> 1)

if let Some(raw) = sub.recv_timeout(Duration::from_secs(2)).await {
    let update = raw.as_map().unwrap();
    println!("Update ({}): {}", update["event"], update["value"]); // ["book-1", "pen-9"]
}

client.unsubscribe(&mut sub).await?;
```
</Tab>
<Tab title="Python">
```python title="live_query.py"
client.set(
    "sessions.s42.cart",
    [
        {"sku": "book-1", "qty": 1},
        {"sku": "pen-9",  "qty": 3},
    ],
)

sub = client.live_query("sessions.s42.cart[?(@.qty > 1)].sku")

# 1. First event is always the "initial" snapshot under `event["value"]`
initial = sub.receive(timeout=2.0)
assert initial is not None
print(f"Initial ({initial['event']}): {initial['value']}")  # ['pen-9']

# 2. Mutating a matching item pushes an "update" event with the new result
client.incr("sessions.s42.cart[0].qty")  # book-1 qty becomes 2 (> 1)

update = sub.receive(timeout=2.0)
if update is not None:
    print(f"Update ({update['event']}): {update['value']}")  # ['book-1', 'pen-9']

client.unsubscribe(sub)
```
</Tab>
<Tab title="Swift">
```swift title="live_query.swift"
try await client.set("sessions.s42.cart", value: [
    ["sku": "book-1", "qty": 1],
    ["sku": "pen-9",  "qty": 3],
])

let sub = try await client.liveQuery("sessions.s42.cart[?(@.qty > 1)].sku")

// 1. First event is always the "initial" snapshot under `event["value"]`
if let initial = await sub.next(timeout: .seconds(2)) {
    print("Initial (\(initial["event"] ?? .null)): \(initial["value"] ?? .null)") // ["pen-9"]
}

// 2. Mutating a matching item pushes an "update" event with the new result
try await client.incr("sessions.s42.cart[0].qty") // book-1 qty becomes 2 (> 1)

if let update = await sub.next(timeout: .seconds(2)) {
    print("Update (\(update["event"] ?? .null)): \(update["value"] ?? .null)") // ["book-1", "pen-9"]
}

try await client.unsubscribe(sub)
```
</Tab>
<Tab title="Java">
```java title="LiveQuery.java"
import dev.tremula.TremulaSubscription;
import java.time.Duration;
import java.util.List;
import java.util.Map;

client.set("sessions.s42.cart", List.of(
        Map.of("sku", "book-1", "qty", 1L),
        Map.of("sku", "pen-9",  "qty", 3L)
));

try (TremulaSubscription sub = client.liveQuery("sessions.s42.cart[?(@.qty > 1)].sku")) {
    // 1. First event is always the "initial" snapshot under `event.get("value")`
    @SuppressWarnings("unchecked")
    Map<String, Object> initial = (Map<String, Object>) sub.receive(Duration.ofSeconds(2));
    System.out.println("Initial (" + initial.get("event") + "): " + initial.get("value")); // ["pen-9"]

    // 2. Mutating a matching item pushes an "update" event with the new result
    client.incr("sessions.s42.cart[0].qty"); // book-1 qty becomes 2 (> 1)

    Object raw = sub.receive(Duration.ofSeconds(2));
    if (raw instanceof Map<?, ?> update) {
        System.out.println("Update (" + update.get("event") + "): " + update.get("value")); // ["book-1", "pen-9"]
    }
}
```
</Tab>
<Tab title="C#">
```csharp title="LiveQuery.cs"
await client.SetAsync("sessions.s42.cart", new List<object?>
{
    new Dictionary<string, object?> { ["sku"] = "book-1", ["qty"] = 1L },
    new Dictionary<string, object?> { ["sku"] = "pen-9",  ["qty"] = 3L },
});

var sub = await client.LiveQueryAsync("sessions.s42.cart[?(@.qty > 1)].sku");

// 1. First event is always the "initial" snapshot under `ev["value"]`
var initial = (Dictionary<string, object?>)(await sub.ReceiveAsync(TimeSpan.FromSeconds(2)))!;
Console.WriteLine($"Initial ({initial["event"]}): {initial["value"]}"); // ["pen-9"]

// 2. Mutating a matching item pushes an "update" event with the new result
await client.IncrAsync("sessions.s42.cart[0].qty"); // book-1 qty becomes 2 (> 1)

if (await sub.ReceiveAsync(TimeSpan.FromSeconds(2)) is Dictionary<string, object?> update)
{
    Console.WriteLine($"Update ({update["event"]}): {update["value"]}"); // ["book-1", "pen-9"]
}

await client.UnsubscribeAsync(sub);
```
</Tab>
<Tab title="PHP">
```php title="live_query.php"
$client->set('sessions.s42.cart', [
    ['sku' => 'book-1', 'qty' => 1],
    ['sku' => 'pen-9',  'qty' => 3],
]);

$sub = $client->liveQuery('sessions.s42.cart[?(@.qty > 1)].sku');

// 1. First event is always the "initial" snapshot under `$event['value']`
$initial = $sub->receive(timeoutSeconds: 2.0);
echo "Initial ({$initial['event']}): " . json_encode($initial['value']) . "\n"; // ["pen-9"]

// 2. Mutating a matching item pushes an "update" event with the new result
$client->incr('sessions.s42.cart[0].qty'); // book-1 qty becomes 2 (> 1)

$update = $sub->receive(timeoutSeconds: 2.0);
if (is_array($update)) {
    echo "Update ({$update['event']}): " . json_encode($update['value']) . "\n"; // ["book-1", "pen-9"]
}

$client->unsubscribe($sub);
```
</Tab>
</Tabs>

## Handling Backpressure & Closed Subscriptions

Writers **never block** waiting for slow subscribers. Both the server (default queue capacity 256 events) and the client (`buffer_size: 64` by default) bound memory per subscription:

- If a consumer falls behind and its server queue fills, Tremula drops the overflow, increments `tremula_dropped_push_events_total`, and ends the subscription with an `END_OF_STREAM` event: `{"kind" => ..., "event" => "closed", "path" => ..., "reason" => "lagged"}`.
- On the client side, if the local subscription buffer fills, the subscription's lagged flag becomes `true` and receiving ends once closed.
- Always check the lagged flag (and handle `"event" => "closed"`) in long-running listener loops so you can reconnect and resync cleanly:

<Tabs sync="lang">
<Tab title="Crystal">
```crystal title="subscription_loop.cr"
def consume(client : Tremula::Client, path : String)
  sub = client.watch(path, buffer_size: 256)
  while raw = sub.receive?
    event = raw.as(Hash(String, Tremula::Value))
    if event["event"]? == "closed"
      puts "Subscription closed: #{event["reason"]?}"
      break
    end
    puts "Changed: #{event["path"]?} (#{event["op"]?})"
  end
  puts "Client lagged — resync state before re-subscribing" if sub.lagged?
end
```
</Tab>
<Tab title="Ruby">
```ruby title="subscription_loop.rb"
def consume(client, path)
  sub = client.watch(path, buffer_size: 256)
  sub.each do |event|
    if event["event"] == "closed"
      puts "Subscription closed: #{event["reason"]}"
      break
    end
    puts "Changed: #{event["path"]} (#{event["op"]})"
  end
  puts "Client lagged — resync state before re-subscribing" if sub.lagged?
end
```
</Tab>
<Tab title="TypeScript">
```ts title="subscription_loop.ts"
import type { Client } from "@tremula/client";

async function consume(client: Client, path: string): Promise<void> {
  const sub = await client.watch(path, 256);
  for await (const event of sub) {
    if (event.event === "closed") {
      console.log(`Subscription closed: ${event.reason}`);
      break;
    }
    console.log(`Changed: ${event.path} (${event.op})`);
  }
  if (sub.lagged) {
    console.log("Client lagged — resync state before re-subscribing");
  }
}
```
</Tab>
<Tab title="Rust">
```rust title="subscription_loop.rs"
use tremula::Client;

async fn consume(client: &Client, path: &str) -> tremula::Result<()> {
    let mut sub = client.watch_with_buffer(path, 256).await?;
    while let Some(raw) = sub.recv().await {
        if let Some(event) = raw.as_map() {
            if event.get("event").and_then(|v| v.as_str()) == Some("closed") {
                println!("Subscription closed: {:?}", event.get("reason"));
                break;
            }
            println!(
                "Changed: {:?} ({:?})",
                event.get("path"),
                event.get("op")
            );
        }
    }
    if sub.is_lagged() {
        println!("Client lagged — resync state before re-subscribing");
    }
    Ok(())
}
```
</Tab>
<Tab title="Python">
```python title="subscription_loop.py"
from tremula import Client

def consume(client: Client, path: str) -> None:
    sub = client.watch(path, buffer_size=256)
    for event in sub:
        if event.get("event") == "closed":
            print(f"Subscription closed: {event.get('reason')}")
            break
        print(f"Changed: {event.get('path')} ({event.get('op')})")
    if sub.lagged:
        print("Client lagged — resync state before re-subscribing")
```
</Tab>
<Tab title="Swift">
```swift title="subscription_loop.swift"
func consume(client: TremulaClient, path: String) async throws {
    let sub = try await client.watch(path, bufferSize: 256)
    for await event in sub {
        if event["event"]?.stringValue == "closed" {
            print("Subscription closed: \(event["reason"]?.stringValue ?? "unknown")")
            break
        }
        print("Changed: \(event["path"]?.stringValue ?? "") (\(event["op"]?.stringValue ?? ""))")
    }
    if sub.isLagged {
        print("Client lagged — resync state before re-subscribing")
    }
}
```
</Tab>
<Tab title="Java">
```java title="SubscriptionLoop.java"
import dev.tremula.TremulaClient;
import dev.tremula.TremulaSubscription;
import java.util.Map;

static void consume(TremulaClient client, String path) {
    try (TremulaSubscription sub = client.watch(path, 256)) {
        Object raw;
        while ((raw = sub.receive()) != null) {
            if (raw instanceof Map<?, ?> event) {
                if ("closed".equals(event.get("event"))) {
                    System.out.println("Subscription closed: " + event.get("reason"));
                    break;
                }
                System.out.println("Changed: " + event.get("path") + " (" + event.get("op") + ")");
            }
        }
        if (sub.isLagged()) {
            System.out.println("Client lagged — resync state before re-subscribing");
        }
    }
}
```
</Tab>
<Tab title="C#">
```csharp title="SubscriptionLoop.cs"
async Task ConsumeAsync(TremulaClient client, string path, CancellationToken ct = default)
{
    var sub = await client.WatchAsync(path, bufferSize: 256, ct: ct);
    await foreach (var raw in sub.WithCancellation(ct))
    {
        if (raw is Dictionary<string, object?> ev)
        {
            if (ev.GetValueOrDefault("event") as string == "closed")
            {
                Console.WriteLine($"Subscription closed: {ev.GetValueOrDefault("reason")}");
                break;
            }
            Console.WriteLine($"Changed: {ev.GetValueOrDefault("path")} ({ev.GetValueOrDefault("op")})");
        }
    }
    if (sub.IsLagged)
        Console.WriteLine("Client lagged — resync state before re-subscribing");
}
```
</Tab>
<Tab title="PHP">
```php title="subscription_loop.php"
use Tremula\Client;

function consume(Client $client, string $path): void
{
    $sub = $client->watch($path, bufferSize: 256);
    while (($event = $sub->receive()) !== null) {
        if (is_array($event)) {
            if (($event['event'] ?? null) === 'closed') {
                echo 'Subscription closed: ' . ($event['reason'] ?? 'unknown') . "\n";
                break;
            }
            echo 'Changed: ' . ($event['path'] ?? '') . ' (' . ($event['op'] ?? '') . ")\n";
        }
    }
    if ($sub->isLagged()) {
        echo "Client lagged — resync state before re-subscribing\n";
    }
}
```
</Tab>
</Tabs>

## Next Steps

- Look up entities by nested field values in O(1) time with [Secondary Indexes](/guides/indexes/).
- Read the subscription frame & `END_OF_STREAM` spec in the [Wire Protocol Specification](/reference/protocol/#subscriptions).
