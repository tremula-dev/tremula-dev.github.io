---
title: Batches & Optimistic Concurrency
description: Choosing between single atomic ops, if_version compare-and-swap, guarded single-slot batches with rollback, pipelines, and distributed leases.
---

Tremula offers four ways to coordinate concurrent writers—from lock-free single commands to guarded multi-path transactions and distributed leases. Pick the lightest tool that enforces your invariant.

## Choosing the Right Primitive

| Primitive | Scope | Atomicity / Guarantee | Best Used For |
|---|---|---|---|
| **Single atomic op** (`incr`, `decr`, `toggle`, `set(..., nx: true)`, `zset.incr`, `list.pop`) | One path | Atomic under the slot lock, zero retries | Counters, flags, claim-once tokens, queues, scores |
| **Optimistic CAS (`if_version`)** | One path (same path you read with `get_meta`) | Writes only if the target node's `version` still matches | Read-modify-write on a single map or scalar without locking |
| **Guarded `batch`** | Multiple paths in the **same slot** | All guards checked + all ops executed under one slot lock, with full rollback on error | Multi-field invariants (e.g. wallet transfer + ledger), or mutating a child while guarding a parent's version |
| **Distributed Lease (`lease.*`)** | Cross-slot or external systems | Time-bounded exclusive lock with monotonic fencing tokens | Background jobs, leader election, protecting external databases or APIs ([Distributed Leases](/guides/leases/)) |

## Pipeline vs. Atomic `batch`

It is easy to confuse `pipeline` with `batch`, but they solve different problems:

- **`pipeline([...])`** sends multiple independent requests over one TCP connection in a single flush to save network round trips. Requests can span different slots, other clients may interleave between them, and one failing command does **not** roll back the others.
- **`batch(ops, guards: ...)`** executes all commands atomically inside a single slot's write lock. No other client sees intermediate state, guards abort cleanly before any mutation occurs, and any runtime error rolls back every prior change in the batch.

## Optimistic Concurrency with `if_version`

Every node carries a monotonically increasing `version` returned by `get_meta`. Passing `if_version` to `set` performs a compare-and-swap against **that exact target path's version**:

<Tabs sync="lang">
<Tab title="Crystal">
```crystal title="optimistic_cas.cr"
# Seed the target node
client.set("sessions.s1.status", "open")

# Read current value + version on the exact path we plan to update
meta = client.get_meta("sessions.s1.status").not_nil!
ver = meta["version"].as(Int64)

# Succeeds only if `sessions.s1.status` still has version `ver`
updated = client.set("sessions.s1.status", "checked_out", if_version: ver)
puts "Updated: #{updated}" # => true (or false if another writer modified it first)
```
</Tab>
<Tab title="Ruby">
```ruby title="optimistic_cas.rb"
# Seed the target node
client.set("sessions.s1.status", "open")

# Read current value + version on the exact path we plan to update
meta = client.get_meta("sessions.s1.status")
ver = meta["version"]

# Succeeds only if `sessions.s1.status` still has version `ver`
updated = client.set("sessions.s1.status", "checked_out", if_version: ver)
puts "Updated: #{updated}" # => true (or false if another writer modified it first)
```
</Tab>
<Tab title="TypeScript">
```ts title="optimistic_cas.ts"
// Seed the target node
await client.set("sessions.s1.status", "open");

// Read current value + version on the exact path we plan to update
const meta = (await client.getMeta("sessions.s1.status"))!;
const ver = meta["version"] as number;

// Succeeds only if `sessions.s1.status` still has version `ver`
const updated = await client.set("sessions.s1.status", "checked_out", { ifVersion: ver });
console.log(`Updated: ${updated}`); // true (or false if another writer modified it first)
```
</Tab>
<Tab title="Rust">
```rust title="optimistic_cas.rs"
use tremula::SetOptions;

// Seed the target node
client.set("sessions.s1.status", "open").await?;

// Read current value + version on the exact path we plan to update
let meta = client.get_meta("sessions.s1.status").await?.unwrap();
let ver = meta["version"].as_i64().unwrap();

// Succeeds only if `sessions.s1.status` still has version `ver`
let updated = client
    .set_with_options(
        "sessions.s1.status",
        "checked_out",
        SetOptions::new().if_version(ver),
    )
    .await?;
println!("Updated: {updated}"); // true (or false if another writer modified it first)
```
</Tab>
<Tab title="Python">
```python title="optimistic_cas.py"
# Seed the target node
client.set("sessions.s1.status", "open")

# Read current value + version on the exact path we plan to update
meta = client.get_meta("sessions.s1.status")
assert meta is not None
ver = meta["version"]

# Succeeds only if `sessions.s1.status` still has version `ver`
updated = client.set("sessions.s1.status", "checked_out", if_version=ver)
print(f"Updated: {updated}")  # True (or False if another writer modified it first)
```
</Tab>
<Tab title="Swift">
```swift title="optimistic_cas.swift"
// Seed the target node
try await client.set("sessions.s1.status", value: "open")

// Read current value + version on the exact path we plan to update
let meta = try await client.getMeta("sessions.s1.status")!
let ver = meta["version"]!.intValue!

// Succeeds only if `sessions.s1.status` still has version `ver`
let updated = try await client.set("sessions.s1.status", value: "checked_out", ifVersion: ver)
print("Updated: \(updated)") // true (or false if another writer modified it first)
```
</Tab>
<Tab title="Java">
```java title="OptimisticCas.java"
import dev.tremula.SetOptions;
import java.util.Map;

// Seed the target node
client.set("sessions.s1.status", "open");

// Read current value + version on the exact path we plan to update
Map<String, Object> meta = client.getMeta("sessions.s1.status");
long ver = ((Number) meta.get("version")).longValue();

// Succeeds only if `sessions.s1.status` still has version `ver`
boolean updated = client.set(
        "sessions.s1.status",
        "checked_out",
        SetOptions.builder().ifVersion(ver).build()
);
System.out.println("Updated: " + updated); // true (or false if another writer modified it first)
```
</Tab>
<Tab title="C#">
```csharp title="OptimisticCas.cs"
// Seed the target node
await client.SetAsync("sessions.s1.status", "open");

// Read current value + version on the exact path we plan to update
var meta = (await client.GetMetaAsync("sessions.s1.status"))!;
var ver = (long)meta["version"]!;

// Succeeds only if `sessions.s1.status` still has version `ver`
var updated = await client.SetAsync("sessions.s1.status", "checked_out", ifVersion: ver);
Console.WriteLine($"Updated: {updated}"); // true (or false if another writer modified it first)
```
</Tab>
<Tab title="PHP">
```php title="optimistic_cas.php"
// Seed the target node
$client->set('sessions.s1.status', 'open');

// Read current value + version on the exact path we plan to update
$meta = $client->getMeta('sessions.s1.status');
$ver = (int) $meta['version'];

// Succeeds only if `sessions.s1.status` still has version `ver`
$updated = $client->set('sessions.s1.status', 'checked_out', ifVersion: $ver);
echo 'Updated: ' . ($updated ? 'true' : 'false') . "\n"; // true (or false if another writer modified it first)
```
</Tab>
</Tabs>

You can also use `nx: true` (create only if absent or expired) and `xx: true` (update only if currently present) on `set`.

<Tip title="Guarding a parent subtree while updating a child">
Because `if_version` checks the version of the **target path** passed to `set`, reading `get_meta("sessions.s1")` and passing its version to `set("sessions.s1.status", ..., if_version: ...)` will not match. To guard on an **ancestor's** version while updating a child—catching concurrent writes to *any* sibling under `sessions.s1`—use a `batch` with a `"version"` guard on `sessions.s1` as shown below.
</Tip>

## Atomic Single-Slot `batch` Transactions

A `batch` evaluates every guard first, then runs every operation sequentially under the target slot's exclusive lock.

### Guard Operators

Each guard is a map `{"path" => String, "op" => String?, "value" => Value?}`:

