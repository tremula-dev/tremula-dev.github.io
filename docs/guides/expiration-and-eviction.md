---
title: Expiration & Eviction
description: Fixed TTLs, sliding idle TTLs, cascading ancestor expiration, pttl and persist semantics, and whole-ownership-root memory eviction policies.
---

In Tremula, expiration is a property of **any node at any depth**—not just top-level keys. Attaching a lifetime to a parent node governs its entire subtree automatically, while individual children can still carry shorter deadlines of their own.

## Fixed vs. Sliding (Idle) Expiration

You can expire a node using either a fixed deadline or a sliding inactivity window:

| Option | Behavior | Available On |
|---|---|---|
| `ttl_ms` | Fixed relative duration in milliseconds from now. | `set`, `merge`, `expire` |
| `ttl_s` | Client convenience helper converting seconds to `ttl_ms` (`ttl_s` / `ttlS`). | Client `set`, `merge`, `expire` |
| `expires_at` | Absolute UTC timestamp deadline (takes precedence over `ttl_ms` if both are given). | `set`, `merge`, `expire` |
| `idle_ttl_ms` | Sliding inactivity duration (`1` ms to 1,000 years). Resets the node's deadline to `now + idle_ttl_ms` whenever the node **or any descendant below it** is read, written, or touched. | `set`, `expire` |

### How Sliding Idle TTL Refreshes Work

- Reading or mutating `sessions.s1.views` automatically extends the `idle_ttl_ms` on its ancestor `sessions.s1`.
- To avoid write amplification on hot subtrees, Tremula coalesces idle refreshes until at least `idle_ttl_ms / 10` (minimum 1 ms) has elapsed, and replicates refreshes to cluster replicas.
- Calling `touch` refreshes idle deadlines along a path without returning the value.
- Calling `expire` with a fixed `ttl_ms` or `expires_at` (without `idle_ttl_ms`) **clears** any previous `idle_ttl_ms`, switching the node back to a fixed deadline.
- Calling `expire` with `ttl_ms <= 0` or `expires_at <= now` deletes the node immediately.

## Cascading Ancestor Expiration

When an ancestor expires, **every descendant beneath it becomes invisible immediately** (checked lazily on every path traversal) and is reclaimed together in the background sweep.

Because any node can also set its own TTL, a path's **effective remaining lifetime (`pttl`)** is always the **minimum** remaining lifetime across the target node and all of its ancestors.

The example below creates a parent session with a 30-minute sliding idle TTL first, then adds a short-lived 5-minute OTP code beneath it:

<Tabs sync="lang">
<Tab title="Crystal">
```crystal title="cascading_ttl.cr"
# 1. Create the parent session first with a 30-minute sliding idle TTL
client.set(
  "sessions.s1",
  {"user" => "Ada", "views" => 0_i64},
  idle_ttl_ms: 30 * 60 * 1000_i64,
)

# 2. Add a child OTP with a shorter 5-minute fixed TTL
client.set("sessions.s1.otp", "482910", ttl_ms: 5 * 60 * 1000_i64)

# Effective deadlines:
# - `sessions.s1.views` has no TTL of its own, so it inherits the parent's ~30-minute deadline.
# - `sessions.s1.otp` has a 5-minute deadline, which is shorter than the parent's 30 minutes.
views_ttl = client.pttl("sessions.s1.views") # => ~1_800_000 ms (from parent)
otp_ttl   = client.pttl("sessions.s1.otp")   # => ~300_000 ms   (from child)

# 3. Updating a child refreshes the parent's sliding idle deadline
client.incr("sessions.s1.views")

# 4. Shortening the parent's TTL caps every child beneath it immediately
client.expire("sessions.s1", ttl_ms: 60_000_i64)
otp_capped = client.pttl("sessions.s1.otp") # => <= 60_000 ms (capped by parent!)
```
</Tab>
<Tab title="Ruby">
```ruby title="cascading_ttl.rb"
# 1. Create the parent session first with a 30-minute sliding idle TTL
client.set(
  "sessions.s1",
  { "user" => "Ada", "views" => 0 },
  idle_ttl_ms: 30 * 60 * 1000
)

# 2. Add a child OTP with a shorter 5-minute fixed TTL
client.set("sessions.s1.otp", "482910", ttl_ms: 5 * 60 * 1000)

# Effective deadlines:
# - `sessions.s1.views` has no TTL of its own, so it inherits the parent's ~30-minute deadline.
# - `sessions.s1.otp` has a 5-minute deadline, which is shorter than the parent's 30 minutes.
views_ttl = client.pttl("sessions.s1.views") # => ~1_800_000 ms (from parent)
otp_ttl   = client.pttl("sessions.s1.otp")   # => ~300_000 ms   (from child)

# 3. Updating a child refreshes the parent's sliding idle deadline
client.incr("sessions.s1.views")

# 4. Shortening the parent's TTL caps every child beneath it immediately
client.expire("sessions.s1", ttl_ms: 60_000)
otp_capped = client.pttl("sessions.s1.otp") # => <= 60_000 ms (capped by parent!)
```
</Tab>
<Tab title="TypeScript">
```ts title="cascading_ttl.ts"
// 1. Create the parent session first with a 30-minute sliding idle TTL
await client.set(
  "sessions.s1",
  { user: "Ada", views: 0 },
  { idleTtlMs: 30 * 60 * 1000 },
);

// 2. Add a child OTP with a shorter 5-minute fixed TTL
await client.set("sessions.s1.otp", "482910", { ttlMs: 5 * 60 * 1000 });

// Effective deadlines:
// - `sessions.s1.views` has no TTL of its own, so it inherits the parent's ~30-minute deadline.
// - `sessions.s1.otp` has a 5-minute deadline, which is shorter than the parent's 30 minutes.
const viewsTtl = await client.pttl("sessions.s1.views"); // ~1_800_000 ms (from parent)
const otpTtl = await client.pttl("sessions.s1.otp");     // ~300_000 ms   (from child)

// 3. Updating a child refreshes the parent's sliding idle deadline
await client.incr("sessions.s1.views");

// 4. Shortening the parent's TTL caps every child beneath it immediately
await client.expire("sessions.s1", { ttlMs: 60_000 });
const otpCapped = await client.pttl("sessions.s1.otp"); // <= 60_000 ms (capped by parent!)
```
</Tab>
<Tab title="Rust">
```rust title="cascading_ttl.rs"
// 1. Create the parent session first with a 30-minute sliding idle TTL
client
    .set_with_options(
        "sessions.s1",
        tremula_map! { "user" => "Ada", "views" => 0 },
        SetOptions::new().idle_ttl_ms(30 * 60 * 1000),
    )
    .await?;

// 2. Add a child OTP with a shorter 5-minute fixed TTL
client
    .set_with_options(
        "sessions.s1.otp",
        "482910",
        SetOptions::new().ttl_ms(5 * 60 * 1000),
    )
    .await?;

// Effective deadlines:
// - `sessions.s1.views` has no TTL of its own, so it inherits the parent's ~30-minute deadline.
// - `sessions.s1.otp` has a 5-minute deadline, which is shorter than the parent's 30 minutes.
let views_ttl = client.pttl("sessions.s1.views").await?; // ~1_800_000 ms (from parent)
let otp_ttl = client.pttl("sessions.s1.otp").await?;     // ~300_000 ms   (from child)

// 3. Updating a child refreshes the parent's sliding idle deadline
client.incr("sessions.s1.views", 1).await?;

// 4. Shortening the parent's TTL caps every child beneath it immediately
client
    .expire("sessions.s1", ExpireOptions::ttl_ms(60_000))
    .await?;
let otp_capped = client.pttl("sessions.s1.otp").await?; // <= 60_000 ms (capped by parent!)
```
</Tab>
<Tab title="Python">
```python title="cascading_ttl.py"
# 1. Create the parent session first with a 30-minute sliding idle TTL
client.set(
    "sessions.s1",
    {"user": "Ada", "views": 0},
    idle_ttl_ms=30 * 60 * 1000,
)

# 2. Add a child OTP with a shorter 5-minute fixed TTL
client.set("sessions.s1.otp", "482910", ttl_ms=5 * 60 * 1000)

# Effective deadlines:
# - `sessions.s1.views` has no TTL of its own, so it inherits the parent's ~30-minute deadline.
# - `sessions.s1.otp` has a 5-minute deadline, which is shorter than the parent's 30 minutes.
views_ttl = client.pttl("sessions.s1.views")  # ~1_800_000 ms (from parent)
otp_ttl = client.pttl("sessions.s1.otp")      # ~300_000 ms   (from child)

# 3. Updating a child refreshes the parent's sliding idle deadline
client.incr("sessions.s1.views")

# 4. Shortening the parent's TTL caps every child beneath it immediately
client.expire("sessions.s1", ttl_ms=60_000)
otp_capped = client.pttl("sessions.s1.otp")  # <= 60_000 ms (capped by parent!)
```
</Tab>
<Tab title="Swift">
```swift title="cascading_ttl.swift"
// 1. Create the parent session first with a 30-minute sliding idle TTL
try await client.set(
    "sessions.s1",
    value: ["user": "Ada", "views": 0],
    idleTtlMs: 30 * 60 * 1000
)

// 2. Add a child OTP with a shorter 5-minute fixed TTL
try await client.set("sessions.s1.otp", value: "482910", ttlMs: 5 * 60 * 1000)

// Effective deadlines:
// - `sessions.s1.views` has no TTL of its own, so it inherits the parent's ~30-minute deadline.
// - `sessions.s1.otp` has a 5-minute deadline, which is shorter than the parent's 30 minutes.
let viewsTtl = try await client.pttl("sessions.s1.views") // ~1_800_000 ms (from parent)
let otpTtl = try await client.pttl("sessions.s1.otp")     // ~300_000 ms   (from child)

// 3. Updating a child refreshes the parent's sliding idle deadline
try await client.incr("sessions.s1.views")

// 4. Shortening the parent's TTL caps every child beneath it immediately
try await client.expire("sessions.s1", ttlMs: 60_000)
let otpCapped = try await client.pttl("sessions.s1.otp") // <= 60_000 ms (capped by parent!)
```
</Tab>
<Tab title="Java">
```java title="CascadingTtl.java"
// 1. Create the parent session first with a 30-minute sliding idle TTL
client.set(
    "sessions.s1",
    Map.of("user", "Ada", "views", 0L),
    SetOptions.builder().idleTtlMs(30L * 60 * 1000).build()
);

// 2. Add a child OTP with a shorter 5-minute fixed TTL
client.set(
    "sessions.s1.otp",
    "482910",
    SetOptions.builder().ttlMs(5L * 60 * 1000).build()
);

// Effective deadlines:
// - `sessions.s1.views` has no TTL of its own, so it inherits the parent's ~30-minute deadline.
// - `sessions.s1.otp` has a 5-minute deadline, which is shorter than the parent's 30 minutes.
long viewsTtl = client.pttl("sessions.s1.views"); // ~1_800_000 ms (from parent)
long otpTtl = client.pttl("sessions.s1.otp");     // ~300_000 ms   (from child)

// 3. Updating a child refreshes the parent's sliding idle deadline
client.incr("sessions.s1.views");

// 4. Shortening the parent's TTL caps every child beneath it immediately
client.expire("sessions.s1", 60_000L);
long otpCapped = client.pttl("sessions.s1.otp"); // <= 60_000 ms (capped by parent!)
```
</Tab>
<Tab title="C#">
```csharp title="CascadingTtl.cs"
// 1. Create the parent session first with a 30-minute sliding idle TTL
await client.SetAsync(
    "sessions.s1",
    new Dictionary<string, object?> { ["user"] = "Ada", ["views"] = 0L },
    idleTtlMs: 30 * 60 * 1000);

// 2. Add a child OTP with a shorter 5-minute fixed TTL
await client.SetAsync("sessions.s1.otp", "482910", ttlMs: 5 * 60 * 1000);

// Effective deadlines:
// - `sessions.s1.views` has no TTL of its own, so it inherits the parent's ~30-minute deadline.
// - `sessions.s1.otp` has a 5-minute deadline, which is shorter than the parent's 30 minutes.
long viewsTtl = await client.PttlAsync("sessions.s1.views"); // ~1_800_000 ms (from parent)
long otpTtl = await client.PttlAsync("sessions.s1.otp");     // ~300_000 ms   (from child)

// 3. Updating a child refreshes the parent's sliding idle deadline
await client.IncrAsync("sessions.s1.views");

// 4. Shortening the parent's TTL caps every child beneath it immediately
await client.ExpireAsync("sessions.s1", ttlMs: 60_000);
long otpCapped = await client.PttlAsync("sessions.s1.otp"); // <= 60_000 ms (capped by parent!)
```
</Tab>
<Tab title="PHP">
```php title="cascading_ttl.php"
// 1. Create the parent session first with a 30-minute sliding idle TTL
$client->set(
    'sessions.s1',
    ['user' => 'Ada', 'views' => 0],
    idleTtlMs: 30 * 60 * 1000,
);

// 2. Add a child OTP with a shorter 5-minute fixed TTL
$client->set('sessions.s1.otp', '482910', ttlMs: 5 * 60 * 1000);

// Effective deadlines:
// - `sessions.s1.views` has no TTL of its own, so it inherits the parent's ~30-minute deadline.
// - `sessions.s1.otp` has a 5-minute deadline, which is shorter than the parent's 30 minutes.
$viewsTtl = $client->pttl('sessions.s1.views'); // ~1_800_000 ms (from parent)
$otpTtl = $client->pttl('sessions.s1.otp');     // ~300_000 ms   (from child)

// 3. Updating a child refreshes the parent's sliding idle deadline
$client->incr('sessions.s1.views');

// 4. Shortening the parent's TTL caps every child beneath it immediately
$client->expire('sessions.s1', ttlMs: 60_000);
$otpCapped = $client->pttl('sessions.s1.otp'); // <= 60_000 ms (capped by parent!)
```
</Tab>
</Tabs>

