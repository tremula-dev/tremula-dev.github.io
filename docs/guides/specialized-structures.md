---
title: Lists, Sets, Sorted Sets & Analytics
description: Practical multi-language examples for Lists, Sets, Sorted Sets, Bloom Filters, HyperLogLogs, Time Series, and Bitmaps.
---

Every specialized structure in Tremula is a first-class tree node. You can nest a leaderboard under `games.chess.leaderboard`, a Bloom filter under `tenants.acme.seen_emails`, or a latency time series under `metrics.api.latency`, and each inherits its parent's slot, versioning, ACLs, and cascading TTL.

For append-only event logs and consumer groups, see the dedicated [Streams & Consumer Groups](/guides/streams/) guide.

## Lists (`list`)

Lists act as both ordered JSON-style arrays (`orders.o1.items[0].sku`) and double-ended queues (`left: true | false`).

<Tabs sync="lang">
<Tab title="Crystal">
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
</Tab>
<Tab title="Ruby">
```ruby title="lists.rb"
# Push onto the right (tail) or left (head)
client.list_push("queues.emails", ["welcome@a.com", "reset@b.com"], left: false)
client.list_push("queues.emails", ["urgent@c.com"], left: true)

# Inspect length and inclusive range (-1 is the last element)
len = client.list_len("queues.emails")                  # => 3
all = client.list_range("queues.emails", 0, -1)
# => ["urgent@c.com", "welcome@a.com", "reset@b.com"]

# Pop from the head (FIFO queue) or tail (LIFO stack)
next_job = client.list_pop("queues.emails", left: true) # => "urgent@c.com"

# Lists of maps can also be updated in place by index
client.set("orders.o1.items", [{ "sku" => "book", "qty" => 1 }])
client.incr("orders.o1.items[0].qty")                   # => 2
```
</Tab>
<Tab title="TypeScript">
```ts title="lists.ts"
// Push onto the right (tail) or left (head)
await client.listPush("queues.emails", ["welcome@a.com", "reset@b.com"], { left: false });
await client.listPush("queues.emails", ["urgent@c.com"], { left: true });

// Inspect length and inclusive range (-1 is the last element)
const len = await client.listLen("queues.emails");               // 3
const all = await client.listRange("queues.emails", 0, -1);
// ["urgent@c.com", "welcome@a.com", "reset@b.com"]

// Pop from the head (FIFO queue) or tail (LIFO stack)
const nextJob = await client.listPop("queues.emails", { left: true }); // "urgent@c.com"

// Lists of maps can also be updated in place by index
await client.set("orders.o1.items", [{ sku: "book", qty: 1 }]);
await client.incr("orders.o1.items[0].qty");                     // 2
```
</Tab>
<Tab title="Rust">
```rust title="lists.rs"
use tremula::{tremula_map, Value};

// Push onto the right (tail) or left (head)
client
    .list_push(
        "queues.emails",
        vec!["welcome@a.com".into(), "reset@b.com".into()],
        false,
    )
    .await?;
client
    .list_push("queues.emails", vec!["urgent@c.com".into()], true)
    .await?;

// Inspect length and inclusive range (-1 is the last element)
let len = client.list_len("queues.emails").await?; // 3
let all = client.list_range("queues.emails", 0, -1).await?;
// ["urgent@c.com", "welcome@a.com", "reset@b.com"]

// Pop from the head (FIFO queue) or tail (LIFO stack)
let next_job = client.list_pop("queues.emails", true).await?; // "urgent@c.com"

// Lists of maps can also be updated in place by index
client
    .set(
        "orders.o1.items",
        vec![Value::from(tremula_map! { "sku" => "book", "qty" => 1 })],
    )
    .await?;
let qty = client.incr("orders.o1.items[0].qty", 1).await?; // 2
```
</Tab>
<Tab title="Python">
```python title="lists.py"
# Push onto the right (tail) or left (head)
client.list_push("queues.emails", ["welcome@a.com", "reset@b.com"], left=False)
client.list_push("queues.emails", ["urgent@c.com"], left=True)

# Inspect length and inclusive range (-1 is the last element)
length = client.list_len("queues.emails")                 # 3
all_items = client.list_range("queues.emails", 0, -1)
# ["urgent@c.com", "welcome@a.com", "reset@b.com"]

# Pop from the head (FIFO queue) or tail (LIFO stack)
next_job = client.list_pop("queues.emails", left=True)    # "urgent@c.com"

# Lists of maps can also be updated in place by index
client.set("orders.o1.items", [{"sku": "book", "qty": 1}])
client.incr("orders.o1.items[0].qty")                     # 2
```
</Tab>
<Tab title="Swift">
```swift title="lists.swift"
// Push onto the right (tail) or left (head)
try await client.listPush("queues.emails", values: ["welcome@a.com", "reset@b.com"], left: false)
try await client.listPush("queues.emails", values: ["urgent@c.com"], left: true)

// Inspect length and inclusive range (-1 is the last element)
let len = try await client.listLen("queues.emails")                  // 3
let all = try await client.listRange("queues.emails", start: 0, stop: -1)
// ["urgent@c.com", "welcome@a.com", "reset@b.com"]

// Pop from the head (FIFO queue) or tail (LIFO stack)
let nextJob = try await client.listPop("queues.emails", left: true)  // "urgent@c.com"

// Lists of maps can also be updated in place by index
try await client.set("orders.o1.items", value: [["sku": "book", "qty": 1]])
let qty = try await client.incr("orders.o1.items[0].qty")            // 2
```
</Tab>
<Tab title="Java">
```java title="Lists.java"
// Push onto the right (tail) or left (head)
client.listPush("queues.emails", List.of("welcome@a.com", "reset@b.com"), false);
client.listPush("queues.emails", List.of("urgent@c.com"), true);

// Inspect length and inclusive range (-1 is the last element)
long len = client.listLen("queues.emails");               // 3
List<Object> all = client.listRange("queues.emails", 0L, -1L);
// ["urgent@c.com", "welcome@a.com", "reset@b.com"]

// Pop from the head (FIFO queue) or tail (LIFO stack)
Object nextJob = client.listPop("queues.emails", true);   // "urgent@c.com"

// Lists of maps can also be updated in place by index
client.set("orders.o1.items", List.of(Map.of("sku", "book", "qty", 1L)));
long qty = client.incr("orders.o1.items[0].qty");         // 2
```
</Tab>
<Tab title="C#">
```csharp title="Lists.cs"
// Push onto the right (tail) or left (head)
await client.ListPushAsync("queues.emails", ["welcome@a.com", "reset@b.com"], left: false);
await client.ListPushAsync("queues.emails", ["urgent@c.com"], left: true);

// Inspect length and inclusive range (-1 is the last element)
var len = await client.ListLenAsync("queues.emails");                // 3
var all = await client.ListRangeAsync("queues.emails", 0, -1);
// ["urgent@c.com", "welcome@a.com", "reset@b.com"]

// Pop from the head (FIFO queue) or tail (LIFO stack)
var nextJob = await client.ListPopAsync("queues.emails", left: true); // "urgent@c.com"

// Lists of maps can also be updated in place by index
await client.SetAsync("orders.o1.items", new List<object?>
{
    new Dictionary<string, object?> { ["sku"] = "book", ["qty"] = 1L },
});
var qty = await client.IncrAsync("orders.o1.items[0].qty");          // 2
```
</Tab>
<Tab title="PHP">
```php title="lists.php"
// Push onto the right (tail) or left (head)
$client->listPush('queues.emails', ['welcome@a.com', 'reset@b.com'], left: false);
$client->listPush('queues.emails', ['urgent@c.com'], left: true);

// Inspect length and inclusive range (-1 is the last element)
$len = $client->listLen('queues.emails');                 // 3
$all = $client->listRange('queues.emails', 0, -1);
// ['urgent@c.com', 'welcome@a.com', 'reset@b.com']

// Pop from the head (FIFO queue) or tail (LIFO stack)
$nextJob = $client->listPop('queues.emails', left: true); // 'urgent@c.com'

// Lists of maps can also be updated in place by index
$client->set('orders.o1.items', [['sku' => 'book', 'qty' => 1]]);
$qty = $client->incr('orders.o1.items[0].qty');           // 2
```
</Tab>
</Tabs>

