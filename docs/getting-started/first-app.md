---
title: Build Your First App
description: Build a complete session and shopping-cart application covering sliding TTLs, surgical updates, filter queries, atomic batches, streams, and live subscriptions in any of the 9 official Tremula SDKs.
---

This walkthrough carries one real model—a user session with a shopping cart and activity feed—through Tremula's core client workflows using your language of choice.

## Prerequisites

Start a local Tremula server (see [Quickstart](/getting-started/quickstart/)):

```bash
./bin/tremula --port=7420
```

Install the official Tremula SDK for your language:

<Tabs sync="lang">
<Tab title="Crystal">
Add `tremula` to your `shard.yml` and run `shards install`:

```yaml title="shard.yml"
dependencies:
  tremula:
    github: tremula-dev/tremula-crystal
```
</Tab>
<Tab title="Ruby">
Add `tremula` to your `Gemfile` or install the gem directly:

```bash
gem install tremula
```
</Tab>
<Tab title="TypeScript">
Install `@tremula/client` (Node.js >= 20):

```bash
npm install @tremula/client
```
</Tab>
<Tab title="Rust">
Add `tremula` and `tokio` to your `Cargo.toml`:

```toml title="Cargo.toml"
[dependencies]
tremula = "0.1"
tokio = { version = "1", features = ["full"] }
```
</Tab>
<Tab title="Python">
Install `tremula` (Python >= 3.10):

```bash
pip install tremula
```
</Tab>
<Tab title="Swift">
Add `tremula-swift` to your `Package.swift` (Swift 6.0+):

```swift title="Package.swift"
dependencies: [
    .package(url: "https://github.com/tremula-dev/tremula-swift.git", from: "0.1.0"),
],
targets: [
    .executableTarget(
        name: "SessionApp",
        dependencies: [.product(name: "Tremula", package: "tremula-swift")]
    ),
]
```
</Tab>
<Tab title="Java">
Add `dev.tremula:tremula-client` to your `pom.xml` (Java 17+):

```xml title="pom.xml"
<dependency>
    <groupId>dev.tremula</groupId>
    <artifactId>tremula-client</artifactId>
    <version>0.1.0</version>
</dependency>
```
</Tab>
<Tab title="C#">
Add the `Tremula` NuGet package (.NET 8 / 10):

```bash
dotnet add package Tremula
```
</Tab>
<Tab title="PHP">
Install `tremula/tremula` via Composer (PHP >= 8.2):

```bash
composer require tremula/tremula
```
</Tab>
</Tabs>

## The Complete Session & Cart App

Run the program below to create a session, update nested fields in place, run filter and projection queries, execute an atomic guarded checkout batch, consume live watch events, and inspect the embedded activity stream:

