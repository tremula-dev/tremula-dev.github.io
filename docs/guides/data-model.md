---
title: The Tree & Data Types
description: How Tremula organizes all data in one global hierarchical tree, addresses nodes by path, handles 14 stored types, replaces vs. merges maps, and tracks hierarchical versions.
---

Tremula stores all data in **one global hierarchical tree rooted at `.`**. Every scalar, nested document, queue, stream, leaderboard, or analytics sketch lives at a path in that tree and shares the same expiration, versioning, access control, replication, and persistence rules.

## The Global Tree

Instead of flattening structured state into unrelated keys like `session:s42:views` or stuffing everything into an opaque JSON blob, you place related data under a shared parent node:

```text
.                                    (global root)
├── sessions
│   ├── s42
│   │   ├── user                     (map: {id, name, email})
│   │   ├── views                    (integer)
│   │   ├── prefs                    (map: {theme, lang})
│   │   ├── cart                     (list of item maps)
│   │   ├── roles                    (set)
│   │   └── events                   (stream)
│   └── s43
│       └── ...
├── leaderboards
│   └── daily                        (zset)
└── metrics
    └── api-latency                  (ts)
```

## Addressing Nodes by Path

A **concrete path** pinpoints a single node in the tree:

- `.` addresses the global root.
- Map keys use ASCII letters, digits, `_`, and `-` (`[A-Za-z0-9_-]+`), joined by `.`:
  - `sessions.s42.user.name`
  - `sessions.550e8400-e29b-41d4-a716-446655440000.views`
- List positions use 0-based or negative bracket indices:
  - `sessions.s42.cart[0].sku`
  - `sessions.s42.cart[-1]`
- Paths can nest up to **128 segments** deep.

<Tip title="Auto-vivification">
Writing to a nested path such as `sessions.s42.prefs.theme` automatically creates any missing intermediate `map` nodes (`sessions`, `sessions.s42`, `sessions.s42.prefs`). If an intermediate node already exists and is not a `map` (or not a `list` for an index segment), the command fails with `WRONGTYPE`.
</Tip>

For read queries using wildcards, slices, filters, and projections, see [Paths & Queries](/guides/queries/).

## The 14 Stored Data Types

Every existing node in the tree holds one of **14 stored types** returned by the `type` command. When a path is absent or expired, `type` returns `"none"`.

| `type` Result | Category | Created / Updated By | Materialized on `get` |
|---|---|---|---|
| `"string"` | Scalar | `set`, `merge` | UTF-8 string |
| `"bytes"` | Scalar / Bitmap | `set`, `merge`, `bit.set`, `bit.op` | Raw byte slice |
| `"integer"` | Scalar | `set`, `merge`, `incr`, `decr` | Signed 64-bit integer |
| `"float"` | Scalar | `set`, `merge`, `incr_float` | 64-bit IEEE 754 float |
| `"boolean"` | Scalar | `set`, `merge`, `toggle` | `true` or `false` |
| `"timestamp"` | Scalar | `set`, `merge` | UTC timestamp (nanosecond precision) |
| `"map"` | Container | `set`, `merge`, auto-created parents, `lease.acquire` | Map of key to value (expired children omitted) |
| `"list"` | Container | `set`, `merge`, `list.push` | Ordered array (expired elements appear as `null`) |
| `"set"` | Collection | `set` (set value), `set.add` | Unordered unique set |
| `"zset"` | Ranked | `zset.add`, `zset.incr` | Array of `{"member", "score"}` |
| `"stream"` | Event log | `stream.add`, `stream.group.create` (`mkstream: true`) | Array of `{"id", "payload"}` |
| `"bloom"` | Probabilistic | `bloom.add` | Summary map `{"layers", "count", "capacity", "bytes"}` |
| `"hll"` | Probabilistic | `hll.add`, `hll.merge` | Estimated distinct count (integer) |
| `"ts"` | Time series | `ts.add` | Array of `[timestamp_ms, value]` |
| `"none"` *(absent)* | Missing / expired | — | `null` |