## Sets (`set`)

Unordered unique collections of any Tremula value (strings, numbers, maps, arrays).

<Tabs sync="lang">
<Tab title="Crystal">
```crystal title="sets.cr"
client.set_add("sessions.s1.roles", ["editor", "reviewer", "editor"]) # => 2 (newly added)
client.set_is_member?("sessions.s1.roles", "editor")                  # => true
client.set_card("sessions.s1.roles")                                  # => 2
client.set_members("sessions.s1.roles")                               # => Set{"editor", "reviewer"}
client.set_rem("sessions.s1.roles", ["reviewer"])                     # => 1 (removed)
```
</Tab>
<Tab title="Ruby">
```ruby title="sets.rb"
client.set_add("sessions.s1.roles", ["editor", "reviewer", "editor"]) # => 2 (newly added)
client.set_is_member?("sessions.s1.roles", "editor")                  # => true
client.set_card("sessions.s1.roles")                                  # => 2
client.set_members("sessions.s1.roles")                               # => #<Set: {"editor", "reviewer"}>
client.set_rem("sessions.s1.roles", ["reviewer"])                     # => 1 (removed)
```
</Tab>
<Tab title="TypeScript">
```ts title="sets.ts"
await client.setAdd("sessions.s1.roles", ["editor", "reviewer", "editor"]); // 2 (newly added)
await client.setIsMember("sessions.s1.roles", "editor");                    // true
await client.setCard("sessions.s1.roles");                                  // 2
await client.setMembers("sessions.s1.roles");                               // Set { "editor", "reviewer" }
await client.setRem("sessions.s1.roles", ["reviewer"]);                     // 1 (removed)
```
</Tab>
<Tab title="Rust">
```rust title="sets.rs"
let added = client
    .set_add(
        "sessions.s1.roles",
        vec!["editor".into(), "reviewer".into(), "editor".into()],
    )
    .await?; // 2 (newly added)
let is_member = client.set_is_member("sessions.s1.roles", "editor").await?; // true
let card = client.set_card("sessions.s1.roles").await?;                     // 2
let members = client.set_members("sessions.s1.roles").await?;               // ["editor", "reviewer"]
let removed = client
    .set_rem("sessions.s1.roles", vec!["reviewer".into()])
    .await?; // 1 (removed)
```
</Tab>
<Tab title="Python">
```python title="sets.py"
client.set_add("sessions.s1.roles", ["editor", "reviewer", "editor"])  # 2 (newly added)
client.set_is_member("sessions.s1.roles", "editor")                    # True
client.set_card("sessions.s1.roles")                                   # 2
client.set_members("sessions.s1.roles")                                # {'editor', 'reviewer'}
client.set_rem("sessions.s1.roles", ["reviewer"])                      # 1 (removed)
```
</Tab>
<Tab title="Swift">
```swift title="sets.swift"
try await client.setAdd("sessions.s1.roles", members: ["editor", "reviewer", "editor"]) // 2 (newly added)
let isMember = try await client.setIsMember("sessions.s1.roles", member: "editor")      // true
let card = try await client.setCard("sessions.s1.roles")                                // 2
let members = try await client.setMembers("sessions.s1.roles")                          // ["editor", "reviewer"]
try await client.setRem("sessions.s1.roles", members: ["reviewer"])                     // 1 (removed)
```
</Tab>
<Tab title="Java">
```java title="Sets.java"
client.setAdd("sessions.s1.roles", List.of("editor", "reviewer", "editor")); // 2 (newly added)
boolean isMember = client.setIsMember("sessions.s1.roles", "editor");        // true
long card = client.setCard("sessions.s1.roles");                             // 2
Set<Object> members = client.setMembers("sessions.s1.roles");                // ["editor", "reviewer"]
client.setRem("sessions.s1.roles", List.of("reviewer"));                     // 1 (removed)
```
</Tab>
<Tab title="C#">
```csharp title="Sets.cs"
await client.SetAddAsync("sessions.s1.roles", ["editor", "reviewer", "editor"]); // 2 (newly added)
var isMember = await client.SetIsMemberAsync("sessions.s1.roles", "editor");     // true
var card = await client.SetCardAsync("sessions.s1.roles");                       // 2
var members = await client.SetMembersAsync("sessions.s1.roles");                 // TremulaSet { "editor", "reviewer" }
await client.SetRemAsync("sessions.s1.roles", ["reviewer"]);                     // 1 (removed)
```
</Tab>
<Tab title="PHP">
```php title="sets.php"
$client->setAdd('sessions.s1.roles', ['editor', 'reviewer', 'editor']); // 2 (newly added)
$client->setIsMember('sessions.s1.roles', 'editor');                    // true
$client->setCard('sessions.s1.roles');                                  // 2
$client->setMembers('sessions.s1.roles');                               // TremulaSet(['editor', 'reviewer'])
$client->setRem('sessions.s1.roles', ['reviewer']);                     // 1 (removed)
```
</Tab>
</Tabs>

