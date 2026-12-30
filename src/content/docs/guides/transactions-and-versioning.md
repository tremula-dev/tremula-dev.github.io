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
| **Distributed Lease (`lease.*`)** | Cross-slot or external systems | Time-bounded exclusive lock with monotonic fencing tokens | Background jobs, leader election, protecting external databases or APIs ([Distributed Leases](../leases/)) |

## Pipeline vs. Atomic `batch`

It is easy to confuse `client.pipeline` with `client.batch`, but they solve different problems:

- **`client.pipeline([...])`** sends multiple independent requests over one TCP connection in a single flush to save network round trips. Requests can span different slots, other clients may interleave between them, and one failing command does **not** roll back the others.
- **`client.batch(ops, guards: ...)`** executes all commands atomically inside a single slot's write lock. No other client sees intermediate state, guards abort cleanly before any mutation occurs, and any runtime error rolls back every prior change in the batch.

## Optimistic Concurrency with `if_version`

Every node carries a monotonically increasing `version` returned by `get_meta`. Passing `if_version` to `set` performs a compare-and-swap against **that exact target path's version**:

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

You can also use `nx: true` (create only if absent or expired) and `xx: true` (update only if currently present) on `set`.

:::tip[Guarding a parent subtree while updating a child]
Because `if_version` checks the version of the **target path** passed to `set`, reading `get_meta("sessions.s1")` and passing its version to `set("sessions.s1.status", ..., if_version: ...)` will not match. To guard on an **ancestor's** version while updating a child—catching concurrent writes to *any* sibling under `sessions.s1`—use a `batch` with a `"version"` guard on `sessions.s1` as shown below.
:::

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

### Automatic Rollback on Error

If any operation inside a `batch` fails at runtime (such as `WRONGTYPE` or 64-bit integer overflow), Tremula **rolls back every earlier mutation in the batch**—restoring values, versions, expirations, and secondary indexes—and emits zero `watch` or `stream.follow` notifications:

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

### Slot & Batchability Rules

- **Single slot only:** Every path referenced in `ops` and `guards` must route to the same slot; otherwise the batch fails before modifying anything with `CROSSSLOT`. See [Designing Your Tree](../designing-your-tree/) for how to co-locate entities that need atomic transactions.
- **No per-op `consistency` or `write_id`:** Pass `consistency` (and `write_id`) on the outer `batch` call only.
- **Batchable commands:** All standard data, list, set, sorted set, stream, Bloom, HLL, time series, bitmap, and lease commands can run inside a batch; administrative, subscription, index, and `children` commands cannot (`BADREQUEST`).

## Next Steps

- Need exclusive coordination across slots or external services? See [Distributed Leases](../leases/).
- Check every batchable operation in the [Command Reference](../../reference/commands/).
