# @splay/bridge

Runs the app and talks to each screen. It starts the project's own Expo without changing its folder, marks every element with its place in the source, and puts a small runtime in each frame that finds, measures and previews elements.

| Folder | What's in it |
| --- | --- |
| `src/inside` | Runs inside the app's own Expo process |
| `src/frame` | Runs inside each screen |
| `src/client` | The studio's side of the conversation |

```sh
bun run test       # opens real apps in a real browser; needs the sample app's packages
bun run measure    # how long opening and saving take
```

Why it works this way: [docs/decisions/bridge.md](../../docs/decisions/bridge.md).
