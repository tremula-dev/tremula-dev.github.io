---
title: Build Your First App
description: Build a complete Crystal session and shopping-cart application covering sliding TTLs, surgical updates, filter queries, atomic batches, streams, and live subscriptions.
---

This walkthrough carries one real model—a user session with a shopping cart and activity feed—through Tremula's core client workflows using the Crystal SDK.

## Prerequisites

Start a local Tremula server (see [Quickstart](../quickstart/)):

```bash
./bin/tremula --port=7420
```

Add `tremula` to your application's `shard.yml` and run `shards install`:

```yaml title="shard.yml"
dependencies:
  tremula:
    github: tremula-dev/tremula-crystal
```

## The Complete Session & Cart App

Save the following program as `session_app.cr` and run it with `crystal run session_app.cr`:

```crystal title="session_app.cr"
require "tremula"

client = Tremula::Client.new("127.0.0.1", 7420)

begin
  # 1. Create a session with a 30-minute sliding idle TTL.
  # Any read or write beneath `sessions.s1` refreshes this deadline automatically.
  client.set(
    "sessions.s1",
    {
      "user"    => {"id" => 101_i64, "name" => "Ada", "email" => "ada@example.com"},
      "views"   => 0_i64,
      "credits" => 50_i64,
      "prefs"   => {"theme" => "light"},
      "cart"    => [
        {"sku" => "book-1", "qty" => 1_i64, "price" => 15_i64},
        {"sku" => "pen-9",  "qty" => 3_i64, "price" => 4_i64},
      ],
    },
    idle_ttl_ms: 30 * 60 * 1000_i64,
  )

  # 2. Surgical in-place updates—no read-modify-write cycle needed.
  views = client.incr("sessions.s1.views")
  client.set("sessions.s1.prefs.theme", "dark")
  client.merge("sessions.s1.prefs", {"lang" => "en"})
  puts "Views: #{views}, prefs: #{client.get("sessions.s1.prefs")}"

  # 3. Query nested fields with filters and projections.
  bulk_skus = client.get("sessions.s1.cart[?(@.qty > 1)].sku")
  summary = client.get("sessions.s1.{name: user.name, theme: prefs.theme, views}")
  puts "Bulk SKUs: #{bulk_skus}"
  puts "Summary: #{summary}"

  # 4. Subscribe to live changes on this session before checking out.
  # Subscriptions multiplex over the exact same connection as normal commands.
  sub = client.watch("sessions.s1")

  # 5. Atomic guarded checkout batch:
  # Verify sufficient credits and deduct them, mark checked_out, and append an
  # activity stream entry under the same session—or abort cleanly with zero writes.
  checkout = client.batch(
    ops: [
      Tremula::Wire::Request.new("decr", "sessions.s1.credits", 27_i64),
      Tremula::Wire::Request.new("set", "sessions.s1.status", "checked_out"),
      Tremula::Wire::Request.new(
        "stream.add",
        "sessions.s1.events",
        Tremula::ValueHelpers.coerce({"action" => "checkout", "total" => 27_i64}),
        opts: Hash(String, Tremula::Value){"max_len" => 100_i64},
      ),
    ],
    guards: [
      {"path" => "sessions.s1.credits", "op" => ">=", "value" => 27_i64},
      {"path" => "sessions.s1.status", "op" => "not_exists"},
    ],
  )

  if checkout["committed"] == true
    puts "Checkout committed! Remaining credits: #{client.get("sessions.s1.credits")}"
  else
    puts "Checkout rejected by guard ##{checkout["failed_guard"]}"
  end

  # 6. Read the pushed watch events emitted after the batch committed.
  while event = sub.receive?(100.milliseconds)
    ev = event.as(Hash(String, Tremula::Value))
    puts "Watch event: #{ev["op"]?} on #{ev["path"]?}"
  end

  # 7. Inspect the session's embedded activity stream.
  entries = client.stream_range("sessions.s1.events", start: "-", stop: "+", count: 10_i64)
  puts "Session events: #{entries}"

  client.unsubscribe(sub)
ensure
  client.close
end
```

## What Each Step Demonstrates

1. **Cohesive entity ownership:** User info, preferences, cart items, credits, and the activity stream all live under `sessions.s1`. Deleting `sessions.s1`—or letting its 30-minute sliding `idle_ttl_ms` elapse—cleans up the entire subtree at once.
2. **Zero-boilerplate coercion:** Plain Crystal `Hash`, `Array`, `Int32`, and `Float32` literals work directly with high-level helpers like `client.set`, `client.merge`, and `client.batch(..., guards: ...)`. When constructing raw `Tremula::Wire::Request` payloads (such as inside `batch`), coerce nested hashes with `Tremula::ValueHelpers.coerce`.
3. **Server-side filtering:** `sessions.s1.cart[?(@.qty > 1)].sku` avoids transferring the whole cart to your application just to find items with quantity greater than 1.
4. **Atomic multi-path invariants:** Because every path in the checkout batch sits under `sessions.s1` (the same ownership root), Tremula checks all guards and executes all three commands under one slot lock—and rolls back every mutation if any command fails.
5. **Multiplexed push events:** `client.watch("sessions.s1")` receives change notifications on the same connection used for writes, and `sub.receive?(timeout)` avoids polling or arbitrary sleeps.

## Next Steps

- Understand all 14 stored node types in [The Tree & Data Types](../../guides/data-model/).
- Before scaling `sessions` across a cluster, read [Designing Your Tree](../../guides/designing-your-tree/) to pick the right `shard_depth`.
- When moving to a multi-node cluster, see `ClusterClient` in [Clients, Shell & Prepared Paths](../../guides/clients/).