### Null Values Are Never Stored

Tremula distinguishes between "absent" and "present":
- Calling `set` with `null` is rejected—use `del` to remove a node.
- Any `null` fields inside a map passed to `set` or `merge` are omitted rather than stored.
- Reading a missing or expired path with `get` returns `null`, and `type` returns `"none"`.

Not sure which collection or analytics type fits your use case? See [Choosing a Data Type](/guides/choosing-a-data-type/).

## Replacing (`set`) vs. Merging (`merge`)

When working with nested maps, choose between replacing the entire subtree and merging fields in place:

- **`set`** replaces the target node completely. Any child keys not present in the new map are discarded, and any previous TTL is cleared unless you pass `keep_ttl: true`.
- **`merge`** recursively deep-merges a map into an existing map at `path`. Untouched sibling keys—and existing expirations on both the map and its children—are preserved.

<Tabs sync="lang">
<Tab title="Crystal">
```crystal title="set_vs_merge.cr"
client.set("sessions.s1.prefs", {"theme" => "light", "density" => "compact"})

# Deep-merge adds "lang" while preserving "theme" and "density"
client.merge("sessions.s1.prefs", {"lang" => "en"})
# => {"theme" => "light", "density" => "compact", "lang" => "en"}

# Replacing with `set` discards keys not listed in the new value
client.set("sessions.s1.prefs", {"theme" => "dark"})
# => {"theme" => "dark"}
```
</Tab>
<Tab title="Ruby">
```ruby title="set_vs_merge.rb"
client.set("sessions.s1.prefs", { "theme" => "light", "density" => "compact" })

# Deep-merge adds "lang" while preserving "theme" and "density"
client.merge("sessions.s1.prefs", { "lang" => "en" })
# => { "theme" => "light", "density" => "compact", "lang" => "en" }

# Replacing with `set` discards keys not listed in the new value
client.set("sessions.s1.prefs", { "theme" => "dark" })
# => { "theme" => "dark" }
```
</Tab>
<Tab title="TypeScript">
```ts title="set_vs_merge.ts"
await client.set("sessions.s1.prefs", { theme: "light", density: "compact" });

// Deep-merge adds "lang" while preserving "theme" and "density"
await client.merge("sessions.s1.prefs", { lang: "en" });
// => { theme: "light", density: "compact", lang: "en" }

// Replacing with `set` discards keys not listed in the new value
await client.set("sessions.s1.prefs", { theme: "dark" });
// => { theme: "dark" }
```
</Tab>
<Tab title="Rust">
```rust title="set_vs_merge.rs"
client
    .set(
        "sessions.s1.prefs",
        tremula_map! { "theme" => "light", "density" => "compact" },
    )
    .await?;

// Deep-merge adds "lang" while preserving "theme" and "density"
client
    .merge("sessions.s1.prefs", tremula_map! { "lang" => "en" })
    .await?;
// => {"theme": "light", "density": "compact", "lang": "en"}

// Replacing with `set` discards keys not listed in the new value
client
    .set("sessions.s1.prefs", tremula_map! { "theme" => "dark" })
    .await?;
// => {"theme": "dark"}
```
</Tab>
<Tab title="Python">
```python title="set_vs_merge.py"
client.set("sessions.s1.prefs", {"theme": "light", "density": "compact"})

# Deep-merge adds "lang" while preserving "theme" and "density"
client.merge("sessions.s1.prefs", {"lang": "en"})
# => {"theme": "light", "density": "compact", "lang": "en"}

# Replacing with `set` discards keys not listed in the new value
client.set("sessions.s1.prefs", {"theme": "dark"})
# => {"theme": "dark"}
```
</Tab>
<Tab title="Swift">
```swift title="set_vs_merge.swift"
try await client.set("sessions.s1.prefs", value: [
    "theme": "light",
    "density": "compact",
])

// Deep-merge adds "lang" while preserving "theme" and "density"
try await client.merge("sessions.s1.prefs", value: ["lang": "en"])
// => ["theme": "light", "density": "compact", "lang": "en"]

// Replacing with `set` discards keys not listed in the new value
try await client.set("sessions.s1.prefs", value: ["theme": "dark"])
// => ["theme": "dark"]
```
</Tab>
<Tab title="Java">
```java title="SetVsMerge.java"
client.set("sessions.s1.prefs", Map.of("theme", "light", "density", "compact"));

// Deep-merge adds "lang" while preserving "theme" and "density"
client.merge("sessions.s1.prefs", Map.of("lang", "en"));
// => {theme=light, density=compact, lang=en}

// Replacing with `set` discards keys not listed in the new value
client.set("sessions.s1.prefs", Map.of("theme", "dark"));
// => {theme=dark}
```
</Tab>
<Tab title="C#">
```csharp title="SetVsMerge.cs"
await client.SetAsync("sessions.s1.prefs", new Dictionary<string, object?>
{
    ["theme"] = "light",
    ["density"] = "compact",
});

// Deep-merge adds "lang" while preserving "theme" and "density"
await client.MergeAsync("sessions.s1.prefs", new Dictionary<string, object?>
{
    ["lang"] = "en",
});
// => { ["theme"] = "light", ["density"] = "compact", ["lang"] = "en" }

// Replacing with `SetAsync` discards keys not listed in the new value
await client.SetAsync("sessions.s1.prefs", new Dictionary<string, object?>
{
    ["theme"] = "dark",
});
// => { ["theme"] = "dark" }
```
</Tab>
<Tab title="PHP">
```php title="set_vs_merge.php"
$client->set('sessions.s1.prefs', ['theme' => 'light', 'density' => 'compact']);

// Deep-merge adds "lang" while preserving "theme" and "density"
$client->merge('sessions.s1.prefs', ['lang' => 'en']);
// => ['theme' => 'light', 'density' => 'compact', 'lang' => 'en']

// Replacing with `set` discards keys not listed in the new value
$client->set('sessions.s1.prefs', ['theme' => 'dark']);
// => ['theme' => 'dark']
```
</Tab>
</Tabs>