## Sorted Sets (`zset`)

Ranked collections mapping unique members to `Float64` scores with `O(log N)` inserts, score updates, removals, rank lookups, and ranges in either direction.

- `NaN` scores are rejected with `BADREQUEST`.
- Equal scores break ties deterministically so ordering is identical across replicas and snapshots.

<Tabs sync="lang">
<Tab title="Crystal">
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
</Tab>
<Tab title="Ruby">
```ruby title="zsets.rb"
# Add a single member or a batch of [member, score] pairs
client.zset_add("leaderboards.daily", "alice", 120.0)
client.zset_add("leaderboards.daily", [["bob", 95.5], ["cara", 150.0]])

# Atomically adjust a member's score
new_score = client.zset_incr("leaderboards.daily", "bob", 40.0) # => 135.5

# Top 3 players (descending)
top3 = client.zset_range("leaderboards.daily", 0, 2, reverse: true)
# => [{"member"=>"cara", "score"=>150.0}, {"member"=>"bob", "score"=>135.5}, {"member"=>"alice", "score"=>120.0}]

# O(log N) rank & score lookups
rank  = client.zset_rank("leaderboards.daily", "bob", reverse: true) # => 1
score = client.zset_score("leaderboards.daily", "bob")               # => 135.5

# Score-bounded range (great for delayed jobs due at or before now)
due = client.zset_range_by_score(
  "leaderboards.daily",
  min: 100.0,
  max: 140.0,
  limit: 10,
  reverse: true,
)

# Atomic priority-queue pop (lowest or highest score)
lowest  = client.zset_pop_min("leaderboards.daily", count: 1)
highest = client.zset_pop_max("leaderboards.daily", count: 1)
```
</Tab>
<Tab title="TypeScript">
```ts title="zsets.ts"
// Add a single member or a batch of [member, score] pairs
await client.zsetAdd("leaderboards.daily", "alice", 120.0);
await client.zsetAdd("leaderboards.daily", [["bob", 95.5], ["cara", 150.0]]);

// Atomically adjust a member's score
const newScore = await client.zsetIncr("leaderboards.daily", "bob", 40.0); // 135.5

// Top 3 players (descending)
const top3 = await client.zsetRange("leaderboards.daily", { start: 0, stop: 2, reverse: true });
// [{ member: "cara", score: 150.0 }, { member: "bob", score: 135.5 }, { member: "alice", score: 120.0 }]

// O(log N) rank & score lookups
const rank  = await client.zsetRank("leaderboards.daily", "bob", { reverse: true }); // 1
const score = await client.zsetScore("leaderboards.daily", "bob");                   // 135.5

// Score-bounded range (great for delayed jobs due at or before now)
const due = await client.zsetRangeByScore("leaderboards.daily", {
  min: 100.0,
  max: 140.0,
  limit: 10,
  reverse: true,
});

// Atomic priority-queue pop (lowest or highest score)
const lowest  = await client.zsetPopMin("leaderboards.daily", 1);
const highest = await client.zsetPopMax("leaderboards.daily", 1);
```
</Tab>
<Tab title="Rust">
```rust title="zsets.rs"
// Add a single member or a batch of (member, score) pairs
client
    .zset_add("leaderboards.daily", vec![("alice".into(), 120.0)])
    .await?;
client
    .zset_add(
        "leaderboards.daily",
        vec![("bob".into(), 95.5), ("cara".into(), 150.0)],
    )
    .await?;

// Atomically adjust a member's score
let new_score = client.zset_incr("leaderboards.daily", "bob", 40.0).await?; // 135.5

// Top 3 players (descending)
let top3 = client.zset_range("leaderboards.daily", 0, 2, true).await?;

// O(log N) rank & score lookups
let rank = client.zset_rank("leaderboards.daily", "bob", true).await?; // Some(1)
let score = client.zset_score("leaderboards.daily", "bob").await?;     // Some(135.5)

// Score-bounded range (great for delayed jobs due at or before now)
let due = client
    .zset_range_by_score(
        "leaderboards.daily",
        Some(100.0),
        Some(140.0),
        Some(10),
        true,
    )
    .await?;

// Atomic priority-queue pop (lowest or highest score)
let lowest = client.zset_pop_min("leaderboards.daily", Some(1)).await?;
let highest = client.zset_pop_max("leaderboards.daily", Some(1)).await?;
```
</Tab>
<Tab title="Python">
```python title="zsets.py"
# Add a single member or a batch of (member, score) pairs
client.zset_add("leaderboards.daily", "alice", 120.0)
client.zset_add("leaderboards.daily", [("bob", 95.5), ("cara", 150.0)])

# Atomically adjust a member's score
new_score = client.zset_incr("leaderboards.daily", "bob", 40.0)  # 135.5

# Top 3 players (descending)
top3 = client.zset_range("leaderboards.daily", 0, 2, reverse=True)
# [{'member': 'cara', 'score': 150.0}, {'member': 'bob', 'score': 135.5}, {'member': 'alice', 'score': 120.0}]

# O(log N) rank & score lookups
rank  = client.zset_rank("leaderboards.daily", "bob", reverse=True)  # 1
score = client.zset_score("leaderboards.daily", "bob")               # 135.5

# Score-bounded range (great for delayed jobs due at or before now)
due = client.zset_range_by_score(
    "leaderboards.daily",
    min=100.0,
    max=140.0,
    limit=10,
    reverse=True,
)

# Atomic priority-queue pop (lowest or highest score)
lowest  = client.zset_pop_min("leaderboards.daily", count=1)
highest = client.zset_pop_max("leaderboards.daily", count=1)
```
</Tab>
<Tab title="Swift">
```swift title="zsets.swift"
// Add a single member or a batch of (member, score) pairs
try await client.zsetAdd("leaderboards.daily", member: "alice", score: 120.0)
try await client.zsetAdd("leaderboards.daily", entries: [("bob", 95.5), ("cara", 150.0)])

// Atomically adjust a member's score
let newScore = try await client.zsetIncr("leaderboards.daily", member: "bob", delta: 40.0) // 135.5

// Top 3 players (descending)
let top3 = try await client.zsetRange("leaderboards.daily", start: 0, stop: 2, reverse: true)

// O(log N) rank & score lookups
let rank  = try await client.zsetRank("leaderboards.daily", member: "bob", reverse: true) // 1
let score = try await client.zsetScore("leaderboards.daily", member: "bob")               // 135.5

// Score-bounded range (great for delayed jobs due at or before now)
let due = try await client.zsetRangeByScore(
    "leaderboards.daily",
    min: 100.0,
    max: 140.0,
    limit: 10,
    reverse: true
)

// Atomic priority-queue pop (lowest or highest score)
let lowest  = try await client.zsetPopMin("leaderboards.daily", count: 1)
let highest = try await client.zsetPopMax("leaderboards.daily", count: 1)
```
</Tab>
<Tab title="Java">
```java title="ZSets.java"
// Add a single member or a batch of [member, score] pairs
client.zsetAdd("leaderboards.daily", "alice", 120.0);
client.zsetAdd("leaderboards.daily", List.of(
        List.of("bob", 95.5),
        List.of("cara", 150.0)
));

// Atomically adjust a member's score
double newScore = client.zsetIncr("leaderboards.daily", "bob", 40.0); // 135.5

// Top 3 players (descending)
List<Object> top3 = client.zsetRange("leaderboards.daily", 0L, 2L, true);

// O(log N) rank & score lookups
Long rank    = client.zsetRank("leaderboards.daily", "bob", true);    // 1
Double score = client.zsetScore("leaderboards.daily", "bob");         // 135.5

// Score-bounded range (great for delayed jobs due at or before now)
List<Object> due = client.zsetRangeByScore("leaderboards.daily", 100.0, 140.0, 10L, true);

// Atomic priority-queue pop (lowest or highest score)
List<Object> lowest  = client.zsetPopMin("leaderboards.daily", 1L);
List<Object> highest = client.zsetPopMax("leaderboards.daily", 1L);
```
</Tab>
<Tab title="C#">
```csharp title="ZSets.cs"
// Add a single member or a batch of (member, score) pairs
await client.ZSetAddAsync("leaderboards.daily", "alice", 120.0);
await client.ZSetAddAsync("leaderboards.daily", [("bob", 95.5), ("cara", 150.0)]);

// Atomically adjust a member's score
var newScore = await client.ZSetIncrAsync("leaderboards.daily", "bob", 40.0); // 135.5

// Top 3 players (descending)
var top3 = await client.ZSetRangeAsync("leaderboards.daily", 0, 2, reverse: true);

// O(log N) rank & score lookups
var rank  = await client.ZSetRankAsync("leaderboards.daily", "bob", reverse: true); // 1
var score = await client.ZSetScoreAsync("leaderboards.daily", "bob");               // 135.5

// Score-bounded range (great for delayed jobs due at or before now)
var due = await client.ZSetRangeByScoreAsync(
    "leaderboards.daily",
    min: 100.0,
    max: 140.0,
    limit: 10,
    reverse: true);

// Atomic priority-queue pop (lowest or highest score)
var lowest  = await client.ZSetPopMinAsync("leaderboards.daily", count: 1);
var highest = await client.ZSetPopMaxAsync("leaderboards.daily", count: 1);
```
</Tab>
<Tab title="PHP">
```php title="zsets.php"
// Add a single member or a batch of [member, score] pairs
$client->zsetAdd('leaderboards.daily', 'alice', 120.0);
$client->zsetAdd('leaderboards.daily', [['bob', 95.5], ['cara', 150.0]]);

// Atomically adjust a member's score
$newScore = $client->zsetIncr('leaderboards.daily', 'bob', 40.0); // 135.5

// Top 3 players (descending)
$top3 = $client->zsetRange('leaderboards.daily', 0, 2, reverse: true);

// O(log N) rank & score lookups
$rank  = $client->zsetRank('leaderboards.daily', 'bob', reverse: true); // 1
$score = $client->zsetScore('leaderboards.daily', 'bob');               // 135.5

// Score-bounded range (great for delayed jobs due at or before now)
$due = $client->zsetRangeByScore(
    'leaderboards.daily',
    min: 100.0,
    max: 140.0,
    limit: 10,
    reverse: true,
);

// Atomic priority-queue pop (lowest or highest score)
$lowest  = $client->zsetPopMin('leaderboards.daily', count: 1);
$highest = $client->zsetPopMax('leaderboards.daily', count: 1);
```
</Tab>
</Tabs>

