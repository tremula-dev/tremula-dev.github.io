# Tremula website

The website of [Tremula](https://github.com/tremula-dev/tremula), a tree-structured in-memory cache and key/value store: <https://tremula.dev>

It is made with [Doctopus](https://github.com/Qard/doctopus), so it's a Crystal program.

## Write

- **Guides** are in `docs`. The Crystal examples in them are compiled and run, see below.
- **The Crystal API** comes from the doc comments of [tremula-crystal](https://github.com/tremula-dev/tremula-crystal). To change it, change those.
- **The sidebar and everything else about the site** is in `site.cr`, the home page in `src/layouts.cr` and `src/session.cr`, and colors in `src/theme.cr`.

Examples in several languages are in `<Tabs sync="lang">`, which all switch together. Start commands for `tremula shell` with `>` or `tremula>` in a block of the language `tremula-shell`.

`shard.lock` says which versions are documented. Every day a workflow looks for new ones, runs all checks with them, publishes the site and commits the file.

## Build

This needs Crystal 1.22.

```sh
shards install
crystal run site.cr -- serve # or build, which writes dist/
```

To see the API of a local checkout, point to it in `shard.override.yml`, and run `shards install` again.

## Check

The examples need a server, which has to be built once, and again after an update:

```sh
mkdir -p bin
crystal build --release --no-debug -Dexecution_context lib/tremula-server/src/cli.cr -o bin/tremula
crystal run site.cr -- check # follows every link, and runs all examples
crystal run site.cr -- check streams leases # only the examples in these guides
```

On macOS with Homebrew's Crystal, add `--link-flags=-fuse-ld=ld` if `lld` can't link the server.

The Crystal examples of a guide are one program, in which each continues the one before. One that starts with `require` begins another. Each program has a cluster of three nodes to itself, started by `examples/server.cr`, which takes the place of the one at ports 7420 to 7422. It also has a `client` and a `cluster`, as most examples don't show how to make those.

Write `crystal check` for examples that should only be compiled, and `crystal skip` for anything else. Examples in other languages aren't checked.

## License

The fonts in `public/fonts` are under the SIL Open Font License, which is next to them.
