---
title: Paths & Queries
description: Navigate and query Tremula's tree with concrete paths, wildcards, slices, filters, multi-field projections, recursive descent, and safe parameterized queries.
---

Tremula's path syntax is powered by the [`pathological`](https://github.com/Qard/pathological) query engine. Every write uses a **concrete path** pointing to one node, while read commands (`get`, `get_meta`, `exists`, `pttl`, `memory.usage`, and `live_query`) also accept rich **query expressions** to filter, slice, and reshape nested data directly on the server.

## Concrete Paths

Concrete paths navigate directly to a single node:

- `.` refers to the global root.
- Map keys match `[A-Za-z0-9_-]+` and are separated by `.` (so UUIDs, slugs, and numeric IDs work directly):
  - `sessions.550e8400-e29b-41d4-a716-446655440000.cart`
  - `sessions.s1.user.name`
- List indices use 0-based or negative integers in brackets:
  - `sessions.s1.cart[0].sku`
  - `sessions.s1.cart[-1]` *(last item)*
- Maximum path depth is **128 segments**.

## Seeded Example Used Throughout This Guide

Every query below runs against this single seeded session document:

<Tabs sync="lang">
<Tab title="Crystal">
```crystal title="seed_cart.cr"
client.set(
  "sessions.s1",
  {
    "user" => {
      "name"    => "Ada",
      "email"   => "ada@example.com",
      "address" => {"city" => "Toronto", "country" => "CA"},
    },
    "views" => 12_i64,
    "prefs" => {"theme" => "dark", "lang" => "en"},
    "cart"  => [
      {"sku" => "book-1", "qty" => 1_i64, "price" => 15_i64, "active" => true},
      {"sku" => "pen-9",  "qty" => 3_i64, "price" => 4_i64,  "active" => true},
      {"sku" => "mug-4",  "qty" => 2_i64, "price" => 12_i64, "active" => false},
    ],
  },
)
```
</Tab>
<Tab title="Ruby">
```ruby title="seed_cart.rb"
client.set(
  "sessions.s1",
  {
    "user" => {
      "name" => "Ada",
      "email" => "ada@example.com",
      "address" => { "city" => "Toronto", "country" => "CA" }
    },
    "views" => 12,
    "prefs" => { "theme" => "dark", "lang" => "en" },
    "cart" => [
      { "sku" => "book-1", "qty" => 1, "price" => 15, "active" => true },
      { "sku" => "pen-9",  "qty" => 3, "price" => 4,  "active" => true },
      { "sku" => "mug-4",  "qty" => 2, "price" => 12, "active" => false }
    ]
  }
)
```
</Tab>
<Tab title="TypeScript">
```ts title="seed_cart.ts"
await client.set("sessions.s1", {
  user: {
    name: "Ada",
    email: "ada@example.com",
    address: { city: "Toronto", country: "CA" },
  },
  views: 12,
  prefs: { theme: "dark", lang: "en" },
  cart: [
    { sku: "book-1", qty: 1, price: 15, active: true },
    { sku: "pen-9",  qty: 3, price: 4,  active: true },
    { sku: "mug-4",  qty: 2, price: 12, active: false },
  ],
});
```
</Tab>
<Tab title="Rust">
```rust title="seed_cart.rs"
client
    .set(
        "sessions.s1",
        tremula_map! {
            "user" => tremula_map! {
                "name" => "Ada",
                "email" => "ada@example.com",
                "address" => tremula_map! { "city" => "Toronto", "country" => "CA" },
            },
            "views" => 12,
            "prefs" => tremula_map! { "theme" => "dark", "lang" => "en" },
            "cart" => vec![
                Value::from(tremula_map! { "sku" => "book-1", "qty" => 1, "price" => 15, "active" => true }),
                Value::from(tremula_map! { "sku" => "pen-9",  "qty" => 3, "price" => 4,  "active" => true }),
                Value::from(tremula_map! { "sku" => "mug-4",  "qty" => 2, "price" => 12, "active" => false }),
            ],
        },
    )
    .await?;
```
</Tab>
<Tab title="Python">
```python title="seed_cart.py"
client.set(
    "sessions.s1",
    {
        "user": {
            "name": "Ada",
            "email": "ada@example.com",
            "address": {"city": "Toronto", "country": "CA"},
        },
        "views": 12,
        "prefs": {"theme": "dark", "lang": "en"},
        "cart": [
            {"sku": "book-1", "qty": 1, "price": 15, "active": True},
            {"sku": "pen-9",  "qty": 3, "price": 4,  "active": True},
            {"sku": "mug-4",  "qty": 2, "price": 12, "active": False},
        ],
    },
)
```
</Tab>
<Tab title="Swift">
```swift title="seed_cart.swift"
try await client.set("sessions.s1", value: [
    "user": [
        "name": "Ada",
        "email": "ada@example.com",
        "address": ["city": "Toronto", "country": "CA"],
    ],
    "views": 12,
    "prefs": ["theme": "dark", "lang": "en"],
    "cart": [
        ["sku": "book-1", "qty": 1, "price": 15, "active": true],
        ["sku": "pen-9",  "qty": 3, "price": 4,  "active": true],
        ["sku": "mug-4",  "qty": 2, "price": 12, "active": false],
    ],
])
```
</Tab>
<Tab title="Java">
```java title="SeedCart.java"
client.set(
    "sessions.s1",
    Map.of(
        "user", Map.of(
            "name", "Ada",
            "email", "ada@example.com",
            "address", Map.of("city", "Toronto", "country", "CA")
        ),
        "views", 12L,
        "prefs", Map.of("theme", "dark", "lang", "en"),
        "cart", List.of(
            Map.of("sku", "book-1", "qty", 1L, "price", 15L, "active", true),
            Map.of("sku", "pen-9",  "qty", 3L, "price", 4L,  "active", true),
            Map.of("sku", "mug-4",  "qty", 2L, "price", 12L, "active", false)
        )
    )
);
```
</Tab>
<Tab title="C#">
```csharp title="SeedCart.cs"
await client.SetAsync("sessions.s1", new Dictionary<string, object?>
{
    ["user"] = new Dictionary<string, object?>
    {
        ["name"] = "Ada",
        ["email"] = "ada@example.com",
        ["address"] = new Dictionary<string, object?>
        {
            ["city"] = "Toronto",
            ["country"] = "CA",
        },
    },
    ["views"] = 12L,
    ["prefs"] = new Dictionary<string, object?> { ["theme"] = "dark", ["lang"] = "en" },
    ["cart"] = new List<object?>
    {
        new Dictionary<string, object?> { ["sku"] = "book-1", ["qty"] = 1L, ["price"] = 15L, ["active"] = true },
        new Dictionary<string, object?> { ["sku"] = "pen-9",  ["qty"] = 3L, ["price"] = 4L,  ["active"] = true },
        new Dictionary<string, object?> { ["sku"] = "mug-4",  ["qty"] = 2L, ["price"] = 12L, ["active"] = false },
    },
});
```
</Tab>
<Tab title="PHP">
```php title="seed_cart.php"
$client->set('sessions.s1', [
    'user' => [
        'name' => 'Ada',
        'email' => 'ada@example.com',
        'address' => ['city' => 'Toronto', 'country' => 'CA'],
    ],
    'views' => 12,
    'prefs' => ['theme' => 'dark', 'lang' => 'en'],
    'cart' => [
        ['sku' => 'book-1', 'qty' => 1, 'price' => 15, 'active' => true],
        ['sku' => 'pen-9',  'qty' => 3, 'price' => 4,  'active' => true],
        ['sku' => 'mug-4',  'qty' => 2, 'price' => 12, 'active' => false],
    ],
]);
```
</Tab>
</Tabs>

