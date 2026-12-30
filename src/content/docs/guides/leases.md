---
title: Distributed Leases
description: Time-bounded exclusive locks with strictly monotonic fencing tokens via lease.acquire, lease.renew, and lease.release.
---

Tremula provides built-in distributed leases (`lease.acquire`, `lease.renew`, `lease.release`) backed by **strictly monotonic fencing tokens**. Unlike plain TTL keys, fenced leases protect downstream databases and APIs even when a worker pauses (GC stall, CPU starvation, or network partition) past its lease expiration.

## How Tremula Leases Work

A lease is stored as a regular expiring map node `{"owner" => String, "fence" => Int64}` at any concrete path (for example `locks.billing_run`):

1. **`lease_acquire(path, ttl_ms, owner)`**
   - Succeeds **only if `path` does not currently exist (or has expired)**.
   - Even if the **same `owner`** calls `lease_acquire` again while the lease is still active, Tremula returns `{"acquired" => false, "owner" => current_owner}`—use `lease_renew` to extend an active lease.
   - On success, returns `{"acquired" => true, "owner" => owner, "fence" => Int64, "expires_at" => Time}`.
2. **`lease_renew(path, fence, ttl_ms)`**
   - Succeeds only if the lease is still active **and** its stored `fence` equals the `fence` you pass.
   - **Issues a NEW, strictly higher `fence` token** (`{"renewed" => true, "fence" => new_fence, "expires_at" => Time}`). You **must** save and use this new `fence` for any subsequent `lease_renew` or `lease_release` call!
   - If the lease expired or another worker acquired it, returns `{"renewed" => false}`.
3. **`lease_release(path, fence)`**
   - Deletes the lease immediately if and only if the current `fence` matches, returning `true` (or `false` if already expired or superseded).

:::note[Partition safety in clusters]
In clustered deployments, leases are **never resurrected during partition salvage**. If a partitioned node held an old lease that expired, rejoining the cluster will never restore that expired lock.
:::

## Full Acquire, Renew & Release Example

```crystal title="leases.cr"
# Acquire a 10-second exclusive lease
acq = client.lease_acquire("locks.billing_run", 10_000_i64, "worker-7")

if acq["acquired"] == true
  fence = acq["fence"].as(Int64)
  expires_at = acq["expires_at"].as(Time)
  puts "Acquired lock with fence=#{fence} until #{expires_at}"

  begin
    # Perform step 1, passing `fence` to downstream systems...

    # Renew before expiry — IMPORTANT: capture the NEW fence token!
    renewed = client.lease_renew("locks.billing_run", fence, 10_000_i64)
    raise "Lost lease!" unless renewed["renewed"] == true
    fence = renewed["fence"].as(Int64)

    # Perform step 2 using the updated `fence`...
  ensure
    # Release using the latest `fence` token (no-op returning false if already expired)
    released = client.lease_release("locks.billing_run", fence)
    puts "Released: #{released}"
  end
else
  puts "Lock currently held by #{acq["owner"]?}"
end
```

## Validating Fencing Tokens Downstream

Why does Tremula return a monotonic `fence : Int64`? Consider a classic split-brain lock failure:

1. **Worker A** acquires `locks.billing_run` with `fence = 41`.
2. **Worker A** stalls for 15 seconds; its 10-second lease expires.
3. **Worker B** acquires `locks.billing_run` with `fence = 42` and writes to PostgreSQL (or another Tremula path) recording `last_fence = 42`.
4. **Worker A** wakes up unaware its lease expired and tries to write using `fence = 41`.

Because `41 < 42`, the downstream store rejects Worker A's stale write! If your protected state also lives in Tremula under the same slot as the lock, you can enforce the fence atomically with a guarded `batch`:

```crystal title="fenced_write.cr"
def fenced_update(client : Tremula::Client, fence : Int64, payload : String) : Bool
  res = client.batch(
    ops: [
      Tremula::Wire::Request.new("set", "jobs.billing.last_fence", fence),
      Tremula::Wire::Request.new("set", "jobs.billing.state", payload),
    ],
    guards: [
      # Only commit if no higher (or equal) fence has written yet
      {"path" => "jobs.billing.last_fence", "op" => "<", "value" => fence},
    ],
  )
  res["committed"] == true
end
```

*(Initialize `jobs.billing.last_fence` to `0_i64` before the first fenced write, or run an initial `set(..., nx: true)`.)*

## Next Steps

- Combine leases with atomic single-slot transactions in [Batches & Optimistic Concurrency](../transactions-and-versioning/).
- Check exact command arguments and error codes in the [Command Reference](../../reference/commands/#distributed-leases).
