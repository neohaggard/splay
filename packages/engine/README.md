# @splay/engine

Reads an Expo project and writes edits to it. It finds the screens and theme, says where any style or word comes from, and changes only the characters that differ. It also keeps the history that undo uses.

It knows nothing about browsers or servers, so the website runs it in the page.

```sh
bun run test                 # from this folder
bun run corpus shoal         # makes real edits to a copy of the sample app, and undoes each one
```

To try edits on apps of your own, list them in `corpus.local.json` at the top of the repository, as [`test/corpus/clone.ts`](test/corpus/clone.ts) says. They're only read; edits go to copies. Why it works this way: [docs/decisions/engine.md](../../docs/decisions/engine.md).
