# @splay/desktop

Splay as an app: a window around the `splay` command, in Electron, with its own Node to run it on.

```sh
bun run build                            # in the repository's folder, like the next two
bun run package:desktop                  # makes .artifacts/desktop/Splay.app and Splay.dmg
bun run test:desktop                     # uses what was made, from the first window to quitting
bun run --cwd apps/desktop icon          # draws icon.icns again, after the mark changes
```

The reasons are in [docs/decisions/desktop.md](../../docs/decisions/desktop.md).
