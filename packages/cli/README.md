# splay

The `splay` command. It checks the project, starts the server and opens the studio in your browser. On a Mac you can have [the app](https://github.com/neohaggard/splay/releases/latest/download/Splay.dmg) instead, which runs this same command and needs no terminal or Node.

```sh
npm install -g --allow-remote=root https://github.com/neohaggard/splay/releases/latest/download/splay.tgz
splay --sample
```

| | |
| --- | --- |
| `splay` | Opens the app in this folder, or lets you pick one |
| `splay path/to/app` | Opens that app |
| `--sample` | Opens the sample app |
| `--port 4600` | Uses that port. Otherwise it's 4500, or the next free one |
| `--no-open` | Prints the address without opening the browser |

It needs Node 22.23.4 or newer, and an app that uses Expo Router. The [docs](https://neohaggard.github.io/splay/docs/) say more.

In the repository, `bun run build` bundles everything it needs into `dist`, and `bun run pack:release` packs that into the file above.
