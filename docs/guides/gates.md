---
title: Gates
description: Validate changes and authorize users with your own WebAssembly plugins, attached to path patterns and replaced without a restart.
---

A *gate* is a WebAssembly plugin of yours that is attached to a path pattern such as `orders.*`. It decides about every object that matches:

- **`check-change`** sees what a write has made of an object, and can refuse it. Then nothing of the write has happened.
- **`authorize`** decides whether a user of your application may read or write an object, given what is in it.

One plugin can do both. What is valid, and how to find that out, is entirely up to its code: Tremula has no schema language. Gates run next to the data, so there is no extra round trip, and no client can get around them.

<Caution title="Prototype">
Gates and [objects with methods](/guides/objects/) are new, and details can still change. They need a server with an object store (`--store`; a local directory is enough for one node) and [storage format 2](#before-you-start).
</Caution>

## Before You Start

A new cluster uses storage format 1, which older versions can read, too. Plugins need format 2. Once all nodes run a version that has plugins, switch with:

```bash
tremula shell -e upgrade
```

Older versions can't join the cluster after that.

## Writing a Gate

A gate is a [WebAssembly component](https://component-model.bytecodealliance.org/) in any language that can build one. This one is in Rust. Create a library, and copy the interface [`object.wit`](https://github.com/tremula-dev/tremula/blob/main/src/tremula/objects/wit/object.wit) to `wit/`:

```toml title="Cargo.toml"
[package]
name = "order-gate"
version = "0.1.0"
edition = "2021"

[lib]
crate-type = ["cdylib"]

[dependencies]
wit-bindgen = "0.64"

[profile.release]
opt-level = "s"
lto = true
strip = true
panic = "abort"
```

```rust title="src/lib.rs"
wit_bindgen::generate!({
    path: "wit",
    generate_all,
    inline: "
        package example:orders;
        world order-gate {
            include tremula:object/gate@0.1.0;
            include tremula:object/access@0.1.0;
        }
    ",
});

use exports::tremula::object::{access_gate, change_gate};
use tremula::object::types::{Error, Value};
use tremula::object::{before, context, tree};

struct Gate;
export!(Gate);

fn refuse(code: &str, message: impl Into<String>) -> Result<(), Error> {
    Err(Error { code: code.into(), message: message.into() })
}

fn text(value: Value) -> Option<String> {
    if let Value::Text(text) = value { Some(text) } else { None }
}

impl change_gate::Guest for Gate {
    /// Orders have a total, and go from new to paid to sent.
    fn check_change(_: change_gate::Change) -> Result<(), Error> {
        if !tree::exists("")? {
            return Ok(()); // The order was deleted.
        }
        match tree::get("total")? {
            Value::Integer(total) if total >= 0 => {}
            _ => return refuse("total", "an order needs a total of 0 or more"),
        }
        let (old, new) = (text(before::get("state")?), text(tree::get("state")?));
        match (old.as_deref(), new.as_deref()) {
            (None, Some("new")) | (Some("new"), Some("paid")) | (Some("paid"), Some("sent")) => Ok(()),
            (old, new) if old == new && old.is_some() => Ok(()),
            _ => refuse("state", "an order goes from new to paid to sent"),
        }
    }
}

impl access_gate::Guest for Gate {
    /// Users may only read and write their own orders.
    fn authorize(_: access_gate::Access) -> Result<(), Error> {
        let owner = text(tree::get("owner")?);
        let user = context::identity().and_then(text);
        if owner.is_some() && owner == user {
            return Ok(());
        }
        refuse("not-yours", "this order belongs to somebody else")
    }
}
```

```bash
rustup target add wasm32-wasip2
cargo build --release --target wasm32-wasip2
cp target/wasm32-wasip2/release/order_gate.wasm .
```

[`order`](https://github.com/tremula-dev/tremula/blob/main/examples/objects/order/src/lib.rs) is a longer example that reads the whole order with `serde`, checks that its lines add up to the total, and stays fast for long orders.

### What a gate can see

| | |
|---|---|
| `tree.get`, `exists`, `children`, `kind`, `size`, `ttl`, `details` | The object. In `check-change`, it already has the change. Paths are relative to it, and `""` is all of it |
| `before.*` | The object without the change (only in `check-change`) |
| `change.paths`, `change.operation` | What was written to, and by which operation |
| `access.path`, `access.operation`, `access.writes` | What the user wants to do |
| `context.identity`, `context.token-name` | [The user](#identities), and the name of the application's token |
| `context.now` | The time |

A gate can't change anything, can't see other objects, and has no files, network, or lasting memory of its own.

<Tip title="Things that are easy to miss">
- **An object can begin with any field.** `set orders.8.note "hi"` creates an order that has only a note. Check required fields unless `before.exists("")`.
- **Gates aren't asked when something expires or is evicted.** If a field is required, refuse to let it expire: `ttl` and `details` show expiries.
- **Read only what you need**, so that a small change to a large object stays cheap. If `before.accepted()` is true, the object was valid before, and only `change.paths` have to be checked.
</Tip>

## Attaching It

```tremula-shell
> plugin attach orders.* order order_gate.wasm mode=report
> gates orders
> plugin attach orders.* order mode=enforce
```

`orders.*` is the pattern, and `order` a name for errors and metrics. These three steps introduce a gate safely:

1. **`mode=report`** refuses nothing. It counts and logs what it would refuse.
2. **`gates`** asks it about everything that is there already, and lists the problems.
3. **`mode=enforce`** checks all of that once more, and only takes effect if nothing is refused. Otherwise, nothing changes, and you get `INVALIDDATA`.

From then on:

```tremula-shell
> set orders.1 {"owner": "ann", "state": "new", "total": 20}
true
> incr orders.1.total -50
ERROR: REFUSED total: an order needs a total of 0 or more (gate order of orders.1)
> set orders.1.state sent
ERROR: REFUSED state: an order goes from new to paid to sent (gate order of orders.1)
> set orders.1.state paid
true
```

The clients have the same commands:

<Tabs sync="lang">
<Tab title="Crystal">
```crystal title="attach_gate.cr"
gate = client.plugin_put(File.read("order_gate.wasm").to_slice)
client.plugin_attach("orders.*", "order", gate, report: true) # only counts what it would refuse
client.gate_check("orders")                                   # what it would refuse of what is there already
client.plugin_attach("orders.*", "order", report: false)      # raises if there is any of that
```
</Tab>
<Tab title="Ruby">
```ruby title="attach_gate.rb"
gate = client.plugin_put(File.binread("order_gate.wasm"))
client.plugin_attach("orders.*", "order", gate, report: true) # only counts what it would refuse
client.gate_check("orders")                                   # what it would refuse of what is there already
client.plugin_attach("orders.*", "order", report: false)      # raises if there is any of that
```
</Tab>
<Tab title="TypeScript">
```ts title="attach_gate.ts"
const gate = await client.pluginPut(await readFile("order_gate.wasm"));
await client.pluginAttach("orders.*", "order", { component: gate, report: true }); // only counts what it would refuse
await client.gateCheck("orders"); // what it would refuse of what is there already
await client.pluginAttach("orders.*", "order", { report: false }); // rejects if there is any of that
```
</Tab>
<Tab title="Rust">
```rust title="attach_gate.rs"
let gate = client.plugin_put(std::fs::read("order_gate.wasm")?).await?;
let report = PluginAttachOptions::new().component(gate).report(true);
client.plugin_attach("orders.*", "order", report).await?; // only counts what it would refuse
client.gate_check(Some("orders"), None).await?; // what it would refuse of what is there already
let enforce = PluginAttachOptions::new().report(false);
client.plugin_attach("orders.*", "order", enforce).await?; // an error if there is any of that
```
</Tab>
<Tab title="Python">
```python title="attach_gate.py"
gate = client.plugin_put(Path("order_gate.wasm").read_bytes())
client.plugin_attach("orders.*", "order", gate, report=True)  # only counts what it would refuse
client.gate_check("orders")  # what it would refuse of what is there already
client.plugin_attach("orders.*", "order", report=False)  # raises if there is any of that
```
</Tab>
<Tab title="Swift">
```swift title="attach_gate.swift"
let gate = try await client.pluginPut(Data(contentsOf: gateURL))
// Only counts what it would refuse
try await client.pluginAttach(pattern: "orders.*", name: "order", component: gate, report: true)
// What it would refuse of what is there already
print(try await client.gateCheck("orders"))
// An error if there is any of that
try await client.pluginAttach(pattern: "orders.*", name: "order", report: false)
```
</Tab>
<Tab title="Java">
```java title="AttachGate.java"
String gate = client.pluginPut(Files.readAllBytes(Path.of("order_gate.wasm")));
// Only counts what it would refuse
client.pluginAttach("orders.*", "order", PluginOptions.builder().component(gate).report(true).build());
// What it would refuse of what is there already
client.gateCheck("orders");
// Throws if there is any of that
client.pluginAttach("orders.*", "order", PluginOptions.builder().report(false).build());
```
</Tab>
<Tab title="C#">
```csharp title="AttachGate.cs"
var gate = await client.PluginPutAsync(File.ReadAllBytes("order_gate.wasm"));
await client.PluginAttachAsync("orders.*", "order", gate, report: true); // only counts what it would refuse
await client.GateCheckAsync("orders"); // what it would refuse of what is there already
await client.PluginAttachAsync("orders.*", "order", report: false); // throws if there is any of that
```
</Tab>
<Tab title="PHP">
```php title="attach_gate.php"
$gate = $client->pluginPut(file_get_contents('order_gate.wasm'));
$client->pluginAttach('orders.*', 'order', $gate, report: true); // only counts what it would refuse
$client->gateCheck('orders'); // what it would refuse of what is there already
$client->pluginAttach('orders.*', 'order', report: false); // throws if there is any of that
```
</Tab>
</Tabs>

These need a token with `a` on `*`, or a server without tokens. Whoever has such a token can run code in your cluster, within the limits of a plugin.

### Changing plugins without a restart

Attaching, replacing, and detaching affects the whole cluster at once, while it is in use. All nodes load and compile the new version first. If one can't, nothing changes. Once the command has returned, every write is judged by the new version, on every node.

| Shell command | |
|---|---|
| `plugin attach PATTERN NAME [FILE]` | Adds a plugin or replaces it. Whatever you leave out stays as it is |
| `plugin rollback PATTERN NAME` | Goes back to the version before. Doing it twice leads back |
| `plugin detach PATTERN NAME` | Removes it |
| `plugin list` | What is attached, and whether any node lacks it |
| `plugin prune` | Deletes files from the object store that nothing uses any more |

`plugin attach` also takes `settings=FILE`. The gate gets the content in `setup.configure`, in whatever format you like, so one component can serve several patterns with different rules.

To allow changes only through [methods](/guides/objects/), attach the built-in gate `methods-only`. It needs no file:

```tremula-shell
> plugin attach sales.* methods-only
```

## Identities

`authorize` is only asked about requests with an **identity**: on whose behalf your application sends them. A request without one is from the application itself, which may do whatever its token allows.

<Tabs sync="lang">
<Tab title="Crystal">
```crystal title="identity.cr"
ann = client.with_identity("ann")
ann.get("orders.1.total") # raises Tremula::ClientError with the code DENIED if it isn't her order
client.get("orders.1.total") # the application itself: gates don't restrict it
```
</Tab>
<Tab title="Ruby">
```ruby title="identity.rb"
ann = client.with_identity("ann")
ann.get("orders.1.total") # raises Tremula::ClientError with the code DENIED if it isn't her order
client.get("orders.1.total") # the application itself: gates don't restrict it
```
</Tab>
<Tab title="TypeScript">
```ts title="identity.ts"
const ann = client.withIdentity("ann");
await ann.get("orders.1.total"); // rejects with a ClientError with the code DENIED if it isn't her order
await client.get("orders.1.total"); // the application itself: gates don't restrict it
```
</Tab>
<Tab title="Rust">
```rust title="identity.rs"
let ann = client.with_identity("ann")?;
ann.get("orders.1.total").await?; // an error with the code DENIED if it isn't her order
client.get("orders.1.total").await?; // the application itself: gates don't restrict it
```
</Tab>
<Tab title="Python">
```python title="identity.py"
ann = client.with_identity("ann")
ann.get("orders.1.total")  # raises ClientError with the code DENIED if it isn't her order
client.get("orders.1.total")  # the application itself: gates don't restrict it
```
</Tab>
<Tab title="Swift">
```swift title="identity.swift"
let ann = try client.withIdentity("ann")
try await ann.get("orders.1.total") // an error with the code DENIED if it isn't her order
try await client.get("orders.1.total") // the application itself: gates don't restrict it
```
</Tab>
<Tab title="Java">
```java title="Identity.java"
IdentifiedClient ann = client.withIdentity("ann");
ann.get("orders.1.total"); // throws TremulaClientException with the code DENIED if it isn't her order
client.get("orders.1.total"); // the application itself: gates don't restrict it
```
</Tab>
<Tab title="C#">
```csharp title="Identity.cs"
var ann = client.WithIdentity("ann");
await ann.GetAsync("orders.1.total"); // throws TremulaClientException with the code DENIED if it isn't her order
await client.GetAsync("orders.1.total"); // the application itself: gates don't restrict it
```
</Tab>
<Tab title="PHP">
```php title="identity.php"
$ann = $client->withIdentity('ann');
$ann->get('orders.1.total'); // throws a ClientException with the code DENIED if it isn't her order
$client->get('orders.1.total'); // the application itself: gates don't restrict it
```
</Tab>
</Tabs>

- **An identity can be any value** except null, up to 8 KiB: a user id, a list of roles, or the claims of a session. Tremula doesn't look at it. Only your gates and methods know what it means.
- **`with_identity` with null is an error.** Otherwise, an application that doesn't know who somebody is would let them do everything.
- **An identity only restricts.** The permissions of the [token](/guides/configuration/#acl-token-file-format) come first, and administrative commands are never allowed with an identity.
- **`check-change` applies to everybody**, with or without an identity, because data has to be valid for everybody.
- Batches, pipelines, and [subscriptions](/guides/subscriptions/) have the identity of the client that they were made with. A `watch` leaves out what the user may not see, and `stream.follow` and `live_query` end with the reason `refused`.

<Caution>
Tremula believes what the application says. Whoever has its token can use any identity or none, so users must not be able to connect to Tremula directly.
</Caution>

### Reads above objects

A read is allowed or refused as a whole. `get orders` with an identity needs the permission for all orders that it returns, because leaving some out silently could be mistaken for a complete answer. `index.query` is the exception: its result is a list of objects, and it only has those that the user may read.

## What Is Checked

Gates see the result of a write, not the command. So every kind of write is checked, including `merge`, `incr`, deleting, lists, streams, leases, `expire`, and method calls.

- **A batch is checked once**, for what it leaves. Change what belongs together, such as a line and a total, in [one batch](/guides/transactions-and-versioning/).
- **Not checked:** expiry, eviction, and `touch`. `tremula restore` restores everything, and then reports what the gates object to.

## If Something Goes Wrong

Gates fail closed: if one can't answer, the request is refused.

| Code | Meaning |
|---|---|
| `REFUSED` | `check-change` has refused the write. The message starts with the code from the gate |
| `DENIED` | `authorize` has refused the request |
| `GATEFAILED` | The gate has crashed, or exceeded its limits |
| `GATELIMIT` | One request is about too many objects, or takes too much work. Split it up |
| `NOGATE` | The node doesn't have the plugin that this data needs. `plugin list` shows where it is missing |

**Limits count work, not time**, so a busy machine never refuses what an idle one accepts. A decision may take 10 million instructions by default (`instructions=N` changes that).

Replicas and recovery don't ask gates again about writes that were accepted, so a broken gate can't get in the way of failover.

## What It Costs

Plugins are compiled before their first use and stay loaded, so each decision takes microseconds. Medians inside one slot, without the network, on Apple silicon:

| Operation | No gate | A gate that accepts everything | The [`order`](https://github.com/tremula-dev/tremula/blob/main/examples/objects/order/src/lib.rs) example |
|---|---|---|---|
| `set` of one field | 0.15 µs | 1.0 µs | 1.5 µs |
| Batch that changes a line and the total, order with 100 lines | 0.65 µs | 2.3 µs | 3.7 µs |
| `set` of a whole order with 100 lines | 22 µs | 24 µs | 48 µs |

Paths without a gate cost nothing noticeable. Watch `tremula_gate_refused_total` and `tremula_gate_failed_total` in the [metrics](/guides/operations/#plugins).

## Next Steps

- Add operations of your own that run next to the data: [Objects with Methods](/guides/objects/).
- Look up all options and answers of [`plugin.*` and `gate.check`](/reference/commands/#cluster-administration).
- Read [every detail of gates](https://github.com/tremula-dev/tremula/blob/main/guides/GATES.md), such as what happens during network splits, in the server's guide.