## Bloom Filters (`bloom`)

Auto-scaling probabilistic membership filters for high-volume deduplication (seen URLs, processed webhook IDs, spam checks). When a layer reaches capacity, Tremula appends a new layer with `2×` capacity and `0.5×` error rate automatically—no manual resizing required.

### False Positives vs. False Negatives

Understanding a Bloom filter's asymmetric guarantee is essential:

- **No false negatives:** If `bloom.exists` returns `false`, the item was **definitely never added**.
- **Possible false positives:** If `bloom.exists` returns `true`, the item was *probably* added—with a small configurable false-positive probability (`error_rate`, default `0.01`, i.e. 1%). Lower `error_rate` values use slightly more memory.
- Items cannot be individually removed or enumerated from a Bloom filter; to start fresh, delete or expire the filter node.

<Tabs sync="lang">
<Tab title="Crystal">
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
</Tab>
<Tab title="Ruby">
```ruby title="bloom.rb"
# Created automatically on first bloom_add (defaults: capacity=1024, error_rate=0.01)
added = client.bloom_add(
  "tenants.acme.seen_emails",
  ["a@x.com", "b@x.com"],
  capacity: 50_000,
  error_rate: 0.001,
)

# Add a single item
client.bloom_add("tenants.acme.seen_emails", "c@x.com")

client.bloom_exists?("tenants.acme.seen_emails", "a@x.com") # => true (probably present)
client.bloom_exists?("tenants.acme.seen_emails", "z@x.com") # => false (definitely absent)

info = client.bloom_info("tenants.acme.seen_emails")
# => {"layers"=>1, "count"=>3, "capacity"=>50000, "bytes"=>...}
```
</Tab>
<Tab title="TypeScript">
```ts title="bloom.ts"
// Created automatically on first bloomAdd (defaults: capacity=1024, errorRate=0.01)
const added = await client.bloomAdd(
  "tenants.acme.seen_emails",
  ["a@x.com", "b@x.com"],
  { capacity: 50_000, errorRate: 0.001 },
);

// Add a single item
await client.bloomAdd("tenants.acme.seen_emails", "c@x.com");

await client.bloomExists("tenants.acme.seen_emails", "a@x.com"); // true (probably present)
await client.bloomExists("tenants.acme.seen_emails", "z@x.com"); // false (definitely absent)

const info = await client.bloomInfo("tenants.acme.seen_emails");
// { layers: 1, count: 3, capacity: 50000, bytes: ... }
```
</Tab>
<Tab title="Rust">
```rust title="bloom.rs"
// Created automatically on first bloom_add (defaults: capacity=1024, error_rate=0.01)
let added = client
    .bloom_add(
        "tenants.acme.seen_emails",
        vec!["a@x.com".into(), "b@x.com".into()],
        Some(50_000),
        Some(0.001),
    )
    .await?;

// Add a single item
client
    .bloom_add("tenants.acme.seen_emails", vec!["c@x.com".into()], None, None)
    .await?;

let seen = client.bloom_exists("tenants.acme.seen_emails", "a@x.com").await?;    // true (probably present)
let missing = client.bloom_exists("tenants.acme.seen_emails", "z@x.com").await?; // false (definitely absent)

let info = client.bloom_info("tenants.acme.seen_emails").await?;
// Some({"layers": 1, "count": 3, "capacity": 50000, "bytes": ...})
```
</Tab>
<Tab title="Python">
```python title="bloom.py"
# Created automatically on first bloom_add (defaults: capacity=1024, error_rate=0.01)
added = client.bloom_add(
    "tenants.acme.seen_emails",
    ["a@x.com", "b@x.com"],
    capacity=50_000,
    error_rate=0.001,
)

# Add a single item
client.bloom_add("tenants.acme.seen_emails", "c@x.com")

client.bloom_exists("tenants.acme.seen_emails", "a@x.com")  # True (probably present)
client.bloom_exists("tenants.acme.seen_emails", "z@x.com")  # False (definitely absent)

info = client.bloom_info("tenants.acme.seen_emails")
# {'layers': 1, 'count': 3, 'capacity': 50000, 'bytes': ...}
```
</Tab>
<Tab title="Swift">
```swift title="bloom.swift"
// Created automatically on first bloomAdd (defaults: capacity=1024, errorRate=0.01)
let added = try await client.bloomAdd(
    "tenants.acme.seen_emails",
    items: ["a@x.com", "b@x.com"],
    capacity: 50_000,
    errorRate: 0.001
)

// Add a single item
try await client.bloomAdd("tenants.acme.seen_emails", item: "c@x.com")

let seen = try await client.bloomExists("tenants.acme.seen_emails", item: "a@x.com")    // true (probably present)
let missing = try await client.bloomExists("tenants.acme.seen_emails", item: "z@x.com") // false (definitely absent)

let info = try await client.bloomInfo("tenants.acme.seen_emails")
// ["layers": 1, "count": 3, "capacity": 50000, "bytes": ...]
```
</Tab>
<Tab title="Java">
```java title="Bloom.java"
// Created automatically on first bloomAdd (defaults: capacity=1024, errorRate=0.01)
long added = client.bloomAdd(
        "tenants.acme.seen_emails",
        List.of("a@x.com", "b@x.com"),
        50_000L,
        0.001
);

// Add a single item
client.bloomAdd("tenants.acme.seen_emails", "c@x.com");

boolean seen    = client.bloomExists("tenants.acme.seen_emails", "a@x.com"); // true (probably present)
boolean missing = client.bloomExists("tenants.acme.seen_emails", "z@x.com"); // false (definitely absent)

Map<String, Object> info = client.bloomInfo("tenants.acme.seen_emails");
// {layers=1, count=3, capacity=50000, bytes=...}
```
</Tab>
<Tab title="C#">
```csharp title="Bloom.cs"
// Created automatically on first BloomAddAsync (defaults: capacity=1024, errorRate=0.01)
var added = await client.BloomAddAsync(
    "tenants.acme.seen_emails",
    ["a@x.com", "b@x.com"],
    capacity: 50_000,
    errorRate: 0.001);

// Add a single item
await client.BloomAddAsync("tenants.acme.seen_emails", "c@x.com");

var seen    = await client.BloomExistsAsync("tenants.acme.seen_emails", "a@x.com"); // true (probably present)
var missing = await client.BloomExistsAsync("tenants.acme.seen_emails", "z@x.com"); // false (definitely absent)

var info = await client.BloomInfoAsync("tenants.acme.seen_emails");
// { "layers": 1, "count": 3, "capacity": 50000, "bytes": ... }
```
</Tab>
<Tab title="PHP">
```php title="bloom.php"
// Created automatically on first bloomAdd (defaults: capacity=1024, errorRate=0.01)
$added = $client->bloomAdd(
    'tenants.acme.seen_emails',
    ['a@x.com', 'b@x.com'],
    capacity: 50_000,
    errorRate: 0.001,
);

// Add a single item
$client->bloomAdd('tenants.acme.seen_emails', 'c@x.com');

$client->bloomExists('tenants.acme.seen_emails', 'a@x.com'); // true (probably present)
$client->bloomExists('tenants.acme.seen_emails', 'z@x.com'); // false (definitely absent)

$info = $client->bloomInfo('tenants.acme.seen_emails');
// ['layers' => 1, 'count' => 3, 'capacity' => 50000, 'bytes' => ...]
```
</Tab>
</Tabs>

