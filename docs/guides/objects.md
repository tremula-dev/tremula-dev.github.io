---
title: Objects with Methods
description: Run your own operations next to the data with WebAssembly plugins—atomic methods, rules that no client can get around, and code that runs when something expires.
---

A *class* is a WebAssembly plugin that gives methods to all objects that match a path pattern. A method reads and writes its object while nobody else can change it, and either all of its changes happen or none.

```tremula-shell
> plugin attach sales.* flash-sale flash_sale.wasm
> call sales.shoes.open {"stock": 3}
true
> call sales.shoes.reserve {"hold": "h1", "quantity": 2, "ttl_ms": 60000}
{
  hold: "h1"
  quantity: 2
  expires_at: 2026-12-31 21:34:18.708000000Z
}
> call sales.shoes.reserve {"quantity": 2}
ERROR: REFUSED sold-out: only 1 left
```

<Caution title="Prototype">
Objects with methods and [gates](/guides/gates/) are new, and details can still change. They need `--store` and [storage format 2](/guides/gates/#before-you-start).
</Caution>

## When to Use Methods

Often, you don't need them. A [batch with a guard](/guides/transactions-and-versioning/) such as `stock >= 1` needs no second try either, and costs about the same. Methods are for what guards can't express:

- decisions that depend on several values
- rules that no client may get around. Attach `methods-only` as well, and everything but `call` is refused:

  ```tremula-shell
  > plugin attach sales.* methods-only
  > incr sales.shoes.stock
  ERROR: REFUSED methods-only: only methods can change this (gate methods-only of sales.shoes)
  ```

- things that have to happen when something expires

If you only want to validate what clients write themselves, use a [gate](/guides/gates/).

## Calling a Method

The path is that of the object, followed by the name of the method:

<Tabs sync="lang">
<Tab title="Crystal">
```crystal title="reserve.cr"
hold = client.call_method("sales.shoes.reserve", {"quantity" => 2})
```
</Tab>
<Tab title="Ruby">
```ruby title="reserve.rb"
hold = client.call_method("sales.shoes.reserve", { "quantity" => 2 })
```
</Tab>
<Tab title="TypeScript">
```ts title="reserve.ts"
const hold = await client.callMethod("sales.shoes.reserve", { quantity: 2 });
```
</Tab>
<Tab title="Rust">
```rust title="reserve.rs"
let hold = client
    .call_method("sales.shoes.reserve", Some(tremula_map! { "quantity" => 2 }), None)
    .await?;
```
</Tab>
<Tab title="Python">
```python title="reserve.py"
hold = client.call_method("sales.shoes.reserve", {"quantity": 2})
```
</Tab>
<Tab title="Swift">
```swift title="reserve.swift"
let hold = try await client.callMethod("sales.shoes.reserve", arguments: ["quantity": 2])
```
</Tab>
<Tab title="Java">
```java title="Reserve.java"
Object hold = client.callMethod("sales.shoes.reserve", Map.of("quantity", 2));
```
</Tab>
<Tab title="C#">
```csharp title="Reserve.cs"
var hold = await client.CallMethodAsync("sales.shoes.reserve", new Dictionary<string, object?> { ["quantity"] = 2 });
```
</Tab>
<Tab title="PHP">
```php title="reserve.php"
$hold = $client->callMethod('sales.shoes.reserve', ['quantity' => 2]);
```
</Tab>
</Tabs>

- If the method returns an error, you get `REFUSED` with its code and message, and nothing has changed.
- Calls are `durable` by default. With a `write_id`, a repeated call returns the first answer without running again.
- `call` needs the [permission](/guides/configuration/#acl-token-file-format) `c`, which `w` doesn't include. So an application can be allowed to call methods, but not to write directly.
- A method can look at the [identity](/guides/gates/#identities) of the user that it is called for. It has to decide itself what it returns to whom.

## Writing a Class

A class exports `object` from the interface [`object.wit`](https://github.com/tremula-dev/tremula/blob/main/src/tremula/objects/wit/object.wit). [Gates](/guides/gates/#writing-a-gate) shows how to set up a project. This is the main part of [`flash-sale`](https://github.com/tremula-dev/tremula/blob/main/examples/objects/flash-sale/src/lib.rs), the class from above:

```rust title="src/lib.rs"
wit_bindgen::generate!({ path: "wit", world: "class-with-expiry" });

impl object::Guest for FlashSale {
    fn call(method: String, arguments: Vec<Field>) -> Result<object::Answer, Error> {
        match method.as_str() {
            "open" => open(&arguments),
            "reserve" => reserve(&arguments),
            "confirm" => confirm(&arguments),
            "cancel" => cancel(&arguments),
            _ => error("no-method", format!("there is no method {method}")),
        }
    }
}
```

`reserve` takes the quantity out of the stock, and adds a hold that expires:

```rust
tree::add("stock", -quantity)?;
tree::set(&format!("{hold}.quantity"), &Value::Integer(quantity), None)?;
tree::expire(&hold, Some(ttl))?;
```

- **Paths are relative to the object.** A method can't reach anything outside of it.
- **Keep all state in the tree.** The memory of a plugin is reused for other objects and calls.
- **Limits:** 10 million instructions by default, 16 MiB of memory, and 10,000 changes per call. They count work, not time.

### When something expires

If a class exports `expiry`, it is called for everything in its objects that expires. In the example, a hold that nobody confirms puts its quantity back in stock:

```tremula-shell
> get sales.shoes
{
  holds: {}
  sold: 0
  stock: 3
}
```

Each change of an object first deals with what has expired in it, so no write or call ever sees outdated stock. A plain read can find a hold gone up to about 100 ms before its stock is back. If the object as a whole expires, the class isn't called.

<Caution>
If you detach the class, holds still expire, but nobody puts their stock back. Let them run out first.
</Caution>

## Replacing a Class

`plugin attach` with a new file replaces it [without a restart](/guides/gates/#changing-plugins-without-a-restart). Calls that are running finish with the old version, and all later ones use the new one. The data stays as it is, so a new version has to understand what the old one has written.

Methods run once, on the primary. Replicas and recovery apply the recorded changes, so they always arrive at the same state.

## Next Steps

- Validate changes and authorize users with [Gates](/guides/gates/).
- Look up [`call`](/reference/commands/#call) in the Command Reference.
- Read [every detail of objects](https://github.com/tremula-dev/tremula/blob/main/guides/OBJECTS.md) in the server's guide.