## Query Expressions with Inputs & Expected Outputs

| Construct | Query Path | Output Against Seeded Session |
|---|---|---|
| **Concrete lookup** | `sessions.s1.user.name` | `"Ada"` |
| **List index** | `sessions.s1.cart[1].sku` | `"pen-9"` |
| **Wildcard (`*`)** | `sessions.s1.cart[*].sku` | `["book-1", "pen-9", "mug-4"]` |
| **Map wildcard** | `sessions.s1.prefs.*` | `["dark", "en"]` *(map values)* |
| **List slice** | `sessions.s1.cart[0:2].sku` | `["book-1", "pen-9"]` |
| **Negative slice** | `sessions.s1.cart[-2:].sku` | `["pen-9", "mug-4"]` |
| **Filter expression** | `sessions.s1.cart[?(@.qty > 1 && @.active)].sku` | `["pen-9"]` |
| **Multi-field projection** | `sessions.s1.{name: user.name, city: user.address.city, views}` | `{"name" => "Ada", "city" => "Toronto", "views" => 12}` |
| **Recursive descent (`..`)** | `sessions.s1..email` | `["ada@example.com"]` |

### Running Each Query

<Tabs sync="lang">
<Tab title="Crystal">
```crystal title="run_queries.cr"
# 1. Wildcard: collect all SKUs in the cart
all_skus = client.get("sessions.s1.cart[*].sku")
# => ["book-1", "pen-9", "mug-4"]

# 2. Slice: first two items (start inclusive, end exclusive) or last two items
first_two = client.get("sessions.s1.cart[0:2].sku")
# => ["book-1", "pen-9"]
last_two = client.get("sessions.s1.cart[-2:].sku")
# => ["pen-9", "mug-4"]

# 3. Filter expression: supports ==, !=, <, <=, >, >=, &&, ||, !, nested fields, truthiness
bulk_active = client.get("sessions.s1.cart[?(@.qty > 1 && @.active)].sku")
# => ["pen-9"]

# 4. Multi-field projection: select and rename nested fields into one map
summary = client.get("sessions.s1.{name: user.name, city: user.address.city, views}")
# => {"name" => "Ada", "city" => "Toronto", "views" => 12}

# 5. Recursive descent: find every `email` field anywhere beneath `sessions.s1`
emails = client.get("sessions.s1..email")
# => ["ada@example.com"]
```
</Tab>
<Tab title="Ruby">
```ruby title="run_queries.rb"
# 1. Wildcard: collect all SKUs in the cart
all_skus = client.get("sessions.s1.cart[*].sku")
# => ["book-1", "pen-9", "mug-4"]

# 2. Slice: first two items (start inclusive, end exclusive) or last two items
first_two = client.get("sessions.s1.cart[0:2].sku")
# => ["book-1", "pen-9"]
last_two = client.get("sessions.s1.cart[-2:].sku")
# => ["pen-9", "mug-4"]

# 3. Filter expression: supports ==, !=, <, <=, >, >=, &&, ||, !, nested fields, truthiness
bulk_active = client.get("sessions.s1.cart[?(@.qty > 1 && @.active)].sku")
# => ["pen-9"]

# 4. Multi-field projection: select and rename nested fields into one map
summary = client.get("sessions.s1.{name: user.name, city: user.address.city, views}")
# => { "name" => "Ada", "city" => "Toronto", "views" => 12 }

# 5. Recursive descent: find every `email` field anywhere beneath `sessions.s1`
emails = client.get("sessions.s1..email")
# => ["ada@example.com"]
```
</Tab>
<Tab title="TypeScript">
```ts title="run_queries.ts"
// 1. Wildcard: collect all SKUs in the cart
const allSkus = await client.get("sessions.s1.cart[*].sku");
// => ["book-1", "pen-9", "mug-4"]

// 2. Slice: first two items (start inclusive, end exclusive) or last two items
const firstTwo = await client.get("sessions.s1.cart[0:2].sku");
// => ["book-1", "pen-9"]
const lastTwo = await client.get("sessions.s1.cart[-2:].sku");
// => ["pen-9", "mug-4"]

// 3. Filter expression: supports ==, !=, <, <=, >, >=, &&, ||, !, nested fields, truthiness
const bulkActive = await client.get("sessions.s1.cart[?(@.qty > 1 && @.active)].sku");
// => ["pen-9"]

// 4. Multi-field projection: select and rename nested fields into one map
const summary = await client.get("sessions.s1.{name: user.name, city: user.address.city, views}");
// => { name: "Ada", city: "Toronto", views: 12 }

// 5. Recursive descent: find every `email` field anywhere beneath `sessions.s1`
const emails = await client.get("sessions.s1..email");
// => ["ada@example.com"]
```
</Tab>
<Tab title="Rust">
```rust title="run_queries.rs"
// 1. Wildcard: collect all SKUs in the cart
let all_skus = client.get("sessions.s1.cart[*].sku").await?;
// => ["book-1", "pen-9", "mug-4"]

// 2. Slice: first two items (start inclusive, end exclusive) or last two items
let first_two = client.get("sessions.s1.cart[0:2].sku").await?;
// => ["book-1", "pen-9"]
let last_two = client.get("sessions.s1.cart[-2:].sku").await?;
// => ["pen-9", "mug-4"]

// 3. Filter expression: supports ==, !=, <, <=, >, >=, &&, ||, !, nested fields, truthiness
let bulk_active = client
    .get("sessions.s1.cart[?(@.qty > 1 && @.active)].sku")
    .await?;
// => ["pen-9"]

// 4. Multi-field projection: select and rename nested fields into one map
let summary = client
    .get("sessions.s1.{name: user.name, city: user.address.city, views}")
    .await?;
// => {"name": "Ada", "city": "Toronto", "views": 12}

// 5. Recursive descent: find every `email` field anywhere beneath `sessions.s1`
let emails = client.get("sessions.s1..email").await?;
// => ["ada@example.com"]
```
</Tab>
<Tab title="Python">
```python title="run_queries.py"
# 1. Wildcard: collect all SKUs in the cart
all_skus = client.get("sessions.s1.cart[*].sku")
# => ["book-1", "pen-9", "mug-4"]

# 2. Slice: first two items (start inclusive, end exclusive) or last two items
first_two = client.get("sessions.s1.cart[0:2].sku")
# => ["book-1", "pen-9"]
last_two = client.get("sessions.s1.cart[-2:].sku")
# => ["pen-9", "mug-4"]

# 3. Filter expression: supports ==, !=, <, <=, >, >=, &&, ||, !, nested fields, truthiness
bulk_active = client.get("sessions.s1.cart[?(@.qty > 1 && @.active)].sku")
# => ["pen-9"]

# 4. Multi-field projection: select and rename nested fields into one map
summary = client.get("sessions.s1.{name: user.name, city: user.address.city, views}")
# => {"name": "Ada", "city": "Toronto", "views": 12}

# 5. Recursive descent: find every `email` field anywhere beneath `sessions.s1`
emails = client.get("sessions.s1..email")
# => ["ada@example.com"]
```
</Tab>
<Tab title="Swift">
```swift title="run_queries.swift"
// 1. Wildcard: collect all SKUs in the cart
let allSkus = try await client.get("sessions.s1.cart[*].sku")
// => ["book-1", "pen-9", "mug-4"]

// 2. Slice: first two items (start inclusive, end exclusive) or last two items
let firstTwo = try await client.get("sessions.s1.cart[0:2].sku")
// => ["book-1", "pen-9"]
let lastTwo = try await client.get("sessions.s1.cart[-2:].sku")
// => ["pen-9", "mug-4"]

// 3. Filter expression: supports ==, !=, <, <=, >, >=, &&, ||, !, nested fields, truthiness
let bulkActive = try await client.get("sessions.s1.cart[?(@.qty > 1 && @.active)].sku")
// => ["pen-9"]

// 4. Multi-field projection: select and rename nested fields into one map
let summary = try await client.get("sessions.s1.{name: user.name, city: user.address.city, views}")
// => ["name": "Ada", "city": "Toronto", "views": 12]

// 5. Recursive descent: find every `email` field anywhere beneath `sessions.s1`
let emails = try await client.get("sessions.s1..email")
// => ["ada@example.com"]
```
</Tab>
<Tab title="Java">
```java title="RunQueries.java"
// 1. Wildcard: collect all SKUs in the cart
Object allSkus = client.get("sessions.s1.cart[*].sku");
// => [book-1, pen-9, mug-4]

// 2. Slice: first two items (start inclusive, end exclusive) or last two items
Object firstTwo = client.get("sessions.s1.cart[0:2].sku");
// => [book-1, pen-9]
Object lastTwo = client.get("sessions.s1.cart[-2:].sku");
// => [pen-9, mug-4]

// 3. Filter expression: supports ==, !=, <, <=, >, >=, &&, ||, !, nested fields, truthiness
Object bulkActive = client.get("sessions.s1.cart[?(@.qty > 1 && @.active)].sku");
// => [pen-9]

// 4. Multi-field projection: select and rename nested fields into one map
Object summary = client.get("sessions.s1.{name: user.name, city: user.address.city, views}");
// => {name=Ada, city=Toronto, views=12}

// 5. Recursive descent: find every `email` field anywhere beneath `sessions.s1`
Object emails = client.get("sessions.s1..email");
// => [ada@example.com]
```
</Tab>
<Tab title="C#">
```csharp title="RunQueries.cs"
// 1. Wildcard: collect all SKUs in the cart
var allSkus = await client.GetAsync("sessions.s1.cart[*].sku");
// => ["book-1", "pen-9", "mug-4"]

// 2. Slice: first two items (start inclusive, end exclusive) or last two items
var firstTwo = await client.GetAsync("sessions.s1.cart[0:2].sku");
// => ["book-1", "pen-9"]
var lastTwo = await client.GetAsync("sessions.s1.cart[-2:].sku");
// => ["pen-9", "mug-4"]

// 3. Filter expression: supports ==, !=, <, <=, >, >=, &&, ||, !, nested fields, truthiness
var bulkActive = await client.GetAsync("sessions.s1.cart[?(@.qty > 1 && @.active)].sku");
// => ["pen-9"]

// 4. Multi-field projection: select and rename nested fields into one map
var summary = await client.GetAsync("sessions.s1.{name: user.name, city: user.address.city, views}");
// => { ["name"] = "Ada", ["city"] = "Toronto", ["views"] = 12 }

// 5. Recursive descent: find every `email` field anywhere beneath `sessions.s1`
var emails = await client.GetAsync("sessions.s1..email");
// => ["ada@example.com"]
```
</Tab>
<Tab title="PHP">
```php title="run_queries.php"
// 1. Wildcard: collect all SKUs in the cart
$allSkus = $client->get('sessions.s1.cart[*].sku');
// => ['book-1', 'pen-9', 'mug-4']

// 2. Slice: first two items (start inclusive, end exclusive) or last two items
$firstTwo = $client->get('sessions.s1.cart[0:2].sku');
// => ['book-1', 'pen-9']
$lastTwo = $client->get('sessions.s1.cart[-2:].sku');
// => ['pen-9', 'mug-4']

// 3. Filter expression: supports ==, !=, <, <=, >, >=, &&, ||, !, nested fields, truthiness
$bulkActive = $client->get('sessions.s1.cart[?(@.qty > 1 && @.active)].sku');
// => ['pen-9']

// 4. Multi-field projection: select and rename nested fields into one map
$summary = $client->get('sessions.s1.{name: user.name, city: user.address.city, views}');
// => ['name' => 'Ada', 'city' => 'Toronto', 'views' => 12]

// 5. Recursive descent: find every `email` field anywhere beneath `sessions.s1`
$emails = $client->get('sessions.s1..email');
// => ['ada@example.com']
```
</Tab>
</Tabs>