## HyperLogLogs (`hll`)

Probabilistic distinct-element counters (`~0.81%` standard error) that stay compact for small cardinalities and cap at **16 KiB** even when counting millions of unique values.

<Tabs sync="lang">
<Tab title="Crystal">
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
</Tab>
<Tab title="Ruby">
```ruby title="hll.rb"
# Track unique visitors per hour under a single ownership root
client.hll_add("analytics.day1.h09", ["u1", "u2", "u3", "u1"])
client.hll_add("analytics.day1.h10", ["u3", "u4", "u5"])

hourly = client.hll_count("analytics.day1.h09") # => 3

# Merge multiple same-slot HLLs into a daily rollup
daily = client.hll_merge("analytics.day1.total", ["analytics.day1.h09", "analytics.day1.h10"])
# => 5
```
</Tab>
<Tab title="TypeScript">
```ts title="hll.ts"
// Track unique visitors per hour under a single ownership root
await client.hllAdd("analytics.day1.h09", ["u1", "u2", "u3", "u1"]);
await client.hllAdd("analytics.day1.h10", ["u3", "u4", "u5"]);

const hourly = await client.hllCount("analytics.day1.h09"); // 3

// Merge multiple same-slot HLLs into a daily rollup
const daily = await client.hllMerge("analytics.day1.total", [
  "analytics.day1.h09",
  "analytics.day1.h10",
]); // 5
```
</Tab>
<Tab title="Rust">
```rust title="hll.rs"
// Track unique visitors per hour under a single ownership root
client
    .hll_add(
        "analytics.day1.h09",
        vec!["u1".into(), "u2".into(), "u3".into(), "u1".into()],
    )
    .await?;
client
    .hll_add("analytics.day1.h10", vec!["u3".into(), "u4".into(), "u5".into()])
    .await?;

let hourly = client.hll_count("analytics.day1.h09").await?; // 3

// Merge multiple same-slot HLLs into a daily rollup
let daily = client
    .hll_merge(
        "analytics.day1.total",
        &["analytics.day1.h09", "analytics.day1.h10"],
    )
    .await?; // 5
```
</Tab>
<Tab title="Python">
```python title="hll.py"
# Track unique visitors per hour under a single ownership root
client.hll_add("analytics.day1.h09", ["u1", "u2", "u3", "u1"])
client.hll_add("analytics.day1.h10", ["u3", "u4", "u5"])

hourly = client.hll_count("analytics.day1.h09")  # 3

# Merge multiple same-slot HLLs into a daily rollup
daily = client.hll_merge(
    "analytics.day1.total",
    ["analytics.day1.h09", "analytics.day1.h10"],
)  # 5
```
</Tab>
<Tab title="Swift">
```swift title="hll.swift"
// Track unique visitors per hour under a single ownership root
try await client.hllAdd("analytics.day1.h09", items: ["u1", "u2", "u3", "u1"])
try await client.hllAdd("analytics.day1.h10", items: ["u3", "u4", "u5"])

let hourly = try await client.hllCount("analytics.day1.h09") // 3

// Merge multiple same-slot HLLs into a daily rollup
let daily = try await client.hllMerge(
    "analytics.day1.total",
    sources: ["analytics.day1.h09", "analytics.day1.h10"]
) // 5
```
</Tab>
<Tab title="Java">
```java title="Hll.java"
// Track unique visitors per hour under a single ownership root
client.hllAdd("analytics.day1.h09", List.of("u1", "u2", "u3", "u1"));
client.hllAdd("analytics.day1.h10", List.of("u3", "u4", "u5"));

long hourly = client.hllCount("analytics.day1.h09"); // 3

// Merge multiple same-slot HLLs into a daily rollup
long daily = client.hllMerge(
        "analytics.day1.total",
        List.of("analytics.day1.h09", "analytics.day1.h10")
); // 5
```
</Tab>
<Tab title="C#">
```csharp title="Hll.cs"
// Track unique visitors per hour under a single ownership root
await client.HllAddAsync("analytics.day1.h09", ["u1", "u2", "u3", "u1"]);
await client.HllAddAsync("analytics.day1.h10", ["u3", "u4", "u5"]);

var hourly = await client.HllCountAsync("analytics.day1.h09"); // 3

// Merge multiple same-slot HLLs into a daily rollup
var daily = await client.HllMergeAsync(
    "analytics.day1.total",
    ["analytics.day1.h09", "analytics.day1.h10"]); // 5
```
</Tab>
<Tab title="PHP">
```php title="hll.php"
// Track unique visitors per hour under a single ownership root
$client->hllAdd('analytics.day1.h09', ['u1', 'u2', 'u3', 'u1']);
$client->hllAdd('analytics.day1.h10', ['u3', 'u4', 'u5']);

$hourly = $client->hllCount('analytics.day1.h09'); // 3

// Merge multiple same-slot HLLs into a daily rollup
$daily = $client->hllMerge('analytics.day1.total', [
    'analytics.day1.h09',
    'analytics.day1.h10',
]); // 5
```
</Tab>
</Tabs>

