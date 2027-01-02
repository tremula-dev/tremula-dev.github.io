---
title: Distributed Leases
description: Time-bounded exclusive locks with strictly monotonic fencing tokens via lease.acquire, lease.renew, and lease.release.
---

Tremula provides built-in distributed leases (`lease.acquire`, `lease.renew`, `lease.release`) backed by **strictly monotonic fencing tokens**. Unlike plain TTL keys, fenced leases protect downstream databases and APIs even when a worker pauses (GC stall, CPU starvation, or network partition) past its lease expiration.

## How Tremula Leases Work

A lease is stored as a regular expiring map node `{"owner" => String, "fence" => Int64}` at any concrete path (for example `locks.billing_run`):

1. **`lease.acquire`** (`path`, `ttl_ms`, `owner`)
   - Succeeds **only if `path` does not currently exist (or has expired)**.
   - Even if the **same `owner`** calls `lease.acquire` again while the lease is still active, Tremula returns `{"acquired" => false, "owner" => current_owner}`—use `lease.renew` to extend an active lease.
   - On success, returns `{"acquired" => true, "owner" => owner, "fence" => Int64, "expires_at" => Time}`.
2. **`lease.renew`** (`path`, `fence`, `ttl_ms`)
   - Succeeds only if the lease is still active **and** its stored `fence` equals the `fence` you pass.
   - **Issues a NEW, strictly higher `fence` token** (`{"renewed" => true, "fence" => new_fence, "expires_at" => Time}`). You **must** save and use this new `fence` for any subsequent `lease.renew` or `lease.release` call!
   - If the lease expired or another worker acquired it, returns `{"renewed" => false}`.
3. **`lease.release`** (`path`, `fence`)
   - Deletes the lease immediately if and only if the current `fence` matches, returning `true` (or `false` if already expired or superseded).

<Note title="Partition safety in clusters">
In clustered deployments, leases are **never resurrected during partition salvage**. If a partitioned node held an old lease that expired, rejoining the cluster will never restore that expired lock.
</Note>

## Full Acquire, Renew & Release Example

