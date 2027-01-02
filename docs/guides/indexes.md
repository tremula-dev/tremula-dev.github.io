---
title: Secondary Indexes
description: Opt-in equality secondary indexes on nested fields, comparing index.query against path filter queries, memory and write overhead, and cluster behavior.
---

By default, Tremula addresses data by path (`sessions.s42.user.email`). When you need to look up entities in reverse—for example, finding every active session belonging to `"ada@example.com"`—you can either scan with a path filter query or create an opt-in **equality secondary index**.

## Secondary Indexes vs. Path Filter Queries

| Dimension | Path Filter Query (`[?(@.field == ...)]`) | Secondary Index (`index.create` / `index.query`) |
|---|---|---|
| **Lookup complexity** | Scans every child under the prefix (`O(N)` nodes visited; capped at 50,000 nodes). | Direct hash lookup per slot (`O(matches)`). |
| **Query expressiveness** | Full boolean expressions (`<`, `>`, `!=`, `&&`, `||`, slices, projections). | Exact **equality** on one nested field path (e.g. `user.email`). |
| **Write & memory overhead** | Zero extra memory or write cost. | Maintains an inverted map of `field_value -> entity_paths` on every write, delete, and expiry under the indexed prefix. |
| **Works across slots?** | Yes (scatters across slots when above ownership roots). | Yes (manifest-synced; every node indexes its own slots and `index.query` scatters automatically). |
| **Best for** | Small lists/subtrees (e.g. items inside one cart) or rich range/boolean filters. | Large namespaces (thousands–millions of sessions, users, orders) queried frequently by exact foreign key (`email`, `user_id`, `tenant_id`, `status`). |

## Creating, Querying & Dropping an Index

An index targets all **direct children** of a `prefix` (such as `sessions.s1`, `sessions.s2`, ...) and indexes the value found at a relative `field` path beneath each child (such as `user.email`):

