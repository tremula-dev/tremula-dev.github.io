---
title: Wire Protocol Specification
description: Normative specification of Tremula's 8-byte binary framing, restricted CBOR payloads, Binary Path IR ("PI") and prepared handles ("PH"), schema-verified operation tables, slot-routing rules, and hex test vectors.
---

This document defines the protocol between Tremula clients and servers. It is meant to be
enough to write a client without reading the server's source. `spec/protocol_spec.cr` checks
the operation tables and the test vectors below against the implementation.

"Must" marks a requirement. Multi-byte integers in the header are big-endian.

:::tip[SDK Implementer's Reading Path]
Building a client library in Go, Rust, TypeScript, Python, or Ruby? Read the sections in this order to get a working client quickly:
1. [Transport](#transport) & [Frames](#frames) — 8-byte binary header and payload limits.
2. [Payloads](#payloads) & [Connecting](#connecting) — restricted CBOR profile, `ping`, `hello`, and `auth`.
3. [Ids](#ids) & [Ordering](#ordering) — request/response multiplexing and out-of-order replies.
4. [Errors](#errors) — error frame payloads and connection-level (`id = 0`) errors.
5. [Operations](#operations) & [Test vectors](#test-vectors) — verify your encoder/decoder against exact byte vectors.
6. [Subscriptions](#subscriptions) — `Push` frames and `END_OF_STREAM` handling.
7. [Paths](#paths) *(optional optimization)* — Binary Path IR (`"PI"`) and prepared handles (`"PH"`).
8. [Cluster](#cluster) & [Write ids](#write-ids) *(for topology-aware cluster clients)* — you can safely skip [Between nodes](#between-nodes), which documents cluster-internal peer-to-peer commands only.
:::

## Transport

The protocol runs over any reliable byte stream: TCP (default port 7420), TLS over TCP, or a
Unix socket. The client opens the connection and may send requests immediately.

## Frames

Everything sent in either direction is a frame: an 8-byte header, then the payload.

```
 0        1        2        3        4        5        6        7
+--------+--------+--------+--------+--------+--------+--------+--------+
|ver|type| flags  |       id        |          payload length           |
+--------+--------+--------+--------+--------+--------+--------+--------+
```

| Field | Size | Meaning |
|---|---|---|
| version | high 4 bits of byte 0 | `1` |
| type | low 4 bits of byte 0 | see below |
| flags | byte 1 | see below |
| id | bytes 2-3 | matches replies and pushes to requests |
| payload length | bytes 4-7 | payload size in bytes, not counting the header |

The payload is at most 64 MiB (67108864 bytes). When the server requires authentication, the
limit is 64 KiB until the connection has authenticated.

| Type | Name | Sent by | Payload |
|---:|---|---|---|
| 1 | Request | client | `[op, path?, value?, opts?]` |
| 2 | Response | server | the result, any value |
| 3 | Error | server | `{"code": text, "message": text}` |
| 4 | Push | server | an event map |

| Flag | Name | Allowed on | Meaning |
|---:|---|---|---|
| `0x01` | NO_REPLY | Request | Send neither a Response nor an Error |
| `0x02` | reserved | - | Reserved for payload compression |
| `0x04` | FORWARDED | Request | Sent by a cluster node; the receiver must not route it onward |
| `0x08` | END_OF_STREAM | Push | The last frame of this subscription |

A receiver must treat an unknown version or type, or a flag that isn't allowed on the frame's
type, as a [protocol error](#errors).

### Ids

The client chooses the id of each request, and the reply carries the same id. An id is free
again once its reply has arrived or, for a subscription, once the subscription has ended. A
client must not reuse an id before that. If it has sent `unsubscribe` for one, it must wait for the reply to that, too,
even if the subscription has ended by itself meanwhile: the request would end what has the id by then. This allows 65535 requests in flight per connection.

Id 0 is reserved. NO_REPLY requests must use it, no other request may, and an Error frame with
id 0 is about the connection as a whole.

### Ordering

The server starts the requests of one connection in the order they were sent, and each sees the
effects of those before it. **Replies can arrive in a different order.** A write that waits for
[confirmation](#consistency), or a request that takes a while, such as `save`, doesn't hold up the
replies to requests after it. Clients must match replies by id.

Requests about plugins (`plugin.*`) of one connection only start once the one before is done, because each may depend
on that. No other request waits for them.

## Payloads

Payloads are [CBOR (RFC 8949)](https://www.rfc-editor.org/rfc/rfc8949), restricted to:

| Value | CBOR | Notes |
|---|---|---|
| null | `null` | `undefined` is accepted and read as null |
| bool | `true`, `false` | |
| int | major types 0 and 1 | Must fit in a signed 64-bit integer |
| float | half, single, or double | The server always sends doubles |
| text | major type 3 | Must be valid UTF-8 |
| bytes | major type 2 | |
| array | major type 4 | |
| map | major type 5 | Keys must be text, without duplicates |
| set | tag 258 on an array | |
| time | tag 0 on RFC 3339 text | Tag 1 (epoch seconds, int or float) is also accepted |

Lengths must be definite. Other tags and simple values are rejected, as are bytes after the
end of the payload. Requests may nest at most 128 levels deep. Encoders don't have to use the
shortest form of a length or integer, though the server does.

### Requests

A request is an array of 1 to 4 elements: the operation, path, value, and options map. Trailing
elements that are null should be left off. An element or option that is null is the same as one
that is absent, so null can't be stored at a path.

The [operation tables](#operations) list what each operation accepts. The server rejects
unknown operations with `UNKNOWNOP`, and a missing, unexpected, or mistyped argument or an
unknown option with `BADREQUEST`, before executing anything.

### Consistency

This only matters if the server is a node of a [cluster](#cluster). Each path belongs to one slot,
which has a primary, the node that applies its writes, and usually replicas on other nodes.

Every operation on data accepts the option `consistency`, a text. The tables below don't repeat it.
For operations that can write, it says what has to happen before the reply:

| `consistency` | The write is |
|---|---|
| `eventual` | applied by the primary. It is on its way to the replicas and the object store. A crash of the primary at this moment can undo it |
| `replicated` | also applied by every replica that is in sync or, if there is none, stored in the object store |
| `durable` | also stored in the object store |

The default is up to the server's configuration, and normally `durable`. An operation inside a
batch can't have its own; the option belongs on the batch.

For operations that only read:

| `consistency` | The read is answered by |
|---|---|
| `eventual` | the primary or a replica. A replica that hasn't been up to date for a while (a second by default) isn't used, unless nothing else can be reached |
| `primary` | the primary, so it sees every write that has been replied to |

`eventual` is the default. A read always sees the writes that were sent through the same node before
it. The writes of others may appear a little later on replicas than on the primary. Reads can see
writes that aren't confirmed yet, and which a crash can still undo.

A server that isn't part of a cluster rejects `replicated` and `durable` writes.

A write that can't be carried out or confirmed at the moment, because a node has failed for example,
is not an error yet. The reply comes once another node has taken over and the write is done. It only
fails

- with `NOSTORE` if it needs the object store, but that can't be reached. That is any `durable` write, a
  `replicated` one without a replica, and every write to a slot whose primary is gone. The server decides
  how long to try, 2 seconds by default. After that, further writes fail at once
- with `TIMEOUT` if it couldn't be confirmed for another reason, such as a network split, after 15 seconds
  by default

Unless the message says that it had no effect, a write that has failed may still take effect. To find out, or
to make sure of it, repeat it with the same `write_id`.

Requests on the same
connection for the same slot are carried out in the order they were sent, including reads, even if some
have to be repeated because a node fails. Those for other slots don't wait, so replies can arrive in a different order. A server may stop reading from a
connection while many of its writes are waiting.

Reads that need the primary fail with `TRYAGAIN` if there is none for several seconds. A write
fails with `TRYAGAIN` if the node is shutting down; like after a lost connection, it is unknown then
if it took effect.

### Write ids

After a lost connection, a client can't know which of its writes without a reply took effect. To
repeat them without applying any twice, it gives each write the option `write_id`, an array:

| Element | Type | Meaning |
|---|---|---|
| session | text | 1 to 64 bytes that no other client uses, such as a random number |
| number | int | different for each write of the session, and increasing |
| oldest | int | the lowest number that the client may still repeat, at most `number` |

The client repeats the write with the same session, number, and arguments, on any node. If the write
took effect before, it isn't applied again, and the reply is the same as the first one. If it had no
effect the first time, because it failed or changed nothing, it is carried out as if it were new.

`oldest` lets the server forget results. A write with a number below the `oldest` of a later one is
rejected with `ERR`. The server also forgets sessions that haven't written to a slot for an hour, or
earlier if there are more than 4096 for one slot. Results are kept for each slot separately, so it is
best to use a session for each slot, or else a slot that is waiting keeps `oldest` from advancing for
all of them.

A `write_id` is only for operations that can write. An operation inside a batch can't have its own.
A server that isn't part of a cluster rejects it, because it wouldn't recognise the repetition.

## Paths

The store is one tree, and a path says where in it an operation applies. `.` is the root.

A text path starts with simple keys: one or more of `A-Z a-z 0-9 _ -`, separated by dots, as in
`sessions.550e8400-e29b-41d4-a716-446655440000.cart`. An expression in
`pathological` syntax may follow, for list indexes
(`items[0]`), wildcards, recursive descent (`a..name`), and filters. A path has at most 128
segments. Operations that write need a path without wildcards, recursive descent, or filters.

### Pre-compiled Binary Path Plans and Prepared Handles

Instead of CBOR text, the `path` element of a request may be CBOR **bytes** (major type 2) in one
of two forms:

- **Pathological Binary IR (`"PI"`, `0x50 0x49 ...`):** A pre-parsed canonical binary plan encoded
  according to `pathological`'s `IR_SPEC.md` (v1). Key-only plans execute zero-copy directly from
  the frame buffer; complex and parameterized plans (`$0`, `$1`, ...) skip text parsing on the
  server and safely address arbitrary UTF-8 keys (including keys containing `.`, `[`, or spaces)
  without path injection.
- **Prepared path handle (`"PH"`, 6 bytes `0x50 0x48 <u32_be>`):** A connection-scoped handle
  returned by `path.prepare`. Handles remain valid for the lifetime of the connection (up to 256
  per connection, oldest evicted first) and are automatically materialized when forwarded across
  cluster nodes.

When a binary plan or prepared handle contains parameter slots (`$0`, `$1`, ...), pass their
positional values in the request option `params` (an array of text, int, float, bool, or null).
Supplying `params` with a plain text path fails with `BADREQUEST`.

Keys with characters outside `[A-Za-z0-9_-]` can exist inside a stored map; text paths cannot name
them directly, but pre-compiled binary plans (or `$N` key parameters) can address them safely. A
client building text paths from untrusted text must still validate simple keys or use a
parameterized binary plan instead.
  In a cluster, only `get`, `exists`, `type`, `set`, `merge`, `del`, `incr`, and `decr` can write or read at
  such a key. Other writes fail with `INVALIDPATH`.

## Errors

An Error frame with the id of a request means that the request failed. The connection stays
usable.

| Code | Meaning |
|---|---|
| `BADREQUEST` | The payload is not valid CBOR as restricted above, or the arguments don't fit the operation |
| `UNKNOWNOP` | No such operation |
| `INVALIDPATH` | The path is malformed, or not allowed for this operation |
| `UNKNOWNPLAN` | The prepared path handle (`"PH"`) is unknown or expired on this connection |
| `WRONGTYPE` | The value at the path has the wrong type for this operation |
| `NOAUTH` | Authentication is required, or the token is not valid |
| `NOPERM` | The token doesn't permit this operation on this path |
| `REFUSED` | A method has refused, or a gate, because the result would not be valid. The message starts with a code of its own. See [Gates](../../guides/gates/) |
| `DENIED` | A gate doesn't let the user with this identity do this with this object |
| `GATEFAILED` | A gate couldn't decide, so nothing has happened |
| `GATELIMIT` | The request is about more objects than gates can look at. It has to be split up |
| `NOGATE` | The node doesn't have a gate or a class that the data needs |
| `BADPLUGIN` | A component or its settings can't be used, or there is no such plugin. Nothing has changed |
| `INVALIDDATA` | A new gate would refuse what is there already. Nothing has changed |
| `NOTREADY` | A node couldn't load a new plugin in time. Nothing has changed |
| `SWITCHING` | Somebody else is changing the plugins, or this change was cancelled |
| `OOM` | The memory limit was reached |
| `CROSSSLOT` | The paths of one request belong to different slots |
| `BUSYGROUP` | The consumer group already exists |
| `NOGROUP` | No such consumer group |
| `TRYAGAIN` | There is no primary at the moment. See [Consistency](#consistency) |
| `NOSTORE` | The object store can't be reached, so the write isn't persistent. See [Consistency](#consistency) |
| `TIMEOUT` | The write couldn't be confirmed in time. See [Consistency](#consistency) |
| `NOREPLICAS` | The server isn't part of a cluster, so there can't be `replicated` writes |
| `TOOBIG` | The result doesn't fit in a frame, or the request is larger than this server allows (`--max-request-bytes`) |
| `BUSY` | The server has as many clients as it is allowed to have. It closes the connection |
| `ERR` | Anything else |

Clients must accept codes that aren't listed here. Messages are for people and may change.

A protocol error is one that leaves no trustworthy frame boundary or id: a malformed header, a
payload over the limit, a frame type the receiver shouldn't get, or a violation of the rules for
id 0. The server sends an Error frame with id 0 and code `PROTOCOL`, then closes the connection.

## Connecting

A handshake is optional. `hello` returns what a client may want to know, and authenticates if
given a `token`:

| Key | Meaning |
|---|---|
| `server`, `version` | `"tremula"` and the server's version |
| `wire_version` | `1` |
| `encoding` | `"cbor"` |
| `max_frame_bytes` | the payload limit after authentication |
| `slots` | the number of slots |

If the server requires authentication, everything except `hello`, `auth`, and `ping` fails with
`NOAUTH` until `hello` or `auth` succeeds. Connections that send nothing for 10 seconds before that are
closed, and so are those whose token is taken away or gets other permissions. A token grants read, write, call, subscribe, and admin
permission by path prefix. Every path a request touches is checked, including `sources`
and the operations and guards of a batch.

### Identities

Any request of a client can have the option `identity`: on whose behalf the application sends it. It can be any value except null, of at most 8 KiB as CBOR, and only
means something to [gates and methods](../../guides/gates/#identities). Without it, a request is from the application itself, which gates don't restrict. With it, operations
that need admin permission for the server or the cluster fail with `NOPERM`, whatever the token is. Null is
`BADREQUEST`, and so is an identity on an operation inside a batch. Subscriptions keep theirs. A token still allows the same as without an identity.

## Operations

In the tables, `?` after a type marks an optional value. `any` is any non-null value and
`number` is an int or float. `yes` in the path column means that a path is required.

### Tree

| Operation | Path | Value | Options | Result |
|---|---|---|---|---|
| `get` | yes | - | - | the value; expressions that can match several nodes return an array; null if missing |
| `get_meta` | yes | - | - | `{value, version, type, pttl, approx_bytes}`, or null |
| `set` | yes | any | `ttl_ms` int, `idle_ttl_ms` int, `expires_at` time, `nx` bool, `xx` bool, `keep_ttl` bool, `if_version` int | bool: false if `nx`, `xx`, or `if_version` prevented the write |
| `merge` | yes | any | `ttl_ms` int, `expires_at` time | bool. Deep-merges a map into the map at the path |
| `del` | yes | - | - | int: number of nodes removed, not counting descendants |
| `exists` | yes | - | - | bool |
| `type` | yes | - | - | text, `"none"` if missing |
| `children` | optional | - | - | array of child keys |
| `incr` | yes | int? | - | int: the new value. The value is the amount, 1 if absent |
| `decr` | yes | int? | - | int: the new value. The value is the amount, 1 if absent |
| `incr_float` | yes | number | - | float: the new value |
| `toggle` | yes | - | - | bool: the new value |
| `expire` | yes | - | `ttl_ms` int, `idle_ttl_ms` int, `expires_at` time | bool: false if missing. One of the options is required |
| `persist` | yes | - | - | bool: whether there was an expiry to remove |
| `touch` | yes | - | - | bool: false if missing. Restarts the idle TTLs that apply to the path |
| `pttl` | yes | - | - | int: milliseconds left, -1 without expiry, -2 if missing |
| `batch` | optional | array | `guards` array | `{committed: true, results}` or `{committed: false, failed_guard}`; see [Batches](#batches) |
| `call` | yes | map? | - | whatever the method answers. The path is that of the object and the name of the method, the value its arguments; see [Objects](../../guides/objects/) |

`ttl_ms` is a time to live from now. `expires_at` is absolute, and wins if both are given.
`idle_ttl_ms` restarts whenever the node or something below it is accessed. When a node expires
or is deleted, everything below it goes too. `if_version` is the `version` from `get_meta`.

#### Batches

The value of `batch` is an array of requests, each in the same form as a request payload. All
paths must be in one slot, which is guaranteed if they share an ownership root. Operations that
can't run in a batch are `call`, `children`, `batch` itself, and those under Subscriptions, Secondary
indexes, Connection and server, and Cluster.

`guards` is an array of `{"path", "op", "value"}` maps, checked before any operation runs. `op`
is `exists` (the default), `not_exists`, `version`, `==`, `!=`, `<`, `<=`, `>`, or `>=`. If one
doesn't hold, nothing runs and `failed_guard` is its index.

A batch is atomic. Other clients see all of its changes or none. If an operation fails, its error is
the reply, and everything before it is undone.

### Ownership roots and slots

Data is divided by ownership root: the first key of a path, or more where a
[shard depth](#connection-and-server) says so. Everything below an ownership root is in one slot.
Reads above the ownership roots, such as `get` of `.`, combine all slots, which isn't a snapshot of
one moment. So do `del`, `flush`, and `set` or `merge` of a map, which aren't atomic across slots: they
replace, delete, or merge each child on its own. Other writes there fail with `INVALIDPATH`.

### Leases

| Operation | Path | Value | Options | Result |
|---|---|---|---|---|
| `lease.acquire` | yes | text | `ttl_ms` int (required) | `{acquired: true, owner, fence, expires_at}` or `{acquired: false, owner, ...}`. The value is the owner |
| `lease.renew` | yes | int | `ttl_ms` int (required) | `{renewed: true, fence, expires_at}` or `{renewed: false}`. The value is the current fence; the result has a new one |
| `lease.release` | yes | int | - | bool. The value is the current fence |

### Lists, sets, and sorted sets

| Operation | Path | Value | Options | Result |
|---|---|---|---|---|
| `list.push` | yes | array | `left` bool | int: the new length |
| `list.pop` | yes | - | `left` bool | the element, or null |
| `list.range` | yes | - | `start` int, `stop` int | array. `start` and `stop` are inclusive, negative counts from the end |
| `list.len` | yes | - | - | int |
| `set.add` | yes | array | - | int: members added |
| `set.rem` | yes | array | - | int: members removed |
| `set.members` | yes | - | - | set or array of members |
| `set.is_member` | yes | any | - | bool |
| `set.card` | yes | - | - | int |
| `zset.add` | yes | array | - | int: members added. The value holds `[member, score]` pairs |
| `zset.rem` | yes | array | - | int: members removed |
| `zset.score` | yes | any | - | float or null |
| `zset.rank` | yes | any | `reverse` bool | int or null |
| `zset.range` | yes | - | `start` int, `stop` int, `reverse` bool | array of `{member, score}` |
| `zset.range_by_score` | yes | - | `min` number, `max` number, `limit` int, `reverse` bool | array of `{member, score}` |
| `zset.incr` | yes | any | `delta` number (required) | float: the new score. The value is the member |
| `zset.card` | yes | - | - | int |
| `zset.pop_min` | yes | - | `count` int | array of `{member, score}` |
| `zset.pop_max` | yes | - | `count` int | array of `{member, score}` |

### Streams

| Operation | Path | Value | Options | Result |
|---|---|---|---|---|
| `stream.add` | yes | any? | `id` text, `max_len` int, `max_age_ms` int | text: the entry id |
| `stream.range` | yes | - | `start` text, `end` text, `count` int | array of `{id, payload}` |
| `stream.len` | yes | - | - | int |
| `stream.trim` | yes | - | `max_len` int, `max_age_ms` int | int: entries removed |
| `stream.group.create` | yes | - | `group` text (required), `start` text, `mkstream` bool | bool. `start` is an entry id or `"$"` (the default, only new entries) |
| `stream.group.read` | yes | - | `group` text (required), `consumer` text (required), `count` int | array of `{id, payload}` |
| `stream.group.ack` | yes | array | `group` text (required) | int: entries acknowledged. The value holds entry ids |
| `stream.group.pending` | yes | - | `group` text (required), `consumer` text | array of `{id, consumer, delivered_at, deliveries}` |

Entry ids have the form `milliseconds-sequence`.

### Bloom filters, HyperLogLogs, time series, and bitmaps

| Operation | Path | Value | Options | Result |
|---|---|---|---|---|
| `bloom.add` | yes | array | `capacity` int, `error_rate` number | int: items that were not present |
| `bloom.exists` | yes | any | - | bool |
| `bloom.info` | yes | - | - | `{layers, count, capacity, bytes}`, or null |
| `hll.add` | yes | array | - | bool: whether the estimate may have changed |
| `hll.count` | yes | - | - | int |
| `hll.merge` | yes | - | `sources` array (required) | int: the merged count |
| `ts.add` | yes | number | `timestamp_ms` int, `max_age_ms` int, `max_len` int | `[timestamp_ms, value]` |
| `ts.range` | yes | - | `from_ms` int, `to_ms` int | array of `[timestamp_ms, value]` |
| `ts.latest` | yes | - | - | `[timestamp_ms, value]`, or null |
| `ts.aggregate` | yes | - | `agg` text, `bucket_ms` int (required), `from_ms` int, `to_ms` int | array of `[bucket_start_ms, value]`. `agg` is `avg` (default), `sum`, `min`, `max`, `count`, `first`, or `last` |
| `ts.len` | yes | - | - | int |
| `bit.get` | yes | - | `offset` int (required) | int |
| `bit.set` | yes | int | `offset` int (required) | int: the previous bit. The value is 0 or 1 |
| `bit.count` | yes | - | `start` int, `end` int | int. `start` and `end` are byte offsets |
| `bit.op` | yes | - | `op` text (required), `sources` array (required) | int: length of the result in bytes. `op` is `and`, `or`, `xor`, or `not` |

### Subscriptions

| Operation | Path | Value | Options | Result |
|---|---|---|---|---|
| `stream.follow` | yes | - | `after` text, `node` text | `{path}`. `after` is an entry id to replay from, or `"$"` (the default) for new entries only |
| `watch` | optional | - | `node` text | `{path}`. Without a path, the whole tree |
| `live_query` | yes | - | `node` text | `{path}`. Re-runs the query whenever anything changes under the leading simple keys of `path` |
| `unsubscribe` | - | int | - | bool: false if there was no such subscription. The value is the subscription id |

The option `node` is for [nodes only](#between-nodes).

A subscription is identified by the id of the request that opened it:

1. The server replies with a Response (or an Error, in which case there is no subscription).
2. It then sends Push frames with that id. History from `stream.follow` and the `initial` event
   of `live_query` come before live events.
3. The subscription ends in one of two ways:
   - The client sends `unsubscribe`. Pushes may arrive until its Response; none do after it.
   - The server sends a Push with END_OF_STREAM, whose event is `closed`.

A connection can only end its own subscriptions. They all end when it closes.

Every event has `kind`, `event`, and `path`:

| `kind` | `event` | Other keys |
|---|---|---|
| `stream` | `entry` | `id`, `payload` |
| `watch` | `change` | `op`: the operation; `value`: for some operations, the value written or the result |
| `live_query` | `initial`, `update` | `value`: the result of the query |
| any | `closed` | `reason` |

| `reason` | Meaning |
|---|---|
| `del`, `flush`, `expired` | What was being followed was deleted, or expired |
| `moved` | Another node has become the primary for the path |
| `lagged` | The client read too slowly and events were dropped. Everything before this event was delivered |
| `failed` | The query of a `live_query` could not be run again after a change, so its last result may be outdated. Or it couldn't be found out whether the user that the request is for may see a change |
| `refused` | That user may not follow this any more |
| `node_lost` | The connection to the cluster node that owns the path was lost |

After `lagged`, `moved`, or `node_lost`, a client can resume a stream without a gap by following it again
with `after` set to the last id it saw, as long as the entries haven't been trimmed. For `watch`
it has to read the current state again.

A `watch` reports changes at, below, and above its path, since replacing or deleting a parent
changes everything under it. The event's `path` is the one that changed.

When a node of the tree expires or is evicted, watchers get a `change` with the `op` `expired`, and
its `path`. That happens when the server removes it, usually a fraction of a second after the time.
Announcements are not kept, so a subscriber that isn't connected misses them.

### Secondary indexes

| Operation | Path | Value | Options | Result |
|---|---|---|---|---|
| `index.create` | yes | - | `name` text (required), `field` text (required) | the index description. Indexes `field` of every child of the path |
| `index.drop` | - | - | `name` text (required) | bool |
| `index.list` | - | - | - | array of index descriptions |
| `index.query` | - | any | `name` text (required), `include_values` bool | array of paths, or a map of path to value with `include_values` |

### Connection and server

| Operation | Path | Value | Options | Result |
|---|---|---|---|---|
| `hello` | - | - | `token` text | see [Connecting](#connecting) |
| `auth` | - | text | - | `{authenticated: true, name}`. The value is the token |
| `path.prepare` | yes | - | - | bytes: 6-byte connection-scoped handle (`"PH"`) for the compiled path or binary IR plan |
| `ping` | - | any? | - | the value, or `"pong"` |
| `info` | - | - | - | map of server statistics |
| `metrics` | - | - | - | map of request metrics. In a cluster, it has `salvaged_writes`, `conflicting_writes`, and `abandoned_writes`, too: see [Writes that were left behind](#writes-that-were-left-behind) |
| `dbsize` | - | - | - | int: number of root keys |
| `flush` | - | - | - | true. Removes everything |
| `gate.check` | optional | - | `examples` int, `slot` int, `after` text, `plugins` array, `term` int, `since` int | `{checked, refused, failed, problems}`. Asks the gates whether they would accept the objects at or below the path as they are, and changes nothing. `problems` describes up to `examples` of them, by default 20, as `{path, gate, code, problem}`. All but `examples` are for nodes among each other. See [Gates](../../guides/gates/) |
| `plugin.put` | - | any | - | `{digest, bytes}`. Stores a component or settings: bytes or text, at most 16 MiB |
| `plugin.attach` | - | - | `pattern` text (required), `name` text (required), `component` text, `settings` text, `mode` text, `instructions` int, `isolated` bool, `former` bool, `force` bool | `{digest, changed, unconfirmed}`, and `before` and `late` if there was something to check. What isn't given stays as it is, also with another `component`. An empty text for `settings` removes them. `former` takes the version before the last change. If `late` couldn't be finished, it has `incomplete`, a text that says why. See [Gates](../../guides/gates/#attaching-it) |
| `plugin.detach` | - | - | `pattern` text (required), `name` text (required) | `{changed, unconfirmed}` |
| `plugin.list` | - | - | - | `{plugins, stored, pending}`. The last one is only there during a change |
| `plugin.prune` | - | - | - | `{deleted}`: the hashes of what was neither attached, nor a former version, nor pending |
| `save` | - | - | `all` bool | int: slots saved. Writes complete copies of the slots that have changed to the object store. This happens by itself from time to time. With `all`, it writes or checks all of them, and replaces what is damaged there |
| `memory.usage` | yes | - | - | int: approximate bytes, or null |
| `memory.stats` | - | - | - | `{used_bytes, expiry_entries}` |
| `memory.top` | - | - | `limit` int | array describing the largest subtrees |
| `shard.set_depth` | yes | int | - | true. The value is how many leading keys form an ownership root under the path. Fails if there is data at the path |
| `shard.del_depth` | yes | - | - | bool. Fails if there is data at the path |
| `shard.rules` | - | - | - | map of prefix to depth |
| `shard.route` | yes | - | - | `{single_shard, slot, owner_key}` |
| `shard.stats` | - | - | - | array of `{id, used_bytes, expiry_entries}`. What the node that replies has in memory; the same goes for `info`, `metrics`, and `memory.stats` |

### Cluster

Clients can send any request to any node, which passes it on if needed. A client can save that step
by sending requests to the right node itself: `cluster.topology` tells which node has which slot, and
the slot of a path follows from it:

1. Of the prefixes in `rules` that the path starts with (key by key), take the longest. Its depth, or
   `default_depth` if there is none, is the number of leading keys that form the ownership root. A
   path with fewer keys belongs to no single slot.
2. Join these keys with a zero byte, and hash that with 64-bit FNV-1a.
3. The slot is the hash modulo `slot_count`.

With 256 slots, a `default_depth` of 1, and the rule `sessions` = 2:

| Path | Ownership root | Slot |
|---|---|---:|
| `counter` | `counter` | 99 |
| `users.42.name` | `users` | 51 |
| `sessions.s1.user` | `sessions.s1` | 140 |
| `sessions.s2` | `sessions.s2` | 165 |

| Operation | Path | Value | Options | Result |
|---|---|---|---|---|
| `cluster.topology` | - | - | - | see below |
| `cluster.drain` | - | text? | - | `{node, leaving}`. Moves everything off a node before it is shut down. The value is the node's name, by default the receiving node |
| `cluster.upgrade` | - | - | - | `{format, waiting_for}`. Uses the newest format that all nodes know. `waiting_for` has the names of those with an older version, if there are any. See [Versions](#versions) |

These need admin permission on `*`. The topology is a map:

| Key | Meaning |
|---|---|
| `epoch` | grows with every change |
| `format` | the format that the cluster uses |
| `node` | the id of the node that replied |
| `nodes` | map of node id to `{name, host, port, tls_name, leaving, suspended, version, formats}`. `tls_name` is what the certificate of the node is for, or null if that is its `host`. `formats` has the oldest and the newest format that it knows. A suspended node didn't respond to the others. Don't send requests to it, and don't wait for its replies |
| `slots` | array with a `{primary, term, in_sync, learners}` for each slot. `primary` is a node id, or null; `in_sync` has the ids of the replicas |
| `slot_count`, `replication_factor`, `default_depth` | the cluster's settings |
| `rules` | map of prefix to shard depth |

A client that keeps the topology should ask for it again after an error, a `moved`, or a `node_lost`.
Sending a request to the wrong node isn't an error. If a node takes longer than usual to reply, ask
another one for the topology: when the node has been replaced, repeat the requests that it hasn't
answered, with the same `write_id`s.

#### Between nodes

:::note[Cluster-internal only]
The commands in this subsection are sent strictly between cluster nodes (requiring peer authentication) and are **not** needed when implementing a client SDK.
:::

The rest is for nodes only, and is not a stable interface. It may change with the format of the cluster
(see [Versions](#versions)). Nodes authenticate with a secret from a file, or by default with one that they
share through the object store. The FORWARDED flag is reserved for them, too. If a primary can't be
reached, they ask each other for a read with the `consistency` `outdated`, which any copy answers.

| Operation | Path | Value | Options | Result |
|---|---|---|---|---|
| `cluster.scatter` | - | array | `slots` array, `ids` array, `epoch` int (required), `primary` bool | `{slots, value}`: the slots it worked for, and their combined result. The value is a request. Reads have `slots`, writes have `ids` instead: `[slot, write_id]` for each slot |
| `cluster.write` | - | array | `slot` int (required), `consistency` text (required) | the results of the first writes: `[true, result]` or `[false, code, detail]` for each. The value has a pair of a request and its `write_id` for each write, and with plugins a third part, the [caller](#who-a-request-is-from). The primary carries them out in this order. It stops after one that changed nothing, since it doesn't remember those, or when it stops being the primary. The sender repeats the rest |
| `cluster.relay` | - | array | `to` text (required) | the result of the request in the value, which the receiver passes on to the node `to`. For nodes that can't reach each other directly |
| `cluster.ping` | - | - | `from` text (required), `to` text (required), `epoch` int (required), `permit` bool (required), `heard` map (required), `settled` int (required) | `{epoch, permit, healthy, heard}`. `healthy` is whether the receiver can reach the object store. Nodes need permits from a majority to act as primaries. `heard` maps each other node to the ms since it last showed that it is alive, or to -1 if nothing runs at its address. `settled` is the last manifest for which everything the sender confirmed before it is stored |
| `cluster.prepare` | - | - | `to` text (required), `epoch` int (required), `ballot` array (required), `seal` bool | `{status}`: `ok`, `ahead`, `behind`, `ineligible`, or `outbid` (with the `round`). If the node has accepted a manifest for this epoch, there are its ballot as `accepted` and the `manifest`, too. First phase of electing manifest `epoch` |
| `cluster.accept` | - | any | `to` text (required), `epoch` int (required), `ballot` array (required), `bound` bool | `{status}`, as above, or `early` if permits have to run out first (with the time in ms as `wait`). Second phase. The value is the manifest. `bound` says that another node had accepted it already, so nothing else can be decided: the nodes that lose something by it get no more permits, even if they are back |
| `cluster.manifest` | - | any? | - | the manifest in effect. If there is a value, which is a newer manifest from the object store, the epoch in effect instead |
| `replica.append` | - | array | `from` text (required), `epoch` int (required), `echo` int (required), `complete` bool (required) | `{at, epoch, slots}`. The value has a `[slot, term, prev_seq, prev_term, stored, writes, journal, since, committed]` for each slot. With `journal`, a node that has no copy keeps just the writes after `stored`. `since` is the manifest since which the receiver has had its copy without a break; a receiver that knows of another one doesn't confirm anything. `committed` is up to where all copies have the writes |
| `replica.salvage` | - | array | `slot` int (required), `term` int (required), `seq` int (required), `seqs` array (required), `confirmed` int | bool: whether the primary has them now. The value has writes that a slot went on without, and `seqs` their numbers. With an empty array, whether the primary has the write `seq` of `term`. Up to `confirmed`, clients were certainly told that the writes were done |
| `replica.load` | - | any | `from` text (required), `slot` int (required), `term` int (required), `transfer` int (required), `part` int (required), `parts` int (required), `seq` int (required), `last_term` int (required), `stored` int (required), `since` int (required) | text: `ok`, `retry`, or `stale`. The value is a part of a complete copy of a slot. Put together, the parts are `[data, tail]`: `tail` has the latest writes, which may not be stored yet |

With the option `node`, `stream.follow`, `watch`, and `live_query` end with `node_lost` when the
connection to that node fails. Nodes use it for subscriptions that they relay.

##### Who a request is from

If the manifest has plugins, a request that a node passes on has the option `caller`: `[kind, token, identity]`. `kind` is 1 for the application itself, 2 for a user
with an identity, 3 for the cluster (such as to free memory), and 4 for writes that are repeated after a split. `token` is the name of
the client's token, or null, and only kind 2 has an `identity`. Subscriptions have it from format 2 on, whether there are plugins or not.

A request of a node without it is from nobody that is known. If gates or methods have to do with it, it fails with `TRYAGAIN` and has no effect. This happens
when the sender doesn't know the manifest with the first plugin yet, so it tries again. Clients can't use the option (`BADREQUEST`).

##### Silent nodes

A node is replaced if a majority of the voters hasn't heard it for the failover timeout. So a link that
fails between two nodes replaces nobody. These two send their requests through a third one, and don't
keep copies of the same slots any more.

If a node was held up itself, for example on an overloaded machine, it doesn't count that time as silence of
the others. But nor does it forget how long they had been silent before.

A node that hasn't had permits from a majority for four times the failover timeout *withdraws*. It stops
answering for its slots, gives up its vote for the next manifest, stores everything it has, and then
writes a segment to the object store that says so, with the last manifest it had accepted. When the
voters that have withdrawn, sealed their votes, or lost their leases are so many that the rest is no
majority, no manifest can be elected any more, and a part that is left creates the next one in the object
store. Only one can succeed. If anything may have been elected before, it proposes that again.

Nodes that have crashed can't say that they have stopped. After 15 times the failover timeout, a part that
has withdrawn no longer waits for them, provided that the object store has no newer manifest. If there were a
majority elsewhere that can reach the object store, it would have replaced this part by then.

A node that was suspended has no say, so it can't do that. If it can't reach any voter for as long, it lifts
its own suspension in the object store. If the others are still there, they suspend it again as soon as they
see that. Otherwise, it goes on as above after the same time. The more often it was wrong, the longer it waits
before it tries again, up to a minute.

This is safe because nothing is in effect before it is in the object store:

- There is only one object for each manifest. An election just makes sure that the nodes that lose something
  have stopped before it is created.
- A `durable` write is confirmed by a segment. Segments of a node are numbered without gaps, and can't be
  overwritten. Before a slot is loaded from the object store, the next number of every suspended node is
  taken. So a node that doesn't know yet that it was replaced fails to store anything, and looks for the
  latest manifest.

A majority that can't reach the object store while another part can may confirm `replicated` writes until its
leases end, and answer `primary` reads. These writes are added afterwards, as described below.

A node that responds, but says that it isn't `healthy`, is replaced by the others if most of them are.

##### Which copies count

Besides `term`, `primary`, `in_sync`, and `backups`, the manifest has three epochs for each slot, all of
which are there because messages can arrive late:

| Name | Meaning |
|---|---|
| `held_since` | for each node with a copy, since when it has had it without a break. A confirmation from before doesn't count, because the node may have dropped its copy in the meantime |
| `backed_since` | since when the backups are the backups. They only vouch for writes that they got after that |
| `alone_since` | since when the primary has had the only copy, or 0. Nobody can take over from it until everything is stored, which its `settled` tells, or until its lease is over, or until it has been silent for 15 times the failover timeout |

When a slot is loaded from the object store, there can be several writes with the same number. Those that
were *stored* in the latest term count, whatever term they were made in, since a primary stores again
what it took over. Writes stored in an earlier term only count up to the first number that a later term
has something else for.

##### Writes that were left behind

A slot can go on without writes that only a node had which was cut off. When that node drops its copy, it
keeps them, and sends them to the primary with `replica.salvage` until it has confirmed that they are
safe. The primary adds those that it doesn't have, each once:

- Writes that add something are always made: `incr`, `decr`, `incr_float`, `toggle`, `list.push`,
  `set.add`, `stream.add`, `stream.group.create`, `stream.group.ack`, `zset.add`, `zset.incr`,
  `bloom.add`, `hll.add`, `hll.merge`, `ts.add`, and `bit.set`. A stream entry gets a new id if its
  stream has changed. `zset.add` leaves out members that have a score by now.
- All others, such as `set` and `del`, are only made if nothing else has changed that path since the
  slot went on. Otherwise they count as if they came before that change. `set` and `merge` with a map
  are looked at key by key.
- What a call has changed in an [object](../../guides/objects/) is only made as a whole, and only if nothing else has changed
  the object since the slot went on. After one call that is left out, so are the later ones of that object.
- Leases aren't restored.

`salvaged_writes` counts the writes that were added, `conflicting_writes` those of them that lost to a
newer change in part or as a whole. Every copy that was dropped returns its writes, but each write is only
applied and counted once.

A client that got no answer may have sent such a write again, which the slot knows from its `write_id` for
an hour. When a write comes back later than that, its client could have repeated it, and it isn't known to
be `confirmed`, it is left out if making it twice would do harm (`incr`, `decr`, `incr_float`, `toggle`,
`list.push`, `stream.add`, and `zset.incr`). `abandoned_writes` counts these.

##### The journal

Unless it runs with `--no-journal`, a node appends every write that it applies or receives to a file: a
replica before it confirms it to the primary, and a primary before it answers the client, whatever the
consistency. With `--journal-sync`, the primary also waits for its disk before a write counts as confirmed.
When all writes of a file are in the
object store or with another primary, it is deleted. The files start with a line that has `tremula-journal`, or `tremula-journal-N` for
format N from the second one on, a hash that identifies the cluster, and the id of the node. Records follow, each with its size and CRC-32.

A node that finds files when it starts does this before it joins:

1. It stores the writes in the object store as a segment, with the term that they are from, for all slots
   that are still in that term. Whoever loads the slot next finds them there.
2. It ends the leases of the runs that wrote the files. A lock on the directory makes sure that they are
   over. So nobody has to wait for these leases.

After that, it returns the writes to the primaries as described above. They already have most of them.

The manifest tells which nodes keep a journal. If a node with one is down, and so is everybody else who had
the latest writes of a slot, its lease only counts as over `--recovery-wait` after it has ended. That gives
it the time to come back. If it was stopped properly, or if it has been started again, the lease says so,
and nobody waits.

## Compatibility

Tremula hasn't been released, so anything here can still change without notice.

Clients must ignore map keys they don't know.

### Versions

What nodes store and what they tell each other has a *format*, a number that every version of Tremula
can increase. This is what makes it possible to replace the nodes of a running cluster one by one:

- The manifest has the format that the cluster uses, and for each node those that it knows. A node that
  doesn't know the format of the cluster can't join.
- Newer nodes keep to the format of the cluster. So the older ones understand everything, and it is still
  possible to go back to them.
- `cluster.upgrade` raises the format to the newest one that all nodes know. After that, older versions can't
  join any more. New features that need the format only work from then on.

Anything that an older version would misunderstand needs a new format: another meaning of something stored,
new write operations, or new fields that must not be ignored. A version knows all formats that it can read. If one is
too old, `tremula backup` and `tremula restore --newest-format` of a version in between bring the data into a newer one.

| Format | What is new |
|---|---|
| 1 | |
| 2 | [Objects](../../guides/objects/) and [gates](../../guides/gates/): `plugins` and [what goes with it](#what-the-manifest-knows-about-plugins) in the manifest, components in the object store, the operations `plugin.*`, the operations `object.apply` and `object.guard` in the log, a fourth part of the state of a slot, and between nodes the option `caller`, the caller in `cluster.write`, `call`, and `gate.check` |

These rules are for whoever changes any of this:

- **A new cluster uses format 1** unless it is started with objects or gates. A restored one uses the format of the backup, or the
  first one that its gates need. Nothing that is written in format 1 differs from what the first version writes.
- **What needs a format is refused below it.** A node with `--object-class` or `--methods-only` doesn't start if the
  cluster uses format 1, and says what to do.
- **All nodes in the manifest count** for `cluster.upgrade`, including those that are down, until their leases are over and
  they are removed. If such a node comes back later with an older version, it can't join. Like all manifests, the one with the new format needs a majority. The
  manifest itself is already stored in the new format, so an older version can't take part from that moment on.
- **What a version doesn't know, it never leaves out.** That goes for the format of an object or a journal, for
  keys of the manifest, for more parts in anything that is a list, for operations in the log, and for records of the journal.
  The node says what it has found, stops as if it had crashed, and exits with status 1. It doesn't change anything
  before that. (The first version does the same when it starts. If it is running, it only logs that and
  tries again, without having any slots.)
- A backup fails if the cluster gets another format while it is made.

#### What the manifest knows about plugins

`plugins` is a list with a map for each class or gate, whether all nodes have it or not:

| Key | Meaning |
|---|---|
| `pattern`, `name` | which objects it is for, and what it is called. There is only one with both |
| `component` | SHA-256 of the component in hex, or null for what is part of Tremula (`methods-only`) |
| `settings` | SHA-256 of its settings in hex, or null if there are none |
| `interfaces` | what it is there for: `object`, `expiry`, `change-gate`, `access-gate` |
| `mode` | `enforce` or `report` |
| `instructions`, `isolated` | the limits of a call |

The SHA-256 of this map in CBOR is the *digest* of the plugin. The components and settings are in `plugins/HASH-RANDOM` of the object store, in the [usual envelope](#objects).
`RANDOM` is new for each upload, so a name that was deleted is never used again. This way, a request to delete something can arrive as late as it likes: what was uploaded since then has another name.
Nodes only read what `uploads` names.

There are other keys along with it:

| Key | Meaning |
|---|---|
| `former_plugins` | the version before the last change of those in `plugins` that had one |
| `ready` | a map from the id of each node to the digests of what it can use, of those in `plugins` and `pending` |
| `pending` | a change that is going on, or null: its `id`, the `node` that takes care of it, all `plugins` as they are to be, and `problems`, a map from ids of nodes to why they can't use them |
| `uploads` | a map from the hash of each component and settings in `plugins`, `former_plugins`, and `pending` to its name in the object store, without `plugins/` |
| `cleanup` | what is just being deleted, or null: `node`, and `blobs`, a list of such names. No change may refer to these |
| `sole` | the name of the only node that the cluster has ever had, whose options are followed. Empty if there was none yet, and null if only commands count |

- `plugins` is only ever changed as a whole, by one manifest. A node takes the new list before it becomes the primary of anything because of
  the same manifest.
- **A change takes two manifests.** The first has it as `pending`, and each node puts in `ready` what it has loaded. The second replaces `plugins`, removes `pending`, and is only
  allowed if all nodes with slots are ready for all of it. An answer to `cluster.manifest` has the epoch that is in effect on that node, by which the change knows that a node goes by the second one.
- If the node with the change gives up, it removes `pending`. If it isn't in the manifest any more, or was silent for 30 seconds, the first voter does that. The same goes for `cleanup`, which is carried out first.
- **Only nodes that are ready for all `plugins` get slots**, unless there is none.
- A primary without exactly the version in the list refuses what an enforced plugin is about (`NOGATE`).
- A node checks what is there with `gate.check` and the option `plugins`, a list of digests, which may be of pending ones. The answer to that has the terms and versions of the slot, and with `term` and `since`,
  only what has changed after that is checked. Each answer is only about a part. If there is more, `last` is what to ask on `after`. A part ends after 2,000 objects, after 100 million units of work, or after half a second.

#### The state of a slot

Snapshots, copies for other nodes, and backups have the same list: the data, the ids of the last writes, which terms
there were, and from format 2 on, if there are any, the patterns of the objects from which only a class may remove what has expired.

### Objects

Everything in the object store starts with 20 bytes:

| Bytes | Meaning |
|---|---|
| 0-3 | `TRML` |
| 4-5 | the format |
| 6-7 | 0 |
| 8-11 | the size of the head. That is a part at the start of the data that can be read without the rest |
| 12-15 | CRC-32 of the data after the head |
| 16-19 | CRC-32 of the first 16 bytes and the head |

An object that isn't what its checksums say is read once more. If it is still wrong, nobody uses it. A slot
that needs it isn't loaded, rather than with something missing; all others are.

## Test vectors

Each is a complete frame, in hex. Spaces separate the header fields and the payload.

| Frame | Bytes |
|---|---|
| Request 1: `["ping"]` | `11 00 0001 00000006 816470696e67` |
| Response 1: `"pong"` | `12 00 0001 00000005 64706f6e67` |
| Request 2: `["get", "sessions.s1.user"]` | `11 00 0002 00000016 82636765747073657373696f6e732e73312e75736572` |
| Request 3: `["set", "sessions.s1.n", 5, {"ttl_ms": 60000}]` | `11 00 0003 0000001f 84637365746d73657373696f6e732e73312e6e05a16674746c5f6d7319ea60` |
| Response 3: `true` | `12 00 0003 00000001 f5` |
| Request 4: `["expire", "a", null, {"ttl_ms": 1000}]` | `11 00 0004 00000016 84666578706972656161f6a16674746c5f6d731903e8` |
| Request 0, NO_REPLY: `["incr", "hits"]` | `11 01 0000 0000000b 8264696e63726468697473` |
| Error 5: `{"code": "WRONGTYPE", "message": "not a list"}` | `13 00 0005 00000023 a264636f64656957524f4e4754595045676d6573736167656a6e6f742061206c697374` |
| Request 6: `["watch", "a"]` | `11 00 0006 00000009 826577617463686161` |
| Response 6: `{"path": "a"}` | `12 00 0006 00000008 a164706174686161` |
| Push 6: `{"kind": "watch", "event": "change", "op": "set", "path": "a.b", "value": 1}` | `14 00 0006 00000030 a5646b696e64657761746368656576656e74666368616e6765626f7063736574647061746863612e626576616c756501` |
| Push 6, END_OF_STREAM: `{"kind": "watch", "event": "closed", "path": "a", "reason": "lagged"}` | `14 08 0006 0000002e a4646b696e64657761746368656576656e7466636c6f7365646470617468616166726561736f6e666c6167676564` |
| Response 7: a set of `"a"` and `1.5` | `12 00 0007 0000000f d90102826161fb3ff8000000000000` |
| Response 8: 2026-01-02T03:04:05Z | `12 00 0008 00000021 c0781e323032362d30312d30325430333a30343a30352e3030303030303030305a` |