<Tabs sync="lang">
<Tab title="Crystal">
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
</Tab>
<Tab title="Ruby">
```ruby title="leases.rb"
# Acquire a 10-second exclusive lease
acq = client.lease_acquire("locks.billing_run", 10_000, "worker-7")

if acq["acquired"] == true
  fence = acq["fence"]
  expires_at = acq["expires_at"]
  puts "Acquired lock with fence=#{fence} until #{expires_at}"

  begin
    # Perform step 1, passing `fence` to downstream systems...

    # Renew before expiry — IMPORTANT: capture the NEW fence token!
    renewed = client.lease_renew("locks.billing_run", fence, 10_000)
    raise "Lost lease!" unless renewed["renewed"] == true
    fence = renewed["fence"]

    # Perform step 2 using the updated `fence`...
  ensure
    # Release using the latest `fence` token (no-op returning false if already expired)
    released = client.lease_release("locks.billing_run", fence)
    puts "Released: #{released}"
  end
else
  puts "Lock currently held by #{acq["owner"]}"
end
```
</Tab>
<Tab title="TypeScript">
```ts title="leases.ts"
// Acquire a 10-second exclusive lease
const acq = await client.leaseAcquire("locks.billing_run", 10_000, "worker-7");

if (acq["acquired"] === true) {
  let fence = acq["fence"] as number;
  const expiresAt = acq["expires_at"] as Date;
  console.log(`Acquired lock with fence=${fence} until ${expiresAt.toISOString()}`);

  try {
    // Perform step 1, passing `fence` to downstream systems...

    // Renew before expiry — IMPORTANT: capture the NEW fence token!
    const renewed = await client.leaseRenew("locks.billing_run", fence, 10_000);
    if (renewed["renewed"] !== true) throw new Error("Lost lease!");
    fence = renewed["fence"] as number;

    // Perform step 2 using the updated `fence`...
  } finally {
    // Release using the latest `fence` token (no-op returning false if already expired)
    const released = await client.leaseRelease("locks.billing_run", fence);
    console.log(`Released: ${released}`);
  }
} else {
  console.log(`Lock currently held by ${acq["owner"]}`);
}
```
</Tab>
<Tab title="Rust">
```rust title="leases.rs"
// Acquire a 10-second exclusive lease
let acq = client
    .lease_acquire("locks.billing_run", 10_000, "worker-7")
    .await?;

if acq["acquired"].as_bool() == Some(true) {
    let mut fence = acq["fence"].as_i64().unwrap();
    let expires_at = acq["expires_at"].as_time().unwrap();
    println!("Acquired lock with fence={fence} until {expires_at}");

    // Perform step 1, passing `fence` to downstream systems...

    // Renew before expiry — IMPORTANT: capture the NEW fence token!
    let renewed = client.lease_renew("locks.billing_run", fence, 10_000).await?;
    if renewed["renewed"].as_bool() == Some(true) {
        fence = renewed["fence"].as_i64().unwrap();

        // Perform step 2 using the updated `fence`...
    } else {
        eprintln!("Lost lease!");
    }

    // Release using the latest `fence` token (no-op returning false if already expired)
    let released = client.lease_release("locks.billing_run", fence).await?;
    println!("Released: {released}");
} else {
    println!("Lock currently held by {:?}", acq.get("owner"));
}
```
</Tab>
<Tab title="Python">
```python title="leases.py"
# Acquire a 10-second exclusive lease
acq = client.lease_acquire("locks.billing_run", 10_000, "worker-7")

if acq["acquired"] is True:
    fence = acq["fence"]
    expires_at = acq["expires_at"]
    print(f"Acquired lock with fence={fence} until {expires_at}")

    try:
        # Perform step 1, passing `fence` to downstream systems...

        # Renew before expiry — IMPORTANT: capture the NEW fence token!
        renewed = client.lease_renew("locks.billing_run", fence, 10_000)
        if renewed["renewed"] is not True:
            raise RuntimeError("Lost lease!")
        fence = renewed["fence"]

        # Perform step 2 using the updated `fence`...
    finally:
        # Release using the latest `fence` token (no-op returning False if already expired)
        released = client.lease_release("locks.billing_run", fence)
        print(f"Released: {released}")
else:
    print(f"Lock currently held by {acq.get('owner')}")
```
</Tab>
<Tab title="Swift">
```swift title="leases.swift"
// Acquire a 10-second exclusive lease
let acq = try await client.leaseAcquire("locks.billing_run", ttlMs: 10_000, owner: "worker-7")

if acq["acquired"]?.boolValue == true,
   var fence = acq["fence"]?.intValue,
   let expiresAt = acq["expires_at"]?.timeValue {
    print("Acquired lock with fence=\(fence) until \(expiresAt)")

    var workError: Error?
    do {
        // Perform step 1, passing `fence` to downstream systems...

        // Renew before expiry — IMPORTANT: capture the NEW fence token!
        let renewed = try await client.leaseRenew("locks.billing_run", fence: fence, ttlMs: 10_000)
        guard renewed["renewed"]?.boolValue == true,
              let newFence = renewed["fence"]?.intValue else {
            throw TremulaError.client(code: "ERR", detail: "Lost lease!")
        }
        fence = newFence

        // Perform step 2 using the updated `fence`...
    } catch {
        workError = error
    }

    // Release using the latest `fence` token (no-op returning false if already expired)
    let released = try await client.leaseRelease("locks.billing_run", fence: fence)
    print("Released: \(released)")
    if let workError { throw workError }
} else {
    print("Lock currently held by \(acq["owner"]?.stringValue ?? "unknown")")
}
```
</Tab>
<Tab title="Java">
```java title="Leases.java"
import java.time.Instant;
import java.util.Map;

// Acquire a 10-second exclusive lease
Map<String, Object> acq = client.leaseAcquire("locks.billing_run", 10_000L, "worker-7");

if (Boolean.TRUE.equals(acq.get("acquired"))) {
    long fence = ((Number) acq.get("fence")).longValue();
    Instant expiresAt = (Instant) acq.get("expires_at");
    System.out.println("Acquired lock with fence=" + fence + " until " + expiresAt);

    try {
        // Perform step 1, passing `fence` to downstream systems...

        // Renew before expiry — IMPORTANT: capture the NEW fence token!
        Map<String, Object> renewed = client.leaseRenew("locks.billing_run", fence, 10_000L);
        if (!Boolean.TRUE.equals(renewed.get("renewed"))) {
            throw new IllegalStateException("Lost lease!");
        }
        fence = ((Number) renewed.get("fence")).longValue();

        // Perform step 2 using the updated `fence`...
    } finally {
        // Release using the latest `fence` token (no-op returning false if already expired)
        boolean released = client.leaseRelease("locks.billing_run", fence);
        System.out.println("Released: " + released);
    }
} else {
    System.out.println("Lock currently held by " + acq.get("owner"));
}
```
</Tab>
<Tab title="C#">
```csharp title="Leases.cs"
// Acquire a 10-second exclusive lease
var acq = await client.LeaseAcquireAsync("locks.billing_run", 10_000, "worker-7");

if (acq["acquired"] is true)
{
    var fence = (long)acq["fence"]!;
    var expiresAt = (DateTimeOffset)acq["expires_at"]!;
    Console.WriteLine($"Acquired lock with fence={fence} until {expiresAt:O}");

    try
    {
        // Perform step 1, passing `fence` to downstream systems...

        // Renew before expiry — IMPORTANT: capture the NEW fence token!
        var renewed = await client.LeaseRenewAsync("locks.billing_run", fence, 10_000);
        if (renewed["renewed"] is not true)
            throw new InvalidOperationException("Lost lease!");
        fence = (long)renewed["fence"]!;

        // Perform step 2 using the updated `fence`...
    }
    finally
    {
        // Release using the latest `fence` token (no-op returning false if already expired)
        var released = await client.LeaseReleaseAsync("locks.billing_run", fence);
        Console.WriteLine($"Released: {released}");
    }
}
else
{
    Console.WriteLine($"Lock currently held by {acq.GetValueOrDefault("owner")}");
}
```
</Tab>
<Tab title="PHP">
```php title="leases.php"
// Acquire a 10-second exclusive lease
$acq = $client->leaseAcquire('locks.billing_run', 10_000, 'worker-7');

if ($acq['acquired'] === true) {
    $fence = (int) $acq['fence'];
    /** @var \DateTimeImmutable $expiresAt */
    $expiresAt = $acq['expires_at'];
    echo "Acquired lock with fence={$fence} until {$expiresAt->format(\DateTimeInterface::ATOM)}\n";

    try {
        // Perform step 1, passing `fence` to downstream systems...

        // Renew before expiry — IMPORTANT: capture the NEW fence token!
        $renewed = $client->leaseRenew('locks.billing_run', $fence, 10_000);
        if ($renewed['renewed'] !== true) {
            throw new \RuntimeException('Lost lease!');
        }
        $fence = (int) $renewed['fence'];

        // Perform step 2 using the updated `fence`...
    } finally {
        // Release using the latest `fence` token (no-op returning false if already expired)
        $released = $client->leaseRelease('locks.billing_run', $fence);
        echo 'Released: ' . ($released ? 'true' : 'false') . "\n";
    }
} else {
    echo 'Lock currently held by ' . ($acq['owner'] ?? 'unknown') . "\n";
}
```
</Tab>
</Tabs>