<Note title="Same-slot requirement for `hll.merge`">
All `sources` and the destination path must map to the same slot (otherwise `hll.merge` returns `CROSSSLOT`). Keep rollup sources under the same ownership root—for example `analytics.day1.*` with `analytics` at depth 2.
</Note>

## Time Series (`ts`)

Sorted `(timestamp_ms, Float64)` buffers with automatic retention trimming (`max_len`, `max_age_ms`) and streaming window aggregations (`avg`, `sum`, `min`, `max`, `count`, `first`, `last`).

Buckets align to exact multiples of `bucket_ms` using integer floor division: `(timestamp_ms // bucket_ms) * bucket_ms`. For example, with `bucket_ms: 60_000` (1 minute), timestamps in `1_700_000_040_000..1_700_000_099_999` fall into bucket `1_700_000_040_000`, and `1_700_000_100_000` starts the next minute bucket:

<Tabs sync="lang">
<Tab title="Crystal">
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
</Tab>
<Tab title="Ruby">
```ruby title="time_series.rb"
# Append numeric samples (timestamp_ms defaults to current UTC ms if omitted)
client.ts_add("metrics.api.latency", 12.4, timestamp_ms: 1_700_000_040_000, max_len: 100_000)
client.ts_add("metrics.api.latency", 18.6, timestamp_ms: 1_700_000_055_000)
client.ts_add("metrics.api.latency", 9.2,  timestamp_ms: 1_700_000_100_000)

# Read latest sample or a time-bounded range
latest = client.ts_latest("metrics.api.latency")
# => [1700000100000, 9.2]

raw = client.ts_range("metrics.api.latency", from_ms: 1_700_000_040_000)

# Downsample into 1-minute (60,000 ms) average buckets
# Bucket 1700000040000 averages (12.4 + 18.6) / 2 = 15.5
# Bucket 1700000100000 averages 9.2
buckets = client.ts_aggregate("metrics.api.latency", "avg", 60_000)
# => [[1700000040000, 15.5], [1700000100000, 9.2]]
```
</Tab>
<Tab title="TypeScript">
```ts title="time_series.ts"
// Append numeric samples (timestampMs defaults to current UTC ms if omitted)
await client.tsAdd("metrics.api.latency", 12.4, { timestampMs: 1_700_000_040_000, maxLen: 100_000 });
await client.tsAdd("metrics.api.latency", 18.6, { timestampMs: 1_700_000_055_000 });
await client.tsAdd("metrics.api.latency", 9.2,  { timestampMs: 1_700_000_100_000 });

// Read latest sample or a time-bounded range
const latest = await client.tsLatest("metrics.api.latency");
// [1700000100000, 9.2]

const raw = await client.tsRange("metrics.api.latency", { fromMs: 1_700_000_040_000 });

// Downsample into 1-minute (60,000 ms) average buckets
// Bucket 1700000040000 averages (12.4 + 18.6) / 2 = 15.5
// Bucket 1700000100000 averages 9.2
const buckets = await client.tsAggregate("metrics.api.latency", 60_000, { agg: "avg" });
// [[1700000040000, 15.5], [1700000100000, 9.2]]
```
</Tab>
<Tab title="Rust">
```rust title="time_series.rs"
use tremula::TsAddOptions;

// Append numeric samples (timestamp_ms defaults to current UTC ms if omitted)
client
    .ts_add(
        "metrics.api.latency",
        12.4,
        TsAddOptions::new()
            .timestamp_ms(1_700_000_040_000)
            .max_len(100_000),
    )
    .await?;
client
    .ts_add(
        "metrics.api.latency",
        18.6,
        TsAddOptions::new().timestamp_ms(1_700_000_055_000),
    )
    .await?;
client
    .ts_add(
        "metrics.api.latency",
        9.2,
        TsAddOptions::new().timestamp_ms(1_700_000_100_000),
    )
    .await?;

// Read latest sample or a time-bounded range
let latest = client.ts_latest("metrics.api.latency").await?;
// Some([1700000100000, 9.2])

let raw = client
    .ts_range("metrics.api.latency", Some(1_700_000_040_000), None)
    .await?;

// Downsample into 1-minute (60,000 ms) average buckets
// Bucket 1700000040000 averages (12.4 + 18.6) / 2 = 15.5
// Bucket 1700000100000 averages 9.2
let buckets = client
    .ts_aggregate("metrics.api.latency", "avg", 60_000, None, None)
    .await?;
```
</Tab>
<Tab title="Python">
```python title="time_series.py"
# Append numeric samples (timestamp_ms defaults to current UTC ms if omitted)
client.ts_add("metrics.api.latency", 12.4, timestamp_ms=1_700_000_040_000, max_len=100_000)
client.ts_add("metrics.api.latency", 18.6, timestamp_ms=1_700_000_055_000)
client.ts_add("metrics.api.latency", 9.2,  timestamp_ms=1_700_000_100_000)

# Read latest sample or a time-bounded range
latest = client.ts_latest("metrics.api.latency")
# [1700000100000, 9.2]

raw = client.ts_range("metrics.api.latency", from_ms=1_700_000_040_000)

# Downsample into 1-minute (60,000 ms) average buckets
# Bucket 1700000040000 averages (12.4 + 18.6) / 2 = 15.5
# Bucket 1700000100000 averages 9.2
buckets = client.ts_aggregate("metrics.api.latency", "avg", 60_000)
# [[1700000040000, 15.5], [1700000100000, 9.2]]
```
</Tab>
<Tab title="Swift">
```swift title="time_series.swift"
// Append numeric samples (timestampMs defaults to current UTC ms if omitted)
try await client.tsAdd("metrics.api.latency", value: 12.4, timestampMs: 1_700_000_040_000, maxLen: 100_000)
try await client.tsAdd("metrics.api.latency", value: 18.6, timestampMs: 1_700_000_055_000)
try await client.tsAdd("metrics.api.latency", value: 9.2,  timestampMs: 1_700_000_100_000)

// Read latest sample or a time-bounded range
let latest = try await client.tsLatest("metrics.api.latency")
// [1700000100000, 9.2]

let raw = try await client.tsRange("metrics.api.latency", fromMs: 1_700_000_040_000)

// Downsample into 1-minute (60,000 ms) average buckets
// Bucket 1700000040000 averages (12.4 + 18.6) / 2 = 15.5
// Bucket 1700000100000 averages 9.2
let buckets = try await client.tsAggregate("metrics.api.latency", agg: "avg", bucketMs: 60_000)
// [[1700000040000, 15.5], [1700000100000, 9.2]]
```
</Tab>
<Tab title="Java">
```java title="TimeSeries.java"
// Append numeric samples (timestampMs defaults to current UTC ms if omitted)
client.tsAdd("metrics.api.latency", 12.4, 1_700_000_040_000L, 100_000L, null);
client.tsAdd("metrics.api.latency", 18.6, 1_700_000_055_000L, null, null);
client.tsAdd("metrics.api.latency", 9.2,  1_700_000_100_000L, null, null);

// Read latest sample or a time-bounded range
List<Object> latest = client.tsLatest("metrics.api.latency");
// [1700000100000, 9.2]

List<Object> raw = client.tsRange("metrics.api.latency", 1_700_000_040_000L, null);

// Downsample into 1-minute (60,000 ms) average buckets
// Bucket 1700000040000 averages (12.4 + 18.6) / 2 = 15.5
// Bucket 1700000100000 averages 9.2
List<Object> buckets = client.tsAggregate("metrics.api.latency", "avg", 60_000L);
// [[1700000040000, 15.5], [1700000100000, 9.2]]
```
</Tab>
<Tab title="C#">
```csharp title="TimeSeries.cs"
// Append numeric samples (timestampMs defaults to current UTC ms if omitted)
await client.TsAddAsync("metrics.api.latency", 12.4, timestampMs: 1_700_000_040_000, maxLen: 100_000);
await client.TsAddAsync("metrics.api.latency", 18.6, timestampMs: 1_700_000_055_000);
await client.TsAddAsync("metrics.api.latency", 9.2,  timestampMs: 1_700_000_100_000);

// Read latest sample or a time-bounded range
var latest = await client.TsLatestAsync("metrics.api.latency");
// [1700000100000, 9.2]

var raw = await client.TsRangeAsync("metrics.api.latency", fromMs: 1_700_000_040_000);

// Downsample into 1-minute (60,000 ms) average buckets
// Bucket 1700000040000 averages (12.4 + 18.6) / 2 = 15.5
// Bucket 1700000100000 averages 9.2
var buckets = await client.TsAggregateAsync("metrics.api.latency", "avg", bucketMs: 60_000);
// [[1700000040000, 15.5], [1700000100000, 9.2]]
```
</Tab>
<Tab title="PHP">
```php title="time_series.php"
// Append numeric samples (timestampMs defaults to current UTC ms if omitted)
$client->tsAdd('metrics.api.latency', 12.4, timestampMs: 1_700_000_040_000, maxLen: 100_000);
$client->tsAdd('metrics.api.latency', 18.6, timestampMs: 1_700_000_055_000);
$client->tsAdd('metrics.api.latency', 9.2,  timestampMs: 1_700_000_100_000);

// Read latest sample or a time-bounded range
$latest = $client->tsLatest('metrics.api.latency');
// [1700000100000, 9.2]

$raw = $client->tsRange('metrics.api.latency', fromMs: 1_700_000_040_000);

// Downsample into 1-minute (60,000 ms) average buckets
// Bucket 1700000040000 averages (12.4 + 18.6) / 2 = 15.5
// Bucket 1700000100000 averages 9.2
$buckets = $client->tsAggregate('metrics.api.latency', 'avg', bucketMs: 60_000);
// [[1700000040000, 15.5], [1700000100000, 9.2]]
```
</Tab>
</Tabs>