| Guard `"op"` | Required Fields | Passes When |
|---|---|---|
| `"exists"` *(default)* | `path` | The node exists and is not expired. |
| `"not_exists"` | `path` | The node is missing or expired. |
| `"version"` | `path`, `value` | `get_meta(path)["version"] == value`. |
| `"=="`, `"!="` | `path`, `value` | `get(path)` equals / does not equal `value`. |
| `"<"`, `"<="`, `">"`, `">="` | `path`, `value` | Numeric comparison against `get(path)` (fails if either side is non-numeric). |

### Seeded Wallet Transfer with Guards

Because all paths under `wallets.acme.*` share one ownership root (when `wallets` has `shard_depth = 2`, or the default depth `1`), a single `batch` can verify balances, check a parent version, transfer funds, and append a ledger entry atomically:

<Tabs sync="lang">
<Tab title="Crystal">
```crystal title="batch_transfer.cr"
# Seed the wallet subtree first
client.set(
  "wallets.acme",
  {"checking" => 200_i64, "savings" => 50_i64},
)

# Capture the parent wallet's version (changes if ANY child under `wallets.acme` changes)
parent_ver = client.get_meta("wallets.acme").not_nil!["version"].as(Int64)

res = client.batch(
  ops: [
    Tremula::Wire::Request.new("decr", "wallets.acme.checking", 50_i64),
    Tremula::Wire::Request.new("incr", "wallets.acme.savings", 50_i64),
    Tremula::Wire::Request.new(
      "stream.add",
      "wallets.acme.ledger",
      Tremula::ValueHelpers.coerce({"from" => "checking", "to" => "savings", "amount" => 50_i64}),
    ),
  ],
  guards: [
    {"path" => "wallets.acme",          "op" => "version",    "value" => parent_ver},
    {"path" => "wallets.acme.checking", "op" => ">=",         "value" => 50_i64},
    {"path" => "wallets.acme.frozen",   "op" => "not_exists"},
  ],
)

if res["committed"] == true
  puts "Committed! Results: #{res["results"]}"
  # checking is now 150, savings is 100, and ledger has 1 entry
else
  puts "Aborted at guard index #{res["failed_guard"]} — reload and retry"
end
```
</Tab>
<Tab title="Ruby">
```ruby title="batch_transfer.rb"
# Seed the wallet subtree first
client.set("wallets.acme", { "checking" => 200, "savings" => 50 })

# Capture the parent wallet's version (changes if ANY child under `wallets.acme` changes)
parent_ver = client.get_meta("wallets.acme")["version"]

res = client.batch(
  [
    Tremula::Request.new("decr", "wallets.acme.checking", 50),
    Tremula::Request.new("incr", "wallets.acme.savings", 50),
    Tremula::Request.new(
      "stream.add",
      "wallets.acme.ledger",
      { "from" => "checking", "to" => "savings", "amount" => 50 },
    ),
  ],
  guards: [
    { "path" => "wallets.acme",          "op" => "version",    "value" => parent_ver },
    { "path" => "wallets.acme.checking", "op" => ">=",         "value" => 50 },
    { "path" => "wallets.acme.frozen",   "op" => "not_exists" },
  ],
)

if res["committed"] == true
  puts "Committed! Results: #{res["results"]}"
  # checking is now 150, savings is 100, and ledger has 1 entry
else
  puts "Aborted at guard index #{res["failed_guard"]} — reload and retry"
end
```
</Tab>
<Tab title="TypeScript">
```ts title="batch_transfer.ts"
// Seed the wallet subtree first
await client.set("wallets.acme", { checking: 200, savings: 50 });

// Capture the parent wallet's version (changes if ANY child under `wallets.acme` changes)
const parentVer = ((await client.getMeta("wallets.acme"))!)["version"] as number;

const res = await client.batch(
  [
    { op: "decr", path: "wallets.acme.checking", value: 50 },
    { op: "incr", path: "wallets.acme.savings", value: 50 },
    {
      op: "stream.add",
      path: "wallets.acme.ledger",
      value: { from: "checking", to: "savings", amount: 50 },
    },
  ],
  {
    guards: [
      { path: "wallets.acme",          op: "version",    value: parentVer },
      { path: "wallets.acme.checking", op: ">=",         value: 50 },
      { path: "wallets.acme.frozen",   op: "not_exists" },
    ],
  },
);

if (res["committed"] === true) {
  console.log("Committed! Results:", res["results"]);
  // checking is now 150, savings is 100, and ledger has 1 entry
} else {
  console.log(`Aborted at guard index ${res["failed_guard"]} — reload and retry`);
}
```
</Tab>
<Tab title="Rust">
```rust title="batch_transfer.rs"
use tremula::{tremula_map, BatchGuard, Request};

// Seed the wallet subtree first
client
    .set(
        "wallets.acme",
        tremula_map! { "checking" => 200, "savings" => 50 },
    )
    .await?;

// Capture the parent wallet's version (changes if ANY child under `wallets.acme` changes)
let parent_ver = client
    .get_meta("wallets.acme")
    .await?
    .unwrap()["version"]
    .as_i64()
    .unwrap();

let ops = [
    Request::new("decr")
        .with_path("wallets.acme.checking")
        .with_value(50),
    Request::new("incr")
        .with_path("wallets.acme.savings")
        .with_value(50),
    Request::new("stream.add")
        .with_path("wallets.acme.ledger")
        .with_value(tremula_map! {
            "from" => "checking",
            "to" => "savings",
            "amount" => 50,
        }),
];

let guards = [
    BatchGuard::version("wallets.acme", parent_ver),
    BatchGuard::gte("wallets.acme.checking", 50),
    BatchGuard::not_exists("wallets.acme.frozen"),
];

let res = client.batch(&ops, &guards, None, None).await?;

if res["committed"].as_bool() == Some(true) {
    println!("Committed! Results: {}", res["results"]);
    // checking is now 150, savings is 100, and ledger has 1 entry
} else {
    println!(
        "Aborted at guard index {} — reload and retry",
        res["failed_guard"]
    );
}
```
</Tab>
<Tab title="Python">
```python title="batch_transfer.py"
from tremula import Request

# Seed the wallet subtree first
client.set("wallets.acme", {"checking": 200, "savings": 50})

# Capture the parent wallet's version (changes if ANY child under `wallets.acme` changes)
meta = client.get_meta("wallets.acme")
assert meta is not None
parent_ver = meta["version"]

res = client.batch(
    ops=[
        Request("decr", "wallets.acme.checking", 50),
        Request("incr", "wallets.acme.savings", 50),
        Request(
            "stream.add",
            "wallets.acme.ledger",
            {"from": "checking", "to": "savings", "amount": 50},
        ),
    ],
    guards=[
        {"path": "wallets.acme",          "op": "version",    "value": parent_ver},
        {"path": "wallets.acme.checking", "op": ">=",         "value": 50},
        {"path": "wallets.acme.frozen",   "op": "not_exists"},
    ],
)

if res["committed"] is True:
    print(f"Committed! Results: {res['results']}")
    # checking is now 150, savings is 100, and ledger has 1 entry
else:
    print(f"Aborted at guard index {res['failed_guard']} — reload and retry")
```
</Tab>
<Tab title="Swift">
```swift title="batch_transfer.swift"
// Seed the wallet subtree first
try await client.set("wallets.acme", value: ["checking": 200, "savings": 50])

// Capture the parent wallet's version (changes if ANY child under `wallets.acme` changes)
let parentVer = try await client.getMeta("wallets.acme")!["version"]!.intValue!

let res = try await client.batch(
    [
        TremulaRequest("decr", path: "wallets.acme.checking", value: 50),
        TremulaRequest("incr", path: "wallets.acme.savings", value: 50),
        TremulaRequest(
            "stream.add",
            path: "wallets.acme.ledger",
            value: ["from": "checking", "to": "savings", "amount": 50]
        ),
    ],
    guards: [
        ["path": "wallets.acme",          "op": "version",    "value": .int(parentVer)],
        ["path": "wallets.acme.checking", "op": ">=",         "value": 50],
        ["path": "wallets.acme.frozen",   "op": "not_exists"],
    ]
)

if res["committed"]?.boolValue == true {
    print("Committed! Results: \(res["results"] ?? .null)")
    // checking is now 150, savings is 100, and ledger has 1 entry
} else {
    print("Aborted at guard index \(res["failed_guard"] ?? .null) — reload and retry")
}
```
</Tab>
<Tab title="Java">
```java title="BatchTransfer.java"
import dev.tremula.Request;
import java.util.List;
import java.util.Map;

// Seed the wallet subtree first
client.set("wallets.acme", Map.of("checking", 200L, "savings", 50L));

// Capture the parent wallet's version (changes if ANY child under `wallets.acme` changes)
long parentVer = ((Number) client.getMeta("wallets.acme").get("version")).longValue();

Map<String, Object> res = client.batch(
        List.of(
                Request.of("decr", "wallets.acme.checking", 50L),
                Request.of("incr", "wallets.acme.savings", 50L),
                Request.of(
                        "stream.add",
                        "wallets.acme.ledger",
                        Map.of("from", "checking", "to", "savings", "amount", 50L)
                )
        ),
        List.of(
                Map.of("path", "wallets.acme",          "op", "version",    "value", parentVer),
                Map.of("path", "wallets.acme.checking", "op", ">=",         "value", 50L),
                Map.of("path", "wallets.acme.frozen",   "op", "not_exists")
        ),
        null,
        null
);

if (Boolean.TRUE.equals(res.get("committed"))) {
    System.out.println("Committed! Results: " + res.get("results"));
    // checking is now 150, savings is 100, and ledger has 1 entry
} else {
    System.out.println("Aborted at guard index " + res.get("failed_guard") + " — reload and retry");
}
```
</Tab>
<Tab title="C#">
```csharp title="BatchTransfer.cs"
// Seed the wallet subtree first
await client.SetAsync("wallets.acme", new Dictionary<string, object?>
{
    ["checking"] = 200L,
    ["savings"] = 50L,
});

// Capture the parent wallet's version (changes if ANY child under `wallets.acme` changes)
var parentVer = (long)(await client.GetMetaAsync("wallets.acme"))!["version"]!;

var res = await client.BatchAsync(
    ops:
    [
        new TremulaRequest("decr", "wallets.acme.checking", 50L),
        new TremulaRequest("incr", "wallets.acme.savings", 50L),
        new TremulaRequest("stream.add", "wallets.acme.ledger", new Dictionary<string, object?>
        {
            ["from"] = "checking",
            ["to"] = "savings",
            ["amount"] = 50L,
        }),
    ],
    guards:
    [
        new Dictionary<string, object?> { ["path"] = "wallets.acme",          ["op"] = "version",    ["value"] = parentVer },
        new Dictionary<string, object?> { ["path"] = "wallets.acme.checking", ["op"] = ">=",         ["value"] = 50L },
        new Dictionary<string, object?> { ["path"] = "wallets.acme.frozen",   ["op"] = "not_exists" },
    ]);

if (res["committed"] is true)
{
    Console.WriteLine($"Committed! Results: {res["results"]}");
    // checking is now 150, savings is 100, and ledger has 1 entry
}
else
{
    Console.WriteLine($"Aborted at guard index {res["failed_guard"]} — reload and retry");
}
```
</Tab>
<Tab title="PHP">
```php title="batch_transfer.php"
use Tremula\Request;

// Seed the wallet subtree first
$client->set('wallets.acme', ['checking' => 200, 'savings' => 50]);

// Capture the parent wallet's version (changes if ANY child under `wallets.acme` changes)
$parentVer = (int) $client->getMeta('wallets.acme')['version'];

$res = $client->batch(
    ops: [
        new Request('decr', 'wallets.acme.checking', 50),
        new Request('incr', 'wallets.acme.savings', 50),
        new Request('stream.add', 'wallets.acme.ledger', [
            'from' => 'checking',
            'to' => 'savings',
            'amount' => 50,
        ]),
    ],
    guards: [
        ['path' => 'wallets.acme',          'op' => 'version',    'value' => $parentVer],
        ['path' => 'wallets.acme.checking', 'op' => '>=',         'value' => 50],
        ['path' => 'wallets.acme.frozen',   'op' => 'not_exists'],
    ],
);

if ($res['committed'] === true) {
    echo 'Committed! Results: ' . json_encode($res['results']) . "\n";
    // checking is now 150, savings is 100, and ledger has 1 entry
} else {
    echo "Aborted at guard index {$res['failed_guard']} — reload and retry\n";
}
```
</Tab>
</Tabs>