For targeted field updates, writing directly to the leaf path (`client.set("sessions.s1.prefs.theme", "dark")`, `client.incr("sessions.s1.views")`, `client.toggle("sessions.s1.muted")`) is even faster and avoids sending sibling fields over the wire.

## Hierarchical Versioning

Every node in the tree maintains a monotonically increasing integer `version`:

- Mutating any node increments its own `version` **and the `version` of every ancestor up to the root**.
- Reading `get_meta(path)` returns the value alongside its `version`, `type`, effective `pttl`, and estimated `approx_bytes`.

<Tabs sync="lang">
<Tab title="Crystal">
```crystal title="versioning_basics.cr"
client.set("sessions.s1", {"user" => {"name" => "Ada"}, "views" => 0_i64})
v1 = client.get_meta("sessions.s1").not_nil!["version"].as(Int64)

# Updating a descendant bumps both the descendant and its ancestors
client.incr("sessions.s1.views")
v2 = client.get_meta("sessions.s1").not_nil!["version"].as(Int64)
# v2 > v1
```
</Tab>
<Tab title="Ruby">
```ruby title="versioning_basics.rb"
client.set("sessions.s1", { "user" => { "name" => "Ada" }, "views" => 0 })
v1 = client.get_meta("sessions.s1")["version"]

# Updating a descendant bumps both the descendant and its ancestors
client.incr("sessions.s1.views")
v2 = client.get_meta("sessions.s1")["version"]
# v2 > v1
```
</Tab>
<Tab title="TypeScript">
```ts title="versioning_basics.ts"
await client.set("sessions.s1", { user: { name: "Ada" }, views: 0 });
const v1 = Number((await client.getMeta("sessions.s1"))!["version"]);

// Updating a descendant bumps both the descendant and its ancestors
await client.incr("sessions.s1.views");
const v2 = Number((await client.getMeta("sessions.s1"))!["version"]);
// v2 > v1
```
</Tab>
<Tab title="Rust">
```rust title="versioning_basics.rs"
client
    .set(
        "sessions.s1",
        tremula_map! {
            "user" => tremula_map! { "name" => "Ada" },
            "views" => 0,
        },
    )
    .await?;
let v1 = client.get_meta("sessions.s1").await?.unwrap()["version"]
    .as_i64()
    .unwrap();

// Updating a descendant bumps both the descendant and its ancestors
client.incr("sessions.s1.views", 1).await?;
let v2 = client.get_meta("sessions.s1").await?.unwrap()["version"]
    .as_i64()
    .unwrap();
// v2 > v1
```
</Tab>
<Tab title="Python">
```python title="versioning_basics.py"
client.set("sessions.s1", {"user": {"name": "Ada"}, "views": 0})
v1 = client.get_meta("sessions.s1")["version"]

# Updating a descendant bumps both the descendant and its ancestors
client.incr("sessions.s1.views")
v2 = client.get_meta("sessions.s1")["version"]
# v2 > v1
```
</Tab>
<Tab title="Swift">
```swift title="versioning_basics.swift"
try await client.set("sessions.s1", value: [
    "user": ["name": "Ada"],
    "views": 0,
])
let v1 = try await client.getMeta("sessions.s1")?["version"]?.intValue ?? 0

// Updating a descendant bumps both the descendant and its ancestors
try await client.incr("sessions.s1.views")
let v2 = try await client.getMeta("sessions.s1")?["version"]?.intValue ?? 0
// v2 > v1
```
</Tab>
<Tab title="Java">
```java title="VersioningBasics.java"
client.set("sessions.s1", Map.of("user", Map.of("name", "Ada"), "views", 0L));
long v1 = ((Number) client.getMeta("sessions.s1").get("version")).longValue();

// Updating a descendant bumps both the descendant and its ancestors
client.incr("sessions.s1.views");
long v2 = ((Number) client.getMeta("sessions.s1").get("version")).longValue();
// v2 > v1
```
</Tab>
<Tab title="C#">
```csharp title="VersioningBasics.cs"
await client.SetAsync("sessions.s1", new Dictionary<string, object?>
{
    ["user"] = new Dictionary<string, object?> { ["name"] = "Ada" },
    ["views"] = 0L,
});
var v1 = (long)(await client.GetMetaAsync("sessions.s1"))!["version"]!;

// Updating a descendant bumps both the descendant and its ancestors
await client.IncrAsync("sessions.s1.views");
var v2 = (long)(await client.GetMetaAsync("sessions.s1"))!["version"]!;
// v2 > v1
```
</Tab>
<Tab title="PHP">
```php title="versioning_basics.php"
$client->set('sessions.s1', ['user' => ['name' => 'Ada'], 'views' => 0]);
$v1 = $client->getMeta('sessions.s1')['version'];

// Updating a descendant bumps both the descendant and its ancestors
$client->incr('sessions.s1.views');
$v2 = $client->getMeta('sessions.s1')['version'];
// $v2 > $v1
```
</Tab>
</Tabs>

This makes optimistic concurrency straightforward at any level of the tree—you can check whether a single field changed (with `if_version` on `set`) or whether *anything* beneath a parent entity changed (with a `"version"` guard in an atomic `batch`). See [Batches & Optimistic Concurrency](/guides/transactions-and-versioning/).

## Further Reading

- Decide how your paths map to slots in [Designing Your Tree](/guides/designing-your-tree/).
- Learn about fixed TTLs, sliding idle TTLs, and memory eviction in [Expiration & Eviction](/guides/expiration-and-eviction/).
- For CBOR wire encoding and size limits, see the [Wire Protocol Specification](/reference/protocol/#payloads).
- For in-memory layout and lock-free fast paths, see [Storage & Cluster Internals](/internals/architecture/).