### Filter and Projection Rules

- **Filters (`[?(...)]`):** `@` refers to each element of the current list. Comparisons support `==`, `!=`, `<`, `<=`, `>`, `>=`, boolean operators `&&`, `||`, `!`, nested field paths like `@.shipping.expedited`, literals, and truthiness (`null` and `false` are falsy).
- **Projections (`.{a, alias: b.c}`):** Selects the listed fields from the current map; fields that do not exist are omitted rather than returned as `null`.
- **Expired nodes:** Wildcards, slices, filters, and recursive descent automatically skip expired entries.

## Safely Handling Untrusted User Input

<Caution title="Never interpolate untrusted strings into query paths">
Keys containing characters outside `[A-Za-z0-9_-]` (such as `.`, `[`, spaces, or email addresses) can be stored inside maps and returned by `get` or `children`, but cannot be addressed as bare dotted segments. Interpolating untrusted input directly into a path string risks syntax errors or unintended query traversal.
</Caution>

When a session ID, tenant key, or filter threshold comes from an HTTP request or external user, bind it as a **positional parameter (`$0`, `$1`, ...)** using a prepared path or compiled plan instead of string interpolation:

<Tabs sync="lang">
<Tab title="Crystal">
```crystal title="parameterized_query.cr"
# Compile or prepare the query template once with placeholders ($0, $1)
handle = client.prepare_path("sessions.$0.cart[?(@.qty > $1)].sku")

# Bind untrusted user values safely at call time via `params`
session_id = "s1"
min_qty = 1_i64
skus = client.get(handle, params: [session_id, min_qty])
# => ["pen-9", "mug-4"]
```
</Tab>
<Tab title="Ruby">
```ruby title="parameterized_query.rb"
# Prepare the query template once with placeholders ($0, $1)
handle = client.prepare_path("sessions.$0.cart[?(@.qty > $1)].sku")

# Bind untrusted user values safely at call time via `params`
session_id = "s1"
min_qty = 1
skus = client.get(handle, params: [session_id, min_qty])
# => ["pen-9", "mug-4"]
```
</Tab>
<Tab title="TypeScript">
```ts title="parameterized_query.ts"
// Prepare the query template once with placeholders ($0, $1)
const handle = await client.preparePath("sessions.$0.cart[?(@.qty > $1)].sku");

// Bind untrusted user values safely at call time via `params`
const sessionId = "s1";
const minQty = 1;
const skus = await client.get(handle, { params: [sessionId, minQty] });
// => ["pen-9", "mug-4"]
```
</Tab>
<Tab title="Rust">
```rust title="parameterized_query.rs"
// Prepare the query template once with placeholders ($0, $1)
let handle = client
    .prepare_path("sessions.$0.cart[?(@.qty > $1)].sku")
    .await?;

// Bind untrusted user values safely at call time via `params`
let session_id = "s1";
let min_qty = 1_i64;
let skus = client
    .call_plan(
        "get",
        &handle,
        None,
        Some(vec![Value::from(session_id), Value::from(min_qty)]),
        None,
    )
    .await?;
// => ["pen-9", "mug-4"]
```
</Tab>
<Tab title="Python">
```python title="parameterized_query.py"
# Prepare the query template once with placeholders ($0, $1)
handle = client.prepare_path("sessions.$0.cart[?(@.qty > $1)].sku")

# Bind untrusted user values safely at call time via `params`
session_id = "s1"
min_qty = 1
skus = client.get(handle, params=[session_id, min_qty])
# => ["pen-9", "mug-4"]
```
</Tab>
<Tab title="Swift">
```swift title="parameterized_query.swift"
// Prepare the query template once with placeholders ($0, $1)
let handle = try await client.preparePath("sessions.$0.cart[?(@.qty > $1)].sku")

// Bind untrusted user values safely at call time via `params`
let sessionId = "s1"
let minQty: Int64 = 1
let skus = try await client.get(planBytes: handle, params: [.string(sessionId), .int(minQty)])
// => ["pen-9", "mug-4"]
```
</Tab>
<Tab title="Java">
```java title="ParameterizedQuery.java"
// Prepare the query template once with placeholders ($0, $1)
byte[] handle = client.preparePath("sessions.$0.cart[?(@.qty > $1)].sku");

// Bind untrusted user values safely at call time via `params`
String sessionId = "s1";
long minQty = 1L;
Object skus = client.get(handle, List.of(sessionId, minQty));
// => [pen-9, mug-4]
```
</Tab>
<Tab title="C#">
```csharp title="ParameterizedQuery.cs"
// Prepare the query template once with placeholders ($0, $1)
byte[] handle = await client.PreparePathAsync("sessions.$0.cart[?(@.qty > $1)].sku");

// Bind untrusted user values safely at call time via `params`
var sessionId = "s1";
var minQty = 1L;
var skus = await client.GetAsync(handle, @params: new object?[] { sessionId, minQty });
// => ["pen-9", "mug-4"]
```
</Tab>
<Tab title="PHP">
```php title="parameterized_query.php"
// Prepare the query template once with placeholders ($0, $1)
$handle = $client->preparePath('sessions.$0.cart[?(@.qty > $1)].sku');

// Bind untrusted user values safely at call time via `params`
$sessionId = 's1';
$minQty = 1;
$skus = $client->get($handle, params: [$sessionId, $minQty]);
// => ['pen-9', 'mug-4']
```
</Tab>
</Tabs>

Parameter values (strings, 64-bit integers, floats, booleans, or `null`) are bound as data—never parsed as path syntax.

For high-throughput prepared handles (`"PH"`), stateless Binary Path IR (`"PI"`), and `UNKNOWNPLAN` reconnection recovery, see [Prepared Paths & Binary Path IR in Clients, Shell & Prepared Paths](/guides/clients/#prepared-paths--binary-path-ir).

## Query Safety Limits

To prevent runaway queries from blocking a slot:

- At most **2 recursive descent (`..`) segments** per query (exceeding this returns `BADREQUEST`).
- At most **50,000 visited nodes** per query (exceeding this returns `TOOBIG`).

If you frequently look up entities across a large namespace by an exact field value (like finding all sessions matching `user.email`), consider an opt-in equality index instead of a full subtree scan—see [Secondary Indexes](/guides/indexes/).