### Automatic Rollback on Error

If any operation inside a `batch` fails at runtime (such as `WRONGTYPE` or 64-bit integer overflow), Tremula **rolls back every earlier mutation in the batch**—restoring values, versions, expirations, and secondary indexes—and emits zero `watch` or `stream.follow` notifications:

<Tabs sync="lang">
<Tab title="Crystal">
```crystal title="batch_rollback.cr"
client.set("wallets.acme.checking", 150_i64)
client.set("wallets.acme.label", "not-a-number")

begin
  client.batch(
    ops: [
      Tremula::Wire::Request.new("decr", "wallets.acme.checking", 50_i64),
      # This second op raises WRONGTYPE because `label` is a string
      Tremula::Wire::Request.new("incr", "wallets.acme.label", 1_i64),
    ],
  )
rescue ex : Tremula::ClientError
  puts "Batch failed (#{ex.code}): #{ex.message}"
end

# The earlier `decr` was rolled back completely
puts "Checking unchanged: #{client.get("wallets.acme.checking")}" # => 150
```
</Tab>
<Tab title="Ruby">
```ruby title="batch_rollback.rb"
client.set("wallets.acme.checking", 150)
client.set("wallets.acme.label", "not-a-number")

begin
  client.batch([
    Tremula::Request.new("decr", "wallets.acme.checking", 50),
    # This second op raises WRONGTYPE because `label` is a string
    Tremula::Request.new("incr", "wallets.acme.label", 1),
  ])
rescue Tremula::ClientError => ex
  puts "Batch failed (#{ex.code}): #{ex.detail}"
end

# The earlier `decr` was rolled back completely
puts "Checking unchanged: #{client.get("wallets.acme.checking")}" # => 150
```
</Tab>
<Tab title="TypeScript">
```ts title="batch_rollback.ts"
import { ClientError } from "@tremula/client";

await client.set("wallets.acme.checking", 150);
await client.set("wallets.acme.label", "not-a-number");

try {
  await client.batch([
    { op: "decr", path: "wallets.acme.checking", value: 50 },
    // This second op raises WRONGTYPE because `label` is a string
    { op: "incr", path: "wallets.acme.label", value: 1 },
  ]);
} catch (err) {
  if (err instanceof ClientError) {
    console.log(`Batch failed (${err.code}): ${err.detail}`);
  }
}

// The earlier `decr` was rolled back completely
console.log("Checking unchanged:", await client.get("wallets.acme.checking")); // 150
```
</Tab>
<Tab title="Rust">
```rust title="batch_rollback.rs"
use tremula::Request;

client.set("wallets.acme.checking", 150).await?;
client.set("wallets.acme.label", "not-a-number").await?;

let ops = [
    Request::new("decr")
        .with_path("wallets.acme.checking")
        .with_value(50),
    // This second op raises WRONGTYPE because `label` is a string
    Request::new("incr")
        .with_path("wallets.acme.label")
        .with_value(1),
];

if let Err(err) = client.batch(&ops, &[], None, None).await {
    println!("Batch failed ({:?}): {err}", err.code());
}

// The earlier `decr` was rolled back completely
println!(
    "Checking unchanged: {}",
    client.get("wallets.acme.checking").await?
); // 150
```
</Tab>
<Tab title="Python">
```python title="batch_rollback.py"
from tremula import ClientError, Request

client.set("wallets.acme.checking", 150)
client.set("wallets.acme.label", "not-a-number")

try:
    client.batch([
        Request("decr", "wallets.acme.checking", 50),
        # This second op raises WRONGTYPE because `label` is a string
        Request("incr", "wallets.acme.label", 1),
    ])
except ClientError as exc:
    print(f"Batch failed ({exc.code}): {exc.detail}")

# The earlier `decr` was rolled back completely
print(f"Checking unchanged: {client.get('wallets.acme.checking')}")  # 150
```
</Tab>
<Tab title="Swift">
```swift title="batch_rollback.swift"
try await client.set("wallets.acme.checking", value: 150)
try await client.set("wallets.acme.label", value: "not-a-number")

do {
    _ = try await client.batch([
        TremulaRequest("decr", path: "wallets.acme.checking", value: 50),
        // This second op raises WRONGTYPE because `label` is a string
        TremulaRequest("incr", path: "wallets.acme.label", value: 1),
    ])
} catch let err as TremulaError {
    print("Batch failed (\(err.code ?? "ERR")): \(err.detail)")
}

// The earlier `decr` was rolled back completely
let checking = try await client.get("wallets.acme.checking")
print("Checking unchanged: \(checking)") // 150
```
</Tab>
<Tab title="Java">
```java title="BatchRollback.java"
import dev.tremula.Request;
import dev.tremula.TremulaClientException;
import java.util.List;

client.set("wallets.acme.checking", 150L);
client.set("wallets.acme.label", "not-a-number");

try {
    client.batch(List.of(
            Request.of("decr", "wallets.acme.checking", 50L),
            // This second op raises WRONGTYPE because `label` is a string
            Request.of("incr", "wallets.acme.label", 1L)
    ));
} catch (TremulaClientException ex) {
    System.out.println("Batch failed (" + ex.getCode() + "): " + ex.getDetail());
}

// The earlier `decr` was rolled back completely
System.out.println("Checking unchanged: " + client.get("wallets.acme.checking")); // 150
```
</Tab>
<Tab title="C#">
```csharp title="BatchRollback.cs"
await client.SetAsync("wallets.acme.checking", 150L);
await client.SetAsync("wallets.acme.label", "not-a-number");

try
{
    await client.BatchAsync([
        new TremulaRequest("decr", "wallets.acme.checking", 50L),
        // This second op raises WRONGTYPE because `label` is a string
        new TremulaRequest("incr", "wallets.acme.label", 1L),
    ]);
}
catch (TremulaClientException ex)
{
    Console.WriteLine($"Batch failed ({ex.Code}): {ex.Detail}");
}

// The earlier `decr` was rolled back completely
Console.WriteLine($"Checking unchanged: {await client.GetAsync("wallets.acme.checking")}"); // 150
```
</Tab>
<Tab title="PHP">
```php title="batch_rollback.php"
use Tremula\Exception\ClientException;
use Tremula\Request;

$client->set('wallets.acme.checking', 150);
$client->set('wallets.acme.label', 'not-a-number');

try {
    $client->batch([
        new Request('decr', 'wallets.acme.checking', 50),
        // This second op raises WRONGTYPE because `label` is a string
        new Request('incr', 'wallets.acme.label', 1),
    ]);
} catch (ClientException $ex) {
    echo "Batch failed ({$ex->getErrorCode()}): {$ex->getDetail()}\n";
}

// The earlier `decr` was rolled back completely
echo 'Checking unchanged: ' . $client->get('wallets.acme.checking') . "\n"; // 150
```
</Tab>
</Tabs>

### Slot & Batchability Rules

- **Single slot only:** Every path referenced in `ops` and `guards` must route to the same slot; otherwise the batch fails before modifying anything with `CROSSSLOT`. See [Designing Your Tree](/guides/designing-your-tree/) for how to co-locate entities that need atomic transactions.
- **No per-op `consistency` or `write_id`:** Pass `consistency` (and `write_id`) on the outer `batch` call only.
- **Batchable commands:** All standard data, list, set, sorted set, stream, Bloom, HLL, time series, bitmap, and lease commands can run inside a batch; administrative, subscription, index, and `children` commands cannot (`BADREQUEST`).

## Next Steps

- Need exclusive coordination across slots or external services? See [Distributed Leases](/guides/leases/).
- Check every batchable operation in the [Command Reference](/reference/commands/).
