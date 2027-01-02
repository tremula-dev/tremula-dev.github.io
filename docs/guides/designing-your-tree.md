---
title: Designing Your Tree
description: How ownership roots and shard_depth control parallelism, atomic batch scope, eviction granularity, and cluster scaling.
---

Because Tremula holds everything in one global tree, the single most important modeling decision you make is choosing **where your ownership roots sit**. Ownership roots determine how data spreads across CPU cores and cluster nodes, which paths can participate in one atomic `batch`, and how eviction reclaims memory.

## Ownership Roots and Slots

Tremula divides the tree into **slots** (256 by default). Every slot lives on one primary node (and its replicas) and has its own independent lock.

To map any path to a slot, Tremula finds the **ownership root** of that path using the namespace's **shard depth** (default `1`):

1. Find the longest matching `shard_depth` rule for the path's leading keys (or use `default_depth`, which defaults to `1`).
2. Take that many leading keys as the **ownership root**.
3. Hash the ownership root to pick one of the cluster's slots.

Everything beneath an ownership root always lives in the **same slot**.

### Concrete Example: `default_depth = 1` with `sessions = 2`

| Path | Matching Rule | Ownership Root | Slot Behavior |
|---|---|---|---|
| `config.feature_flags` | default (`1`) | `config` | All `config.*` keys share one slot. |
| `sessions.s1.user.name` | `sessions = 2` | `sessions.s1` | Entire `s1` session lives in one slot. |
| `sessions.s1.cart[0].qty` | `sessions = 2` | `sessions.s1` | Same slot as `sessions.s1.user.name`. |
| `sessions.s2.views` | `sessions = 2` | `sessions.s2` | Independently hashed—typically a different slot and node. |
| `sessions` | `sessions = 2` | *(above roots)* | Spans all slots (see below). |

## Choosing `shard_depth`: The Key Trade-Off

Choosing depth `1` vs. depth `2` (or deeper) for a namespace like `sessions` or `tenants` trades **cross-entity atomicity** against **horizontal parallelism**:

| Dimension | `sessions` at Depth `1` (default) | `sessions` at Depth `2` (`--shard-depth=sessions=2`) |
|---|---|---|
| **Ownership root** | `sessions` (one root for all sessions) | `sessions.<id>` (one root per session) |
| **Distribution across cores & nodes** | All sessions land in **one slot** on one primary node. | Sessions spread evenly across **all 256 slots** and all nodes. |
| **Atomic `batch` scope** | Can atomically update `sessions.s1` and `sessions.s2` together. | Can atomically update anything *inside* `sessions.s1` (e.g. `credits`, `cart`, `events`), but batching `s1` and `s2` together returns `CROSSSLOT`. |
| **Eviction granularity** | Evicting under memory pressure would evict the entire `sessions` subtree at once! | Evicts one least-recently-used or soonest-expiring session at a time. |
| **Best for** | Small global namespaces (`config`, `flags`, small shared registries) or entities that must be updated together atomically. | High-cardinality per-entity namespaces (`sessions`, `users`, `carts`, `tenants`, `rooms`, `wallets`). |

### Practical Rule of Thumb

- **Co-locate what needs atomic transactions or single-TTL ownership.** For example, if a user's checking account, savings account, and ledger must transfer funds atomically, keep them under one ownership root (`wallets.acme.checking`, `wallets.acme.savings`, `wallets.acme.ledger` with `wallets = 2`).
- **Separate independent entities into their own ownership roots.** Any namespace holding thousands or millions of independent items (`sessions.<id>`, `users.<id>`, `orders.<id>`) should use depth `2` (or `3` for multi-tenant `tenants.<tid>.sessions.<sid>` if each tenant is large).
- **Avoid placing huge unrelated datasets under depth `1`.** Otherwise all traffic funnels through one slot lock and one primary node, and memory eviction cannot drop individual entities.

## Configuring and Inspecting Shard Depths

Set shard depths at startup via CLI flags or YAML config:

```bash
tremula --shard-depth=sessions=2 --shard-depth=wallets=2
```

```yaml title="tremula.yml"
default_depth: 1
shard_depths:
  sessions: 2
  wallets: 2
```

You can also inspect routing and rules at runtime:

<Tabs sync="lang">
<Tab title="Crystal">
```crystal title="inspect_routing.cr"
# Check which slot and ownership root a path maps to
route = client.shard_route("sessions.s42.cart[0].sku")
puts route # => {"single_shard" => true, "slot" => ..., "owner_key" => "sessions.s42"}

# List all active prefix depth rules
rules = client.shard_rules
puts rules
```
</Tab>
<Tab title="Ruby">
```ruby title="inspect_routing.rb"
# Check which slot and ownership root a path maps to
route = client.shard_route("sessions.s42.cart[0].sku")
p route # => { "single_shard" => true, "slot" => ..., "owner_key" => "sessions.s42" }

# List all active prefix depth rules
rules = client.shard_rules
p rules
```
</Tab>
<Tab title="TypeScript">
```ts title="inspect_routing.ts"
// Check which slot and ownership root a path maps to
const route = await client.shardRoute("sessions.s42.cart[0].sku");
console.log(route); // { single_shard: true, slot: ..., owner_key: "sessions.s42" }

// List all active prefix depth rules
const rules = await client.shardRules();
console.log(rules);
```
</Tab>
<Tab title="Rust">
```rust title="inspect_routing.rs"
// Check which slot and ownership root a path maps to
let route = client.shard_route("sessions.s42.cart[0].sku").await?;
println!("{route:?}"); // {"single_shard": true, "slot": ..., "owner_key": "sessions.s42"}

// List all active prefix depth rules
let rules = client.shard_rules().await?;
println!("{rules:?}");
```
</Tab>
<Tab title="Python">
```python title="inspect_routing.py"
# Check which slot and ownership root a path maps to
route = client.shard_route("sessions.s42.cart[0].sku")
print(route)  # {'single_shard': True, 'slot': ..., 'owner_key': 'sessions.s42'}

# List all active prefix depth rules
rules = client.shard_rules()
print(rules)
```
</Tab>
<Tab title="Swift">
```swift title="inspect_routing.swift"
// Check which slot and ownership root a path maps to
let route = try await client.shardRoute("sessions.s42.cart[0].sku")
print(route) // ["single_shard": true, "slot": ..., "owner_key": "sessions.s42"]

// List all active prefix depth rules
let rules = try await client.shardRules()
print(rules)
```
</Tab>
<Tab title="Java">
```java title="InspectRouting.java"
// Check which slot and ownership root a path maps to
Map<String, Object> route = client.shardRoute("sessions.s42.cart[0].sku");
System.out.println(route); // {single_shard=true, slot=..., owner_key=sessions.s42}

// List all active prefix depth rules
Map<String, Object> rules = client.shardRules();
System.out.println(rules);
```
</Tab>
<Tab title="C#">
```csharp title="InspectRouting.cs"
// Check which slot and ownership root a path maps to
var route = await client.ShardRouteAsync("sessions.s42.cart[0].sku");
Console.WriteLine(route["owner_key"]); // "sessions.s42"

// List all active prefix depth rules
var rules = await client.ShardRulesAsync();
foreach (var (prefix, depth) in rules)
    Console.WriteLine($"{prefix} = {depth}");
```
</Tab>
<Tab title="PHP">
```php title="inspect_routing.php"
// Check which slot and ownership root a path maps to
$route = $client->shardRoute('sessions.s42.cart[0].sku');
print_r($route); // ['single_shard' => true, 'slot' => ..., 'owner_key' => 'sessions.s42']

// List all active prefix depth rules
$rules = $client->shardRules();
print_r($rules);
```
</Tab>
</Tabs>

<Caution title="Shard depths can only change while the prefix is empty">
You can add a new rule at runtime with `shard.set_depth` **only while no data exists under that prefix**. In a cluster, startup `--shard-depth` flags are pinned into the manifest when the store is first initialized. To change the shard depth of a prefix that already holds data, back up the store and restore it with the new `--shard-depth` flag—see [Changing Slot Count or Shard Depths](/guides/operations/#changing-slot-count-or-shard-depths).
</Caution>

## Operations Above Ownership Roots

When `sessions` has depth `2`, the path `sessions` itself (and the global root `.`) sits **above** the ownership roots and spans all slots. Tremula handles these paths as follows:

- **Reads (`get`, `children`, `exists`, `dbsize`, `memory.usage`, `index.query`):** Scatter across all slots and merge the results. Note that cross-slot reads do not represent a single frozen point-in-time snapshot across slots.
- **Map writes and deletes (`del`, `flush`, and `set` / `merge` with a map value):** Fan out to each child ownership root independently (not atomic across slots).
- **All other writes (`incr`, `expire`, `batch`, `lease.acquire`, `list.push`, etc.):** Rejected with `INVALIDPATH`, because they require a single owning slot.

## What Next?

- Configure lifetimes and memory budgets per ownership root in [Expiration & Eviction](/guides/expiration-and-eviction/).
- Learn how slot primaries and replicas confirm writes in [Consistency & Durability](/guides/consistency-and-durability/).
