---
title: Quickstart
description: Build Tremula, start a local node, and explore paths, queries, and cascading expiry interactively with tremula shell.
---

Get a single Tremula node running locally and explore the tree interactively in a few minutes.

## 1. Build from Source

Building Tremula from source requires [Crystal](https://crystal-lang.org/) `>= 1.22.0`.

```bash
git clone https://github.com/tremula-dev/tremula.git
cd tremula
shards install
crystal build --release -Dexecution_context src/cli.cr -o bin/tremula
```

Verify the binary:

```bash
./bin/tremula --help
```

## 2. Start a Local Node

Start a standalone in-memory server on the default port `7420`:

```bash
./bin/tremula --port=7420
```

Leave this terminal running and open a second terminal for the shell.

<Tip title="Planning to add more nodes later?">
Running without `--store` keeps everything in memory in one process and cannot live-expand into a cluster later. To start with a single node that can scale seamlessly to 2, 3, or more nodes with zero downtime, pass `--store=...` from the start—see [Starting Small & Scaling Up](/guides/clustering/#starting-small--scaling-up).
</Tip>

## 3. Explore with `tremula shell`

Connect to your local node:

```bash
./bin/tremula shell -p 7420
```

Store a nested session, increment a counter in place, query the cart with a filter, and watch cascading idle expiry in action:

```tremula-shell
tremula> set sessions.s1 '{"user":{"name":"Ada","role":"admin"},"views":0,"cart":[{"sku":"book-1","qty":1},{"sku":"pen-9","qty":3}]}'
true
tremula> incr sessions.s1.views
1
tremula> get sessions.s1.user.name
"Ada"
tremula> get sessions.s1.cart[?(@.qty > 1)].sku
["pen-9"]
tremula> ls sessions.s1
["cart", "user", "views"]
tremula> expire sessions.s1 5000 idle
true
tremula> pttl sessions.s1.views
4982
```

Notice what just happened:

- `incr sessions.s1.views` updated a nested counter directly—without reading or rewriting the session object.
- `get sessions.s1.cart[?(@.qty > 1)].sku` filtered the cart list on the server and returned only matching SKUs.
- `expire sessions.s1 5000 idle` attached a 5-second sliding idle TTL to `sessions.s1`. Checking `pttl sessions.s1.views` returned the **effective** remaining lifetime inherited from its parent. Wait 5 seconds without touching `sessions.s1` and every path beneath it disappears together:

```tremula-shell
tremula> get sessions.s1.views
nil
tremula> exit
```

You can also run one-shot commands non-interactively with `-e`:

```bash
./bin/tremula shell -p 7420 -e "ping" -e "info"
```

## 4. Stop the Server

Switch back to the first terminal and press `Ctrl+C` to stop the standalone server cleanly.

## Next Steps

- Write a complete application using the Crystal client SDK in [Build Your First App](/getting-started/first-app/).
- Learn how the tree and its types work in [The Tree & Data Types](/guides/data-model/).
- Ready for persistence or scaling out? Follow [Running a Cluster](/guides/clustering/) to run a 1-node or multi-node cluster backed by an object store.