<Tabs sync="lang">
<Tab title="Crystal">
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
</Tab>
<Tab title="Ruby">
```ruby title="session_app.rb"
require "tremula"

Tremula::Client.open(host: "127.0.0.1", port: 7420) do |client|
  # 1. Create a session with a 30-minute sliding idle TTL.
  # Any read or write beneath `sessions.s1` refreshes this deadline automatically.
  client.set(
    "sessions.s1",
    {
      "user"    => { "id" => 101, "name" => "Ada", "email" => "ada@example.com" },
      "views"   => 0,
      "credits" => 50,
      "prefs"   => { "theme" => "light" },
      "cart"    => [
        { "sku" => "book-1", "qty" => 1, "price" => 15 },
        { "sku" => "pen-9",  "qty" => 3, "price" => 4 },
      ],
    },
    idle_ttl_ms: 30 * 60 * 1000
  )

  # 2. Surgical in-place updates—no read-modify-write cycle needed.
  views = client.incr("sessions.s1.views")
  client.set("sessions.s1.prefs.theme", "dark")
  client.merge("sessions.s1.prefs", { "lang" => "en" })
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
    [
      Tremula::Request.new("decr", "sessions.s1.credits", 27),
      Tremula::Request.new("set", "sessions.s1.status", "checked_out"),
      Tremula::Request.new(
        "stream.add",
        "sessions.s1.events",
        { "action" => "checkout", "total" => 27 },
        { "max_len" => 100 }
      ),
    ],
    guards: [
      { "path" => "sessions.s1.credits", "op" => ">=", "value" => 27 },
      { "path" => "sessions.s1.status", "op" => "not_exists" },
    ]
  )

  if checkout["committed"] == true
    puts "Checkout committed! Remaining credits: #{client.get("sessions.s1.credits")}"
  else
    puts "Checkout rejected by guard ##{checkout["failed_guard"]}"
  end

  # 6. Read the pushed watch events emitted after the batch committed.
  while (event = sub.receive(timeout: 0.1))
    puts "Watch event: #{event["op"]} on #{event["path"]}"
  end

  # 7. Inspect the session's embedded activity stream.
  entries = client.stream_range("sessions.s1.events", start: "-", stop: "+", count: 10)
  puts "Session events: #{entries}"

  client.unsubscribe(sub)
end
```
</Tab>
<Tab title="TypeScript">
```ts title="session_app.ts"
import { Client } from "@tremula/client";

const client = await Client.connect({ host: "127.0.0.1", port: 7420 });

try {
  // 1. Create a session with a 30-minute sliding idle TTL.
  // Any read or write beneath `sessions.s1` refreshes this deadline automatically.
  await client.set(
    "sessions.s1",
    {
      user: { id: 101, name: "Ada", email: "ada@example.com" },
      views: 0,
      credits: 50,
      prefs: { theme: "light" },
      cart: [
        { sku: "book-1", qty: 1, price: 15 },
        { sku: "pen-9", qty: 3, price: 4 },
      ],
    },
    { idleTtlMs: 30 * 60 * 1000 },
  );

  // 2. Surgical in-place updates—no read-modify-write cycle needed.
  const views = await client.incr("sessions.s1.views");
  await client.set("sessions.s1.prefs.theme", "dark");
  await client.merge("sessions.s1.prefs", { lang: "en" });
  console.log("Views:", views, "prefs:", await client.get("sessions.s1.prefs"));

  // 3. Query nested fields with filters and projections.
  const bulkSkus = await client.get("sessions.s1.cart[?(@.qty > 1)].sku");
  const summary = await client.get("sessions.s1.{name: user.name, theme: prefs.theme, views}");
  console.log("Bulk SKUs:", bulkSkus);
  console.log("Summary:", summary);

  // 4. Subscribe to live changes on this session before checking out.
  // Subscriptions multiplex over the exact same connection as normal commands.
  const sub = await client.watch("sessions.s1");

  // 5. Atomic guarded checkout batch:
  // Verify sufficient credits and deduct them, mark checked_out, and append an
  // activity stream entry under the same session—or abort cleanly with zero writes.
  const checkout = await client.batch(
    [
      { op: "decr", path: "sessions.s1.credits", value: 27 },
      { op: "set", path: "sessions.s1.status", value: "checked_out" },
      {
        op: "stream.add",
        path: "sessions.s1.events",
        value: { action: "checkout", total: 27 },
        opts: { max_len: 100 },
      },
    ],
    {
      guards: [
        { path: "sessions.s1.credits", op: ">=", value: 27 },
        { path: "sessions.s1.status", op: "not_exists" },
      ],
    },
  );

  if (checkout["committed"] === true) {
    console.log("Checkout committed! Remaining credits:", await client.get("sessions.s1.credits"));
  } else {
    console.log("Checkout rejected by guard #" + String(checkout["failed_guard"]));
  }

  // 6. Read the pushed watch events emitted after the batch committed.
  let event;
  while ((event = await sub.next(100)) !== null) {
    console.log(`Watch event: ${event.op} on ${event.path}`);
  }

  // 7. Inspect the session's embedded activity stream.
  const entries = await client.streamRange("sessions.s1.events", {
    start: "-",
    end: "+",
    count: 10,
  });
  console.log("Session events:", entries);

  await sub.unsubscribe();
} finally {
  await client.close();
}
```
</Tab>
<Tab title="Rust">
```rust title="src/main.rs"
use std::time::Duration;
use tremula::{tremula_map, BatchGuard, Client, Request, SetOptions, Value};

#[tokio::main]
async fn main() -> tremula::Result<()> {
    let client = Client::connect("127.0.0.1", 7420).await?;

    // 1. Create a session with a 30-minute sliding idle TTL.
    // Any read or write beneath `sessions.s1` refreshes this deadline automatically.
    client
        .set_with_options(
            "sessions.s1",
            tremula_map! {
                "user" => tremula_map! {
                    "id" => 101_i64,
                    "name" => "Ada",
                    "email" => "ada@example.com",
                },
                "views" => 0_i64,
                "credits" => 50_i64,
                "prefs" => tremula_map! { "theme" => "light" },
                "cart" => vec![
                    Value::from(tremula_map! { "sku" => "book-1", "qty" => 1_i64, "price" => 15_i64 }),
                    Value::from(tremula_map! { "sku" => "pen-9",  "qty" => 3_i64, "price" => 4_i64 }),
                ],
            },
            SetOptions::new().idle_ttl_ms(30 * 60 * 1000),
        )
        .await?;

    // 2. Surgical in-place updates—no read-modify-write cycle needed.
    let views = client.incr("sessions.s1.views", 1).await?;
    client.set("sessions.s1.prefs.theme", "dark").await?;
    client
        .merge("sessions.s1.prefs", tremula_map! { "lang" => "en" })
        .await?;
    println!("Views: {views}, prefs: {}", client.get("sessions.s1.prefs").await?);

    // 3. Query nested fields with filters and projections.
    let bulk_skus = client.get("sessions.s1.cart[?(@.qty > 1)].sku").await?;
    let summary = client
        .get("sessions.s1.{name: user.name, theme: prefs.theme, views}")
        .await?;
    println!("Bulk SKUs: {bulk_skus}");
    println!("Summary: {summary}");

    // 4. Subscribe to live changes on this session before checking out.
    // Subscriptions multiplex over the exact same connection as normal commands.
    let mut sub = client.watch("sessions.s1").await?;

    // 5. Atomic guarded checkout batch:
    // Verify sufficient credits and deduct them, mark checked_out, and append an
    // activity stream entry under the same session—or abort cleanly with zero writes.
    let checkout = client
        .batch(
            &[
                Request::new("decr")
                    .with_path("sessions.s1.credits")
                    .with_value(27_i64),
                Request::new("set")
                    .with_path("sessions.s1.status")
                    .with_value("checked_out"),
                Request::new("stream.add")
                    .with_path("sessions.s1.events")
                    .with_value(tremula_map! { "action" => "checkout", "total" => 27_i64 })
                    .with_opt("max_len", 100_i64),
            ],
            &[
                BatchGuard::gte("sessions.s1.credits", 27_i64),
                BatchGuard::not_exists("sessions.s1.status"),
            ],
            None,
            None,
        )
        .await?;

    if checkout.get("committed") == Some(&Value::Bool(true)) {
        let credits = client.get("sessions.s1.credits").await?;
        println!("Checkout committed! Remaining credits: {credits}");
    } else {
        println!("Checkout rejected by guard #{:?}", checkout.get("failed_guard"));
    }

    // 6. Read the pushed watch events emitted after the batch committed.
    while let Some(event) = sub.recv_timeout(Duration::from_millis(100)).await {
        if let Some(ev) = event.as_map() {
            println!("Watch event: {:?} on {:?}", ev.get("op"), ev.get("path"));
        }
    }

    // 7. Inspect the session's embedded activity stream.
    let entries = client
        .stream_range("sessions.s1.events", "-", "+", Some(10))
        .await?;
    println!("Session events: {entries:?}");

    client.unsubscribe(&mut sub).await?;
    client.close();
    Ok(())
}
```
</Tab>
<Tab title="Python">
```python title="session_app.py"
from tremula import Client, Request

with Client("127.0.0.1", 7420) as client:
    # 1. Create a session with a 30-minute sliding idle TTL.
    # Any read or write beneath `sessions.s1` refreshes this deadline automatically.
    client.set(
        "sessions.s1",
        {
            "user": {"id": 101, "name": "Ada", "email": "ada@example.com"},
            "views": 0,
            "credits": 50,
            "prefs": {"theme": "light"},
            "cart": [
                {"sku": "book-1", "qty": 1, "price": 15},
                {"sku": "pen-9", "qty": 3, "price": 4},
            ],
        },
        idle_ttl_ms=30 * 60 * 1000,
    )

    # 2. Surgical in-place updates—no read-modify-write cycle needed.
    views = client.incr("sessions.s1.views")
    client.set("sessions.s1.prefs.theme", "dark")
    client.merge("sessions.s1.prefs", {"lang": "en"})
    print(f"Views: {views}, prefs: {client.get('sessions.s1.prefs')}")

    # 3. Query nested fields with filters and projections.
    bulk_skus = client.get("sessions.s1.cart[?(@.qty > 1)].sku")
    summary = client.get("sessions.s1.{name: user.name, theme: prefs.theme, views}")
    print(f"Bulk SKUs: {bulk_skus}")
    print(f"Summary: {summary}")

    # 4. Subscribe to live changes on this session before checking out.
    # Subscriptions multiplex over the exact same connection as normal commands.
    sub = client.watch("sessions.s1")

    # 5. Atomic guarded checkout batch:
    # Verify sufficient credits and deduct them, mark checked_out, and append an
    # activity stream entry under the same session—or abort cleanly with zero writes.
    checkout = client.batch(
        [
            Request("decr", "sessions.s1.credits", 27),
            Request("set", "sessions.s1.status", "checked_out"),
            Request(
                "stream.add",
                "sessions.s1.events",
                {"action": "checkout", "total": 27},
                {"max_len": 100},
            ),
        ],
        guards=[
            {"path": "sessions.s1.credits", "op": ">=", "value": 27},
            {"path": "sessions.s1.status", "op": "not_exists"},
        ],
    )

    if checkout.get("committed") is True:
        print(f"Checkout committed! Remaining credits: {client.get('sessions.s1.credits')}")
    else:
        print(f"Checkout rejected by guard #{checkout.get('failed_guard')}")

    # 6. Read the pushed watch events emitted after the batch committed.
    while (event := sub.receive(timeout=0.1)) is not None:
        print(f"Watch event: {event.get('op')} on {event.get('path')}")

    # 7. Inspect the session's embedded activity stream.
    entries = client.stream_range("sessions.s1.events", start="-", stop="+", count=10)
    print(f"Session events: {entries}")

    client.unsubscribe(sub)
```
</Tab>
<Tab title="Swift">
```swift title="Sources/SessionApp/main.swift"
import Tremula

let client = try await TremulaClient.connect(host: "127.0.0.1", port: 7420)
defer { client.closeSync() }

// 1. Create a session with a 30-minute sliding idle TTL.
// Any read or write beneath `sessions.s1` refreshes this deadline automatically.
try await client.set(
    "sessions.s1",
    value: [
        "user": ["id": 101, "name": "Ada", "email": "ada@example.com"],
        "views": 0,
        "credits": 50,
        "prefs": ["theme": "light"],
        "cart": [
            ["sku": "book-1", "qty": 1, "price": 15],
            ["sku": "pen-9", "qty": 3, "price": 4],
        ],
    ],
    idleTtlMs: 30 * 60 * 1000
)

// 2. Surgical in-place updates—no read-modify-write cycle needed.
let views = try await client.incr("sessions.s1.views")
try await client.set("sessions.s1.prefs.theme", value: "dark")
try await client.merge("sessions.s1.prefs", value: ["lang": "en"])
print("Views: \(views), prefs: \(try await client.get("sessions.s1.prefs"))")

// 3. Query nested fields with filters and projections.
let bulkSkus = try await client.get("sessions.s1.cart[?(@.qty > 1)].sku")
let summary = try await client.get("sessions.s1.{name: user.name, theme: prefs.theme, views}")
print("Bulk SKUs: \(bulkSkus)")
print("Summary: \(summary)")

// 4. Subscribe to live changes on this session before checking out.
// Subscriptions multiplex over the exact same connection as normal commands.
let sub = try await client.watch("sessions.s1")

// 5. Atomic guarded checkout batch:
// Verify sufficient credits and deduct them, mark checked_out, and append an
// activity stream entry under the same session—or abort cleanly with zero writes.
let checkout = try await client.batch(
    [
        TremulaRequest("decr", path: "sessions.s1.credits", value: 27),
        TremulaRequest("set", path: "sessions.s1.status", value: "checked_out"),
        TremulaRequest(
            "stream.add",
            path: "sessions.s1.events",
            value: ["action": "checkout", "total": 27],
            opts: ["max_len": 100]
        ),
    ],
    guards: [
        ["path": "sessions.s1.credits", "op": ">=", "value": 27],
        ["path": "sessions.s1.status", "op": "not_exists"],
    ]
)

if checkout["committed"]?.boolValue == true {
    print("Checkout committed! Remaining credits: \(try await client.get("sessions.s1.credits"))")
} else {
    print("Checkout rejected by guard #\(checkout["failed_guard"] ?? .null)")
}

// 6. Read the pushed watch events emitted after the batch committed.
while let event = await sub.next(timeout: .milliseconds(100)) {
    print("Watch event: \(event["op"] ?? .null) on \(event["path"] ?? .null)")
}

// 7. Inspect the session's embedded activity stream.
let entries = try await client.streamRange("sessions.s1.events", start: "-", stop: "+", count: 10)
print("Session events: \(entries)")

try await client.unsubscribe(sub)
```
</Tab>
<Tab title="Java">
```java title="SessionApp.java"
import dev.tremula.Request;
import dev.tremula.SetOptions;
import dev.tremula.TremulaClient;
import dev.tremula.TremulaSubscription;

import java.time.Duration;
import java.util.List;
import java.util.Map;

public class SessionApp {
    public static void main(String[] args) {
        try (TremulaClient client = TremulaClient.connect("127.0.0.1", 7420)) {
            // 1. Create a session with a 30-minute sliding idle TTL.
            // Any read or write beneath `sessions.s1` refreshes this deadline automatically.
            client.set(
                    "sessions.s1",
                    Map.of(
                            "user", Map.of("id", 101L, "name", "Ada", "email", "ada@example.com"),
                            "views", 0L,
                            "credits", 50L,
                            "prefs", Map.of("theme", "light"),
                            "cart", List.of(
                                    Map.of("sku", "book-1", "qty", 1L, "price", 15L),
                                    Map.of("sku", "pen-9", "qty", 3L, "price", 4L)
                            )
                    ),
                    SetOptions.builder().idleTtlMs(30L * 60 * 1000).build()
            );

            // 2. Surgical in-place updates—no read-modify-write cycle needed.
            long views = client.incr("sessions.s1.views");
            client.set("sessions.s1.prefs.theme", "dark");
            client.merge("sessions.s1.prefs", Map.of("lang", "en"));
            System.out.println("Views: " + views + ", prefs: " + client.get("sessions.s1.prefs"));

            // 3. Query nested fields with filters and projections.
            Object bulkSkus = client.get("sessions.s1.cart[?(@.qty > 1)].sku");
            Object summary = client.get("sessions.s1.{name: user.name, theme: prefs.theme, views}");
            System.out.println("Bulk SKUs: " + bulkSkus);
            System.out.println("Summary: " + summary);

            // 4. Subscribe to live changes on this session before checking out.
            // Subscriptions multiplex over the exact same connection as normal commands.
            try (TremulaSubscription sub = client.watch("sessions.s1")) {
                // 5. Atomic guarded checkout batch:
                // Verify sufficient credits and deduct them, mark checked_out, and append an
                // activity stream entry under the same session—or abort cleanly with zero writes.
                Map<String, Object> checkout = client.batch(
                        List.of(
                                Request.of("decr", "sessions.s1.credits", 27L),
                                Request.of("set", "sessions.s1.status", "checked_out"),
                                Request.of(
                                        "stream.add",
                                        "sessions.s1.events",
                                        Map.of("action", "checkout", "total", 27L),
                                        Map.of("max_len", 100L)
                                )
                        ),
                        List.of(
                                Map.of("path", "sessions.s1.credits", "op", ">=", "value", 27L),
                                Map.of("path", "sessions.s1.status", "op", "not_exists")
                        ),
                        null,
                        null
                );

                if (Boolean.TRUE.equals(checkout.get("committed"))) {
                    System.out.println("Checkout committed! Remaining credits: "
                            + client.get("sessions.s1.credits"));
                } else {
                    System.out.println("Checkout rejected by guard #" + checkout.get("failed_guard"));
                }

                // 6. Read the pushed watch events emitted after the batch committed.
                Object event;
                while ((event = sub.receive(Duration.ofMillis(100))) != null) {
                    @SuppressWarnings("unchecked")
                    Map<String, Object> ev = (Map<String, Object>) event;
                    System.out.println("Watch event: " + ev.get("op") + " on " + ev.get("path"));
                }

                // 7. Inspect the session's embedded activity stream.
                List<Object> entries = client.streamRange("sessions.s1.events", "-", "+", 10L);
                System.out.println("Session events: " + entries);
            }
        }
    }
}
```
</Tab>
<Tab title="C#">
```csharp title="Program.cs"
using Tremula;

await using var client = await TremulaClient.ConnectAsync("127.0.0.1", 7420);

// 1. Create a session with a 30-minute sliding idle TTL.
// Any read or write beneath `sessions.s1` refreshes this deadline automatically.
await client.SetAsync(
    "sessions.s1",
    new Dictionary<string, object?>
    {
        ["user"] = new Dictionary<string, object?>
        {
            ["id"] = 101L,
            ["name"] = "Ada",
            ["email"] = "ada@example.com",
        },
        ["views"] = 0L,
        ["credits"] = 50L,
        ["prefs"] = new Dictionary<string, object?> { ["theme"] = "light" },
        ["cart"] = new List<object?>
        {
            new Dictionary<string, object?> { ["sku"] = "book-1", ["qty"] = 1L, ["price"] = 15L },
            new Dictionary<string, object?> { ["sku"] = "pen-9", ["qty"] = 3L, ["price"] = 4L },
        },
    },
    idleTtlMs: 30 * 60 * 1000L);

// 2. Surgical in-place updates—no read-modify-write cycle needed.
var views = await client.IncrAsync("sessions.s1.views");
await client.SetAsync("sessions.s1.prefs.theme", "dark");
await client.MergeAsync("sessions.s1.prefs", new Dictionary<string, object?> { ["lang"] = "en" });
Console.WriteLine($"Views: {views}, prefs: {await client.GetAsync("sessions.s1.prefs")}");

// 3. Query nested fields with filters and projections.
var bulkSkus = await client.GetAsync("sessions.s1.cart[?(@.qty > 1)].sku");
var summary = await client.GetAsync("sessions.s1.{name: user.name, theme: prefs.theme, views}");
Console.WriteLine($"Bulk SKUs: {bulkSkus}");
Console.WriteLine($"Summary: {summary}");

// 4. Subscribe to live changes on this session before checking out.
// Subscriptions multiplex over the exact same connection as normal commands.
var sub = await client.WatchAsync("sessions.s1");

// 5. Atomic guarded checkout batch:
// Verify sufficient credits and deduct them, mark checked_out, and append an
// activity stream entry under the same session—or abort cleanly with zero writes.
var checkout = await client.BatchAsync(
    ops:
    [
        new TremulaRequest("decr", "sessions.s1.credits", 27L),
        new TremulaRequest("set", "sessions.s1.status", "checked_out"),
        new TremulaRequest(
            "stream.add",
            "sessions.s1.events",
            new Dictionary<string, object?> { ["action"] = "checkout", ["total"] = 27L },
            new Dictionary<string, object?> { ["max_len"] = 100L }),
    ],
    guards:
    [
        new Dictionary<string, object?> { ["path"] = "sessions.s1.credits", ["op"] = ">=", ["value"] = 27L },
        new Dictionary<string, object?> { ["path"] = "sessions.s1.status", ["op"] = "not_exists" },
    ]);

if (checkout["committed"] is true)
{
    Console.WriteLine($"Checkout committed! Remaining credits: {await client.GetAsync("sessions.s1.credits")}");
}
else
{
    Console.WriteLine($"Checkout rejected by guard #{checkout["failed_guard"]}");
}

// 6. Read the pushed watch events emitted after the batch committed.
while (await sub.ReceiveAsync(TimeSpan.FromMilliseconds(100)) is Dictionary<string, object?> ev)
{
    Console.WriteLine($"Watch event: {ev["op"]} on {ev["path"]}");
}

// 7. Inspect the session's embedded activity stream.
var entries = await client.StreamRangeAsync("sessions.s1.events", start: "-", stop: "+", count: 10);
Console.WriteLine($"Session events: {entries.Count}");

await client.UnsubscribeAsync(sub);
```
</Tab>
<Tab title="PHP">
```php title="session_app.php"
<?php

declare(strict_types=1);

require __DIR__ . '/vendor/autoload.php';

use Tremula\Client;
use Tremula\Request;

$client = new Client(host: '127.0.0.1', port: 7420);

try {
    // 1. Create a session with a 30-minute sliding idle TTL.
    // Any read or write beneath `sessions.s1` refreshes this deadline automatically.
    $client->set(
        'sessions.s1',
        [
            'user' => ['id' => 101, 'name' => 'Ada', 'email' => 'ada@example.com'],
            'views' => 0,
            'credits' => 50,
            'prefs' => ['theme' => 'light'],
            'cart' => [
                ['sku' => 'book-1', 'qty' => 1, 'price' => 15],
                ['sku' => 'pen-9', 'qty' => 3, 'price' => 4],
            ],
        ],
        idleTtlMs: 30 * 60 * 1000,
    );

    // 2. Surgical in-place updates—no read-modify-write cycle needed.
    $views = $client->incr('sessions.s1.views');
    $client->set('sessions.s1.prefs.theme', 'dark');
    $client->merge('sessions.s1.prefs', ['lang' => 'en']);
    echo "Views: {$views}, prefs: " . json_encode($client->get('sessions.s1.prefs')) . "\n";

    // 3. Query nested fields with filters and projections.
    $bulkSkus = $client->get('sessions.s1.cart[?(@.qty > 1)].sku');
    $summary = $client->get('sessions.s1.{name: user.name, theme: prefs.theme, views}');
    echo 'Bulk SKUs: ' . json_encode($bulkSkus) . "\n";
    echo 'Summary: ' . json_encode($summary) . "\n";

    // 4. Subscribe to live changes on this session before checking out.
    // Subscriptions multiplex over the exact same connection as normal commands.
    $sub = $client->watch('sessions.s1');

    // 5. Atomic guarded checkout batch:
    // Verify sufficient credits and deduct them, mark checked_out, and append an
    // activity stream entry under the same session—or abort cleanly with zero writes.
    $checkout = $client->batch(
        ops: [
            new Request('decr', 'sessions.s1.credits', 27),
            new Request('set', 'sessions.s1.status', 'checked_out'),
            new Request(
                'stream.add',
                'sessions.s1.events',
                ['action' => 'checkout', 'total' => 27],
                ['max_len' => 100],
            ),
        ],
        guards: [
            ['path' => 'sessions.s1.credits', 'op' => '>=', 'value' => 27],
            ['path' => 'sessions.s1.status', 'op' => 'not_exists'],
        ],
    );

    if (($checkout['committed'] ?? false) === true) {
        echo 'Checkout committed! Remaining credits: ' . $client->get('sessions.s1.credits') . "\n";
    } else {
        echo 'Checkout rejected by guard #' . ($checkout['failed_guard'] ?? 'unknown') . "\n";
    }

    // 6. Read the pushed watch events emitted after the batch committed.
    while (($event = $sub->receive(timeoutSeconds: 0.1)) !== null) {
        echo "Watch event: {$event['op']} on {$event['path']}\n";
    }

    // 7. Inspect the session's embedded activity stream.
    $entries = $client->streamRange('sessions.s1.events', start: '-', stop: '+', count: 10);
    echo 'Session events: ' . json_encode($entries) . "\n";

    $client->unsubscribe($sub);
} finally {
    $client->close();
}
```
</Tab>
</Tabs>