### `pttl` and `persist` Semantics

- **`pttl(path)`** returns:
  - `>= 0`: effective remaining milliseconds (minimum of the node and its ancestors).
  - `-1`: the node exists and neither it nor any ancestor has an expiration.
  - `-2`: the path does not exist or has expired.
- **`persist(path)`** removes `expires_at` and `idle_ttl_ms` **directly attached to `path` itself**. If an ancestor still has a TTL, that ancestor's deadline continues to apply until the ancestor is also persisted.
- **Overwriting with `set`:** By default, `set` clears any existing TTL on the target node unless you pass `keep_ttl: true`.
- **Expired elements inside containers:**
  - Expired children of a `map` are omitted when you read the map.
  - Expired elements of a `list` appear as `null` in place (so list indices do not shift unexpectedly).
- **Background sweep:** Tremula sweeps expired nodes in the background, updates any secondary indexes, and emits `watch` notifications with `op: "expired"`.

## Memory Budgets and Eviction

When you configure `--max-memory` (`max_memory` in YAML) to a positive byte limit, Tremula tracks estimated memory usage across stored nodes, expiry schedules, and LRU metadata—including replica copies on cluster nodes.

When a write would push usage over `max_memory`, Tremula applies the configured `--eviction` policy:

| Policy | Behavior at `max_memory` | When to Use |
|---|---|---|
| `noeviction` *(default)* | Rejects growing client writes with `OOM`. Replicated writes from other primaries are still accepted so replicas do not fall behind. | Primary-data workloads where silent data loss is unacceptable. |
| `allkeys-lru` | Evicts the least-recently-used **ownership roots** whole until memory is back under budget. | General-purpose caches where hot entities should stay resident. |
| `volatile-ttl` | Evicts **ownership roots that carry an expiration**, starting with those expiring soonest. Fails with `OOM` if no expiring roots exist. | Mixed workloads where permanent configuration coexists with expirable cache entries. |

### Whole-Entity Eviction Matters

Eviction always removes an **entire ownership root** at once—never a random leaf field inside a session or cart. That guarantees your application never observes a half-evicted object (for instance, a session whose `user` disappeared while its `cart` remained).

<Tip title="Pair eviction with `shard_depth`">
If you enable `allkeys-lru` or `volatile-ttl` for a namespace like `sessions`, set `--shard-depth=sessions=2` so Tremula evicts individual sessions (`sessions.s42`) rather than the entire `sessions` namespace. See [Designing Your Tree](/guides/designing-your-tree/).
</Tip>

Evicted roots are permanently deleted (not re-fetched from the object store) and emit `watch` notifications with `op: "expired"`. For container RAM headroom relative to `--max-memory`, see [Sizing in the Operations Runbook](/guides/operations/#sizing).