## Bitmaps (on `bytes`)

Bit-level operations (`bit.set`, `bit.get`, `bit.count`, `bit.op`) run directly on standard `bytes` nodes (MSB-first within each byte, growing automatically up to 64 MiB / 536,870,912 bits).

<Tabs sync="lang">
<Tab title="Crystal">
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
</Tab>
<Tab title="Ruby">
```ruby title="bitmaps.rb"
# Track active user IDs as bit offsets
prev = client.bit_set("active.2026_12_28", 42, 1) # => 0 (previous bit)
client.bit_set("active.2026_12_28", 99, 1)
client.bit_set("active.2026_12_29", 42, 1)

client.bit_get("active.2026_12_28", 42)           # => 1
client.bit_count("active.2026_12_28")             # => 2

# Same-slot bitwise AND/OR/XOR/NOT across bitmaps
bytes_len = client.bit_op("active.both_days", "and", ["active.2026_12_28", "active.2026_12_29"])
retained  = client.bit_count("active.both_days")  # => 1
```
</Tab>
<Tab title="TypeScript">
```ts title="bitmaps.ts"
// Track active user IDs as bit offsets
const prev = await client.bitSet("active.2026_12_28", 42, 1); // 0 (previous bit)
await client.bitSet("active.2026_12_28", 99, 1);
await client.bitSet("active.2026_12_29", 42, 1);

await client.bitGet("active.2026_12_28", 42);                 // 1
await client.bitCount("active.2026_12_28");                   // 2

// Same-slot bitwise AND/OR/XOR/NOT across bitmaps
const bytesLen = await client.bitOp("active.both_days", "and", [
  "active.2026_12_28",
  "active.2026_12_29",
]);
const retained = await client.bitCount("active.both_days");   // 1
```
</Tab>
<Tab title="Rust">
```rust title="bitmaps.rs"
// Track active user IDs as bit offsets
let prev = client.bit_set("active.2026_12_28", 42, 1).await?; // 0 (previous bit)
client.bit_set("active.2026_12_28", 99, 1).await?;
client.bit_set("active.2026_12_29", 42, 1).await?;

let bit = client.bit_get("active.2026_12_28", 42).await?;               // 1
let active = client.bit_count("active.2026_12_28", None, None).await?;  // 2

// Same-slot bitwise AND/OR/XOR/NOT across bitmaps
let bytes_len = client
    .bit_op(
        "active.both_days",
        "and",
        &["active.2026_12_28", "active.2026_12_29"],
    )
    .await?;
let retained = client.bit_count("active.both_days", None, None).await?; // 1
```
</Tab>
<Tab title="Python">
```python title="bitmaps.py"
# Track active user IDs as bit offsets
prev = client.bit_set("active.2026_12_28", 42, 1)  # 0 (previous bit)
client.bit_set("active.2026_12_28", 99, 1)
client.bit_set("active.2026_12_29", 42, 1)

client.bit_get("active.2026_12_28", 42)            # 1
client.bit_count("active.2026_12_28")              # 2

# Same-slot bitwise AND/OR/XOR/NOT across bitmaps
bytes_len = client.bit_op(
    "active.both_days",
    "and",
    ["active.2026_12_28", "active.2026_12_29"],
)
retained = client.bit_count("active.both_days")    # 1
```
</Tab>
<Tab title="Swift">
```swift title="bitmaps.swift"
// Track active user IDs as bit offsets
let prev = try await client.bitSet("active.2026_12_28", offset: 42, value: 1) // 0 (previous bit)
try await client.bitSet("active.2026_12_28", offset: 99, value: 1)
try await client.bitSet("active.2026_12_29", offset: 42, value: 1)

let bit    = try await client.bitGet("active.2026_12_28", offset: 42) // 1
let active = try await client.bitCount("active.2026_12_28")           // 2

// Same-slot bitwise AND/OR/XOR/NOT across bitmaps
let bytesLen = try await client.bitOp(
    "active.both_days",
    op: "and",
    sources: ["active.2026_12_28", "active.2026_12_29"]
)
let retained = try await client.bitCount("active.both_days")          // 1
```
</Tab>
<Tab title="Java">
```java title="Bitmaps.java"
// Track active user IDs as bit offsets
long prev = client.bitSet("active.2026_12_28", 42L, 1L); // 0 (previous bit)
client.bitSet("active.2026_12_28", 99L, 1L);
client.bitSet("active.2026_12_29", 42L, 1L);

long bit    = client.bitGet("active.2026_12_28", 42L);   // 1
long active = client.bitCount("active.2026_12_28");      // 2

// Same-slot bitwise AND/OR/XOR/NOT across bitmaps
long bytesLen = client.bitOp(
        "active.both_days",
        "and",
        List.of("active.2026_12_28", "active.2026_12_29")
);
long retained = client.bitCount("active.both_days");     // 1
```
</Tab>
<Tab title="C#">
```csharp title="Bitmaps.cs"
// Track active user IDs as bit offsets
var prev = await client.BitSetAsync("active.2026_12_28", offset: 42, value: 1); // 0 (previous bit)
await client.BitSetAsync("active.2026_12_28", offset: 99, value: 1);
await client.BitSetAsync("active.2026_12_29", offset: 42, value: 1);

var bit    = await client.BitGetAsync("active.2026_12_28", offset: 42);         // 1
var active = await client.BitCountAsync("active.2026_12_28");                   // 2

// Same-slot bitwise AND/OR/XOR/NOT across bitmaps
var bytesLen = await client.BitOpAsync(
    "active.both_days",
    "and",
    ["active.2026_12_28", "active.2026_12_29"]);
var retained = await client.BitCountAsync("active.both_days");                  // 1
```
</Tab>
<Tab title="PHP">
```php title="bitmaps.php"
// Track active user IDs as bit offsets
$prev = $client->bitSet('active.2026_12_28', 42, 1); // 0 (previous bit)
$client->bitSet('active.2026_12_28', 99, 1);
$client->bitSet('active.2026_12_29', 42, 1);

$client->bitGet('active.2026_12_28', 42);           // 1
$client->bitCount('active.2026_12_28');             // 2

// Same-slot bitwise AND/OR/XOR/NOT across bitmaps
$bytesLen = $client->bitOp('active.both_days', 'and', [
    'active.2026_12_28',
    'active.2026_12_29',
]);
$retained = $client->bitCount('active.both_days');  // 1
```
</Tab>
</Tabs>

## Related Guides

- [Choosing a Data Type](/guides/choosing-a-data-type/)
- [Streams & Consumer Groups](/guides/streams/)
- [Command Reference](/reference/commands/)
