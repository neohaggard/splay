# @splay/studio

The canvas and its panels, in React. It never touches files: it asks the server, over the messages in [`packages/protocol`](../../packages/protocol).

```sh
bun run dev     # on made-up data, without an app or a server
bun run test    # in a real browser, on the same made-up data
```

The design rules are in [docs/DESIGN.md](../../docs/DESIGN.md), and the reasons in [docs/decisions/studio.md](../../docs/decisions/studio.md).