## Validating Fencing Tokens Downstream

Why does Tremula return a monotonic `fence` integer? Consider a classic split-brain lock failure:

1. **Worker A** acquires `locks.billing_run` with `fence = 41`.
2. **Worker A** stalls for 15 seconds; its 10-second lease expires.
3. **Worker B** acquires `locks.billing_run` with `fence = 42` and writes to PostgreSQL (or another Tremula path) recording `last_fence = 42`.
4. **Worker A** wakes up unaware its lease expired and tries to write using `fence = 41`.

Because `41 < 42`, the downstream store rejects Worker A's stale write! If your protected state also lives in Tremula under the same slot as the lock, you can enforce the fence atomically with a guarded `batch`:

<Tabs sync="lang">
<Tab title="Crystal">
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
</Tab>
<Tab title="Ruby">
```ruby title="fenced_write.rb"
def fenced_update(client, fence, payload)
  res = client.batch(
    [
      Tremula::Request.new("set", "jobs.billing.last_fence", fence),
      Tremula::Request.new("set", "jobs.billing.state", payload),
    ],
    guards: [
      # Only commit if no higher (or equal) fence has written yet
      { "path" => "jobs.billing.last_fence", "op" => "<", "value" => fence },
    ],
  )
  res["committed"] == true
end
```
</Tab>
<Tab title="TypeScript">
```ts title="fenced_write.ts"
import type { Client } from "@tremula/client";

async function fencedUpdate(client: Client, fence: number, payload: string): Promise<boolean> {
  const res = await client.batch(
    [
      { op: "set", path: "jobs.billing.last_fence", value: fence },
      { op: "set", path: "jobs.billing.state", value: payload },
    ],
    {
      guards: [
        // Only commit if no higher (or equal) fence has written yet
        { path: "jobs.billing.last_fence", op: "<", value: fence },
      ],
    },
  );
  return res["committed"] === true;
}
```
</Tab>
<Tab title="Rust">
```rust title="fenced_write.rs"
use tremula::{BatchGuard, Client, Request};

async fn fenced_update(client: &Client, fence: i64, payload: &str) -> tremula::Result<bool> {
    let ops = [
        Request::new("set")
            .with_path("jobs.billing.last_fence")
            .with_value(fence),
        Request::new("set")
            .with_path("jobs.billing.state")
            .with_value(payload),
    ];
    let guards = [
        // Only commit if no higher (or equal) fence has written yet
        BatchGuard::lt("jobs.billing.last_fence", fence),
    ];
    let res = client.batch(&ops, &guards, None, None).await?;
    Ok(res["committed"].as_bool() == Some(true))
}
```
</Tab>
<Tab title="Python">
```python title="fenced_write.py"
from tremula import Client, Request

def fenced_update(client: Client, fence: int, payload: str) -> bool:
    res = client.batch(
        ops=[
            Request("set", "jobs.billing.last_fence", fence),
            Request("set", "jobs.billing.state", payload),
        ],
        guards=[
            # Only commit if no higher (or equal) fence has written yet
            {"path": "jobs.billing.last_fence", "op": "<", "value": fence},
        ],
    )
    return res["committed"] is True
```
</Tab>
<Tab title="Swift">
```swift title="fenced_write.swift"
func fencedUpdate(client: TremulaClient, fence: Int64, payload: String) async throws -> Bool {
    let res = try await client.batch(
        [
            TremulaRequest("set", path: "jobs.billing.last_fence", value: .int(fence)),
            TremulaRequest("set", path: "jobs.billing.state", value: .string(payload)),
        ],
        guards: [
            // Only commit if no higher (or equal) fence has written yet
            ["path": "jobs.billing.last_fence", "op": "<", "value": .int(fence)],
        ]
    )
    return res["committed"]?.boolValue == true
}
```
</Tab>
<Tab title="Java">
```java title="FencedWrite.java"
import dev.tremula.Request;
import dev.tremula.TremulaClient;
import java.util.List;
import java.util.Map;

static boolean fencedUpdate(TremulaClient client, long fence, String payload) {
    Map<String, Object> res = client.batch(
            List.of(
                    Request.of("set", "jobs.billing.last_fence", fence),
                    Request.of("set", "jobs.billing.state", payload)
            ),
            List.of(
                    // Only commit if no higher (or equal) fence has written yet
                    Map.of("path", "jobs.billing.last_fence", "op", "<", "value", fence)
            ),
            null,
            null
    );
    return Boolean.TRUE.equals(res.get("committed"));
}
```
</Tab>
<Tab title="C#">
```csharp title="FencedWrite.cs"
async Task<bool> FencedUpdateAsync(TremulaClient client, long fence, string payload)
{
    var res = await client.BatchAsync(
        ops:
        [
            new TremulaRequest("set", "jobs.billing.last_fence", fence),
            new TremulaRequest("set", "jobs.billing.state", payload),
        ],
        guards:
        [
            // Only commit if no higher (or equal) fence has written yet
            new Dictionary<string, object?> { ["path"] = "jobs.billing.last_fence", ["op"] = "<", ["value"] = fence },
        ]);
    return res["committed"] is true;
}
```
</Tab>
<Tab title="PHP">
```php title="fenced_write.php"
use Tremula\Client;
use Tremula\Request;

function fencedUpdate(Client $client, int $fence, string $payload): bool
{
    $res = $client->batch(
        ops: [
            new Request('set', 'jobs.billing.last_fence', $fence),
            new Request('set', 'jobs.billing.state', $payload),
        ],
        guards: [
            // Only commit if no higher (or equal) fence has written yet
            ['path' => 'jobs.billing.last_fence', 'op' => '<', 'value' => $fence],
        ],
    );

    return $res['committed'] === true;
}
```
</Tab>
</Tabs>

*(Initialize `jobs.billing.last_fence` to `0` before the first fenced write, or run an initial `set` with `nx: true`.)*

## Next Steps

- Combine leases with atomic single-slot transactions in [Batches & Optimistic Concurrency](/guides/transactions-and-versioning/).
- Check exact command arguments and error codes in the [Command Reference](/reference/commands/#distributed-leases).