<Tabs sync="lang">
<Tab title="Crystal">
```crystal title="secondary_index.cr"
# 1. Create the index (automatically backfills existing entities under `sessions`)
client.index_create(
  name: "sessions_by_email",
  prefix: "sessions",
  field: "user.email",
)

# 2. Normal writes and updates maintain the index automatically
client.set("sessions.s1", {"user" => {"email" => "ada@example.com", "name" => "Ada"}})
client.set("sessions.s2", {"user" => {"email" => "ada@example.com", "name" => "Ada (mobile)"}})
client.set("sessions.s3", {"user" => {"email" => "grace@example.com", "name" => "Grace"}})

# 3. Query matching entity paths
paths = client.index_query("sessions_by_email", "ada@example.com")
# => ["sessions.s1", "sessions.s2"]

# 4. Or fetch matching paths AND their current entity values in one round trip
entities = client.index_query(
  "sessions_by_email",
  "ada@example.com",
  include_values: true,
)
# => {"sessions.s1" => {"user" => ...}, "sessions.s2" => {"user" => ...}}

# 5. Inspect existing indexes or drop one when no longer needed
indexes = client.index_list
puts indexes
client.index_drop("sessions_by_email")
```
</Tab>
<Tab title="Ruby">
```ruby title="secondary_index.rb"
# 1. Create the index (automatically backfills existing entities under `sessions`)
client.index_create("sessions_by_email", "sessions", "user.email")

# 2. Normal writes and updates maintain the index automatically
client.set("sessions.s1", { "user" => { "email" => "ada@example.com", "name" => "Ada" } })
client.set("sessions.s2", { "user" => { "email" => "ada@example.com", "name" => "Ada (mobile)" } })
client.set("sessions.s3", { "user" => { "email" => "grace@example.com", "name" => "Grace" } })

# 3. Query matching entity paths
paths = client.index_query("sessions_by_email", "ada@example.com")
# => ["sessions.s1", "sessions.s2"]

# 4. Or fetch matching paths AND their current entity values in one round trip
entities = client.index_query(
  "sessions_by_email",
  "ada@example.com",
  include_values: true
)
# => { "sessions.s1" => { "user" => ... }, "sessions.s2" => { "user" => ... } }

# 5. Inspect existing indexes or drop one when no longer needed
indexes = client.index_list
p indexes
client.index_drop("sessions_by_email")
```
</Tab>
<Tab title="TypeScript">
```ts title="secondary_index.ts"
// 1. Create the index (automatically backfills existing entities under `sessions`)
await client.indexCreate("sessions_by_email", "sessions", "user.email");

// 2. Normal writes and updates maintain the index automatically
await client.set("sessions.s1", { user: { email: "ada@example.com", name: "Ada" } });
await client.set("sessions.s2", { user: { email: "ada@example.com", name: "Ada (mobile)" } });
await client.set("sessions.s3", { user: { email: "grace@example.com", name: "Grace" } });

// 3. Query matching entity paths
const paths = await client.indexQuery("sessions_by_email", "ada@example.com");
// => ["sessions.s1", "sessions.s2"]

// 4. Or fetch matching paths AND their current entity values in one round trip
const entities = await client.indexQuery("sessions_by_email", "ada@example.com", {
  includeValues: true,
});
// => { "sessions.s1": { user: ... }, "sessions.s2": { user: ... } }

// 5. Inspect existing indexes or drop one when no longer needed
const indexes = await client.indexList();
console.log(indexes);
await client.indexDrop("sessions_by_email");
```
</Tab>
<Tab title="Rust">
```rust title="secondary_index.rs"
// 1. Create the index (automatically backfills existing entities under `sessions`)
client
    .index_create("sessions_by_email", "sessions", "user.email")
    .await?;

// 2. Normal writes and updates maintain the index automatically
client
    .set(
        "sessions.s1",
        tremula_map! { "user" => tremula_map! { "email" => "ada@example.com", "name" => "Ada" } },
    )
    .await?;
client
    .set(
        "sessions.s2",
        tremula_map! { "user" => tremula_map! { "email" => "ada@example.com", "name" => "Ada (mobile)" } },
    )
    .await?;
client
    .set(
        "sessions.s3",
        tremula_map! { "user" => tremula_map! { "email" => "grace@example.com", "name" => "Grace" } },
    )
    .await?;

// 3. Query matching entity paths
let paths = client
    .index_query("sessions_by_email", "ada@example.com", false)
    .await?;
// => ["sessions.s1", "sessions.s2"]

// 4. Or fetch matching paths AND their current entity values in one round trip
let entities = client
    .index_query("sessions_by_email", "ada@example.com", true)
    .await?;
// => {"sessions.s1": {"user": ...}, "sessions.s2": {"user": ...}}

// 5. Inspect existing indexes or drop one when no longer needed
let indexes = client.index_list().await?;
println!("{indexes:?}");
client.index_drop("sessions_by_email").await?;
```
</Tab>
<Tab title="Python">
```python title="secondary_index.py"
# 1. Create the index (automatically backfills existing entities under `sessions`)
client.index_create(
    name="sessions_by_email",
    prefix="sessions",
    field="user.email",
)

# 2. Normal writes and updates maintain the index automatically
client.set("sessions.s1", {"user": {"email": "ada@example.com", "name": "Ada"}})
client.set("sessions.s2", {"user": {"email": "ada@example.com", "name": "Ada (mobile)"}})
client.set("sessions.s3", {"user": {"email": "grace@example.com", "name": "Grace"}})

# 3. Query matching entity paths
paths = client.index_query("sessions_by_email", "ada@example.com")
# => ["sessions.s1", "sessions.s2"]

# 4. Or fetch matching paths AND their current entity values in one round trip
entities = client.index_query(
    "sessions_by_email",
    "ada@example.com",
    include_values=True,
)
# => {"sessions.s1": {"user": ...}, "sessions.s2": {"user": ...}}

# 5. Inspect existing indexes or drop one when no longer needed
indexes = client.index_list()
print(indexes)
client.index_drop("sessions_by_email")
```
</Tab>
<Tab title="Swift">
```swift title="secondary_index.swift"
// 1. Create the index (automatically backfills existing entities under `sessions`)
try await client.indexCreate(
    name: "sessions_by_email",
    prefix: "sessions",
    field: "user.email"
)

// 2. Normal writes and updates maintain the index automatically
try await client.set("sessions.s1", value: ["user": ["email": "ada@example.com", "name": "Ada"]])
try await client.set("sessions.s2", value: ["user": ["email": "ada@example.com", "name": "Ada (mobile)"]])
try await client.set("sessions.s3", value: ["user": ["email": "grace@example.com", "name": "Grace"]])

// 3. Query matching entity paths
let paths = try await client.indexQuery(name: "sessions_by_email", value: "ada@example.com")
// => ["sessions.s1", "sessions.s2"]

// 4. Or fetch matching paths AND their current entity values in one round trip
let entities = try await client.indexQuery(
    name: "sessions_by_email",
    value: "ada@example.com",
    includeValues: true
)
// => ["sessions.s1": ["user": ...], "sessions.s2": ["user": ...]]

// 5. Inspect existing indexes or drop one when no longer needed
let indexes = try await client.indexList()
print(indexes)
try await client.indexDrop(name: "sessions_by_email")
```
</Tab>
<Tab title="Java">
```java title="SecondaryIndex.java"
// 1. Create the index (automatically backfills existing entities under `sessions`)
client.indexCreate("sessions_by_email", "sessions", "user.email");

// 2. Normal writes and updates maintain the index automatically
client.set("sessions.s1", Map.of("user", Map.of("email", "ada@example.com", "name", "Ada")));
client.set("sessions.s2", Map.of("user", Map.of("email", "ada@example.com", "name", "Ada (mobile)")));
client.set("sessions.s3", Map.of("user", Map.of("email", "grace@example.com", "name", "Grace")));

// 3. Query matching entity paths
Object paths = client.indexQuery("sessions_by_email", "ada@example.com");
// => [sessions.s1, sessions.s2]

// 4. Or fetch matching paths AND their current entity values in one round trip
Object entities = client.indexQuery("sessions_by_email", "ada@example.com", true);
// => {sessions.s1={user=...}, sessions.s2={user=...}}

// 5. Inspect existing indexes or drop one when no longer needed
List<Object> indexes = client.indexList();
System.out.println(indexes);
client.indexDrop("sessions_by_email");
```
</Tab>
<Tab title="C#">
```csharp title="SecondaryIndex.cs"
// 1. Create the index (automatically backfills existing entities under `sessions`)
await client.IndexCreateAsync("sessions_by_email", "sessions", "user.email");

// 2. Normal writes and updates maintain the index automatically
await client.SetAsync("sessions.s1", new Dictionary<string, object?>
{
    ["user"] = new Dictionary<string, object?> { ["email"] = "ada@example.com", ["name"] = "Ada" },
});
await client.SetAsync("sessions.s2", new Dictionary<string, object?>
{
    ["user"] = new Dictionary<string, object?> { ["email"] = "ada@example.com", ["name"] = "Ada (mobile)" },
});
await client.SetAsync("sessions.s3", new Dictionary<string, object?>
{
    ["user"] = new Dictionary<string, object?> { ["email"] = "grace@example.com", ["name"] = "Grace" },
});

// 3. Query matching entity paths
var paths = await client.IndexQueryAsync("sessions_by_email", "ada@example.com");
// => ["sessions.s1", "sessions.s2"]

// 4. Or fetch matching paths AND their current entity values in one round trip
var entities = await client.IndexQueryAsync(
    "sessions_by_email",
    "ada@example.com",
    includeValues: true);
// => { ["sessions.s1"] = { ["user"] = ... }, ["sessions.s2"] = { ["user"] = ... } }

// 5. Inspect existing indexes or drop one when no longer needed
var indexes = await client.IndexListAsync();
Console.WriteLine(indexes.Count);
await client.IndexDropAsync("sessions_by_email");
```
</Tab>
<Tab title="PHP">
```php title="secondary_index.php"
// 1. Create the index (automatically backfills existing entities under `sessions`)
$client->indexCreate('sessions_by_email', 'sessions', 'user.email');

// 2. Normal writes and updates maintain the index automatically
$client->set('sessions.s1', ['user' => ['email' => 'ada@example.com', 'name' => 'Ada']]);
$client->set('sessions.s2', ['user' => ['email' => 'ada@example.com', 'name' => 'Ada (mobile)']]);
$client->set('sessions.s3', ['user' => ['email' => 'grace@example.com', 'name' => 'Grace']]);

// 3. Query matching entity paths
$paths = $client->indexQuery('sessions_by_email', 'ada@example.com');
// => ['sessions.s1', 'sessions.s2']

// 4. Or fetch matching paths AND their current entity values in one round trip
$entities = $client->indexQuery('sessions_by_email', 'ada@example.com', includeValues: true);
// => ['sessions.s1' => ['user' => ...], 'sessions.s2' => ['user' => ...]]

// 5. Inspect existing indexes or drop one when no longer needed
$indexes = $client->indexList();
print_r($indexes);
$client->indexDrop('sessions_by_email');
```
</Tab>
</Tabs>

## Lifecycle, Expiration & Cluster Behavior

- **Automatic backfill & maintenance:** `index.create` scans existing nodes under `prefix` immediately. Subsequent `set`, `merge`, `del`, `batch` rollbacks, and child updates (like `set("sessions.s1.user.email", "new@example.com")`) keep the index synchronized.
- **Expiration handling:** Candidate entries are checked against expirations lazily on every `index.query` (so expired sessions are never returned) and cleaned up permanently during background expiry sweeps.
- **Cluster consistency:** Index definitions are stored in the cluster **manifest**, so every node automatically builds and maintains the index partition for the slots it owns. `index.query` scatters across all slots and combines the results.
- **Permissions:** `index.create` and `index.drop` require Admin (`a`) permission when ACLs are enabled; `index.list` and `index.query` require Read (`r`) permission.
- **Overhead guidance:** Each indexed entity adds a small entry per indexed field value and triggers an index check on writes under `prefix`. Keep indexes focused on high-selectivity lookup fields you query often, and drop unused indexes with `index.drop`.

## Next Steps

- Learn about filter queries for small subtrees in [Paths & Queries](/guides/queries/).
- See exact ACL rules and return shapes in the [Command Reference](/reference/commands/#secondary-indexes).