## What Each Step Demonstrates

1. **Cohesive entity ownership:** User info, preferences, cart items, credits, and the activity stream all live under `sessions.s1`. Deleting `sessions.s1`—or letting its 30-minute sliding `idle_ttl_ms` elapse—cleans up the entire subtree at once.
2. **Native structured values:** Every official SDK encodes and decodes nested maps, arrays, integers, strings, sets, and timestamps directly into Tremula's restricted CBOR wire format—no manual JSON serialization required.
3. **Server-side filtering:** `sessions.s1.cart[?(@.qty > 1)].sku` avoids transferring the whole cart to your application just to find items with quantity greater than 1.
4. **Atomic multi-path invariants:** Because every path in the checkout batch sits under `sessions.s1` (the same ownership root), Tremula checks all guards and executes all three commands under one slot lock—and rolls back every mutation if any command fails.
5. **Multiplexed push events:** Watching `sessions.s1` receives change notifications on the exact same connection used for reads and writes, with bounded timeout reads avoiding polling or arbitrary sleeps.

## Next Steps

- Understand all 14 stored node types in [The Tree & Data Types](/guides/data-model/).
- Before scaling `sessions` across a cluster, read [Designing Your Tree](/guides/designing-your-tree/) to pick the right `shard_depth`.
- When moving to a multi-node cluster, see `ClusterClient` in [Clients, Shell & Prepared Paths](/guides/clients/).
