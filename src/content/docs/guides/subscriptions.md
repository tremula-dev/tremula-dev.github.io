---
title: Live Subscriptions
description: Multiplexed real-time push subscriptions comparing stream.follow, watch, and live_query, with event shapes, backpressure, and disconnect recovery.
---

Tremula pushes real-time events over the **same TCP, TLS, or Unix connection** you use for ordinary commands. While one fiber listens to a subscription, other fibers can keep running `get`, `set`, `incr`, and `pipeline` calls over the same `Tremula::Client` without blocking.

## Comparing `stream.follow`, `watch`, and `live_query`

| Subscription | What It Tracks | History / Replay | Event Payload Shape | If Disconnected or Lagged |
|---|---|---|---|---|
| **`stream.follow`** | New entries appended to one `stream` path | **Yes** — replays entries strictly after `after` (`"0-0"` for all retained entries, a saved Stream ID, or `"$"` for live-only) | `{"kind" => "stream", "event" => "entry", "path", "id", "payload"}` | Re-subscribe with `after: last_seen_id` for gapless resume (as long as retention hasn't trimmed past it). |
| **`watch`** | Mutations and expirations at, below, or above a path (default `.`) | **No** — `watch` does **not** store history; only changes occurring after subscribing are pushed | `{"kind" => "watch", "event" => "change", "op", "path", "value"?}` | Re-subscribe and fetch fresh state with `get` to resynchronize. |
| **`live_query`** | Re-evaluated result of any query expression | **Initial snapshot** — immediately sends an `"initial"` event, then pushes `"update"` only when the result changes | `{"kind" => "live_query", "event" => "initial" \| "update", "path", "value"}` | Re-subscribe; the server immediately pushes a fresh `"initial"` snapshot. |

:::note[Subscriptions in a cluster]
Open subscriptions with `Tremula::Client` connected to **any** cluster node. If the target path belongs to another node—or spans multiple slots (like `watch(".")` or a multi-slot `live_query`)—the connected node transparently relays or fans out across all owning primaries and merges events onto your connection.
:::

## Following Streams (`stream.follow`)

`stream_follow` replays historical entries strictly after `after` and then streams new entries live without gaps or duplicates:

```crystal title="follow_stream.cr"
sub = client.stream_follow("jobs.events", after: "$")

# Write on the exact same multiplexed connection
client.stream_add("jobs.events", {"task" => "send_invoice", "order_id" => 101_i64})

# Receive deterministically with a timeout (no arbitrary sleeps)
if raw = sub.receive?(2.seconds)
  event = raw.as(Hash(String, Tremula::Value))
  if event["event"]? == "entry"
    puts "[#{event["id"]}] #{event["payload"]}"
  end
end

client.unsubscribe(sub)
```

To resume after a reconnect without missing events, save each `event["id"]` you process and pass it back as `after: last_id`.

## Watching Subtrees (`watch`)

`watch` emits a `"change"` event whenever any node at, below, or above the watched path is mutated or expires (`op: "set"`, `"incr"`, `"del"`, `"expired"`, etc.). Remember that `watch` does **not** buffer past history—subscribe before making changes or fetch a baseline snapshot right after subscribing:

```crystal title="watch_subtree.cr"
sub = client.watch("sessions.s42")

client.set("sessions.s42.views", 1_i64)
client.incr("sessions.s42.views")

2.times do
  break unless raw = sub.receive?(2.seconds)
  event = raw.as(Hash(String, Tremula::Value))
  puts "#{event["op"]?} at #{event["path"]?} -> #{event["value"]?}"
end

client.unsubscribe(sub)
```

Deleting, overwriting, flushing, or expiring an **ancestor** of a watched path also emits a `change` event (and closes any `stream.follow` beneath the removed subtree).

## Reactive Live Queries (`live_query`)

`live_query` tracks any read query expression—including wildcards, slices, filters, and projections. Tremula derives the watched subtree automatically from the leading keys of `query_path`, immediately pushes an `"initial"` snapshot, and re-evaluates the query whenever relevant data changes—emitting `"update"` **only when `event["value"]` actually changes**:

```crystal title="live_query.cr"
client.set(
  "sessions.s42.cart",
  [
    {"sku" => "book-1", "qty" => 1_i64},
    {"sku" => "pen-9",  "qty" => 3_i64},
  ],
)

sub = client.live_query("sessions.s42.cart[?(@.qty > 1)].sku")

# 1. First event is always the "initial" snapshot under `event["value"]`
initial = sub.receive?(2.seconds).not_nil!.as(Hash(String, Tremula::Value))
puts "Initial (#{initial["event"]}): #{initial["value"]}" # => ["pen-9"]

# 2. Mutating a matching item pushes an "update" event with the new result
client.incr("sessions.s42.cart[0].qty") # book-1 qty becomes 2 (> 1)

if raw = sub.receive?(2.seconds)
  update = raw.as(Hash(String, Tremula::Value))
  puts "Update (#{update["event"]}): #{update["value"]}" # => ["book-1", "pen-9"]
end

client.unsubscribe(sub)
```

## Handling Backpressure & Closed Subscriptions

Writers **never block** waiting for slow subscribers. Both the server (default queue capacity 256 events) and the client (`buffer_size: 64` by default) bound memory per subscription:

- If a consumer falls behind and its server queue fills, Tremula drops the overflow, increments `tremula_dropped_push_events_total`, and ends the subscription with an `END_OF_STREAM` event: `{"kind" => ..., "event" => "closed", "path" => ..., "reason" => "lagged"}`.
- On the client side, if the local `Channel` fills, `sub.lagged?` becomes `true` and `sub.receive?` returns `nil` once closed.
- Always check `sub.lagged?` (and handle `"event" => "closed"`) in long-running listener loops so you can reconnect and resync cleanly:

```crystal title="subscription_loop.cr"
def consume(client : Tremula::Client, path : String)
  sub = client.watch(path, buffer_size: 256)
  while raw = sub.receive?
    event = raw.as(Hash(String, Tremula::Value))
    if event["event"]? == "closed"
      puts "Subscription closed: #{event["reason"]?}"
      break
    end
    puts "Changed: #{event["path"]?} (#{event["op"]?})"
  end
  puts "Client lagged — resync state before re-subscribing" if sub.lagged?
end
```

## Next Steps

- Look up entities by nested field values in O(1) time with [Secondary Indexes](../indexes/).
- Read the subscription frame & `END_OF_STREAM` spec in the [Wire Protocol Specification](../../reference/protocol/#subscriptions).
