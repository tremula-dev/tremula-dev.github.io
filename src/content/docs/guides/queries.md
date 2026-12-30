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

### Running Each Query in Crystal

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

### Filter and Projection Rules

- **Filters (`[?(...)]`):** `@` refers to each element of the current list. Comparisons support `==`, `!=`, `<`, `<=`, `>`, `>=`, boolean operators `&&`, `||`, `!`, nested field paths like `@.shipping.expedited`, literals, and truthiness (`null` and `false` are falsy).
- **Projections (`.{a, alias: b.c}`):** Selects the listed fields from the current map; fields that do not exist are omitted rather than returned as `null`.
- **Expired nodes:** Wildcards, slices, filters, and recursive descent automatically skip expired entries.

## Safely Handling Untrusted User Input

:::caution[Never interpolate untrusted strings into query paths]
Keys containing characters outside `[A-Za-z0-9_-]` (such as `.`, `[`, spaces, or email addresses) can be stored inside maps and returned by `get` or `children`, but cannot be addressed as bare dotted segments. Interpolating untrusted input directly into a path string risks syntax errors or unintended query traversal.
:::

When a session ID, tenant key, or filter threshold comes from an HTTP request or external user, bind it as a **positional parameter (`$0`, `$1`, ...)** using a prepared path or compiled plan instead of string interpolation:

```crystal title="parameterized_query.cr"
# Compile or prepare the query template once with placeholders ($0, $1)
handle = client.prepare_path("sessions.$0.cart[?(@.qty > $1)].sku")

# Bind untrusted user values safely at call time via `params`
session_id = "s1"
min_qty = 1_i64
skus = client.get(handle, params: [session_id, min_qty])
# => ["pen-9", "mug-4"]
```

Parameter values (`String`, `Int64`, `Float64`, `Bool`, or `Nil`) are bound as data—never parsed as path syntax.

For high-throughput prepared handles (`"PH"`), stateless Binary Path IR (`"PI"`), and `UNKNOWNPLAN` reconnection recovery, see [Prepared Paths & Binary Path IR in Clients, Shell & Prepared Paths](../clients/#prepared-paths--binary-path-ir).

## Query Safety Limits

To prevent runaway queries from blocking a slot:

- At most **2 recursive descent (`..`) segments** per query (exceeding this returns `BADREQUEST`).
- At most **50,000 visited nodes** per query (exceeding this returns `TOOBIG`).

If you frequently look up entities across a large namespace by an exact field value (like finding all sessions matching `user.email`), consider an opt-in equality index instead of a full subtree scan—see [Secondary Indexes](../indexes/).
