<img src="apps/site/public/studio-light.webp" alt="Splay showing all sixteen screens of an Expo app on one canvas, with one element selected and its source code beside it">

# Splay

**See your whole Expo app at once, and change it where you see it.**

Splay opens your real project and lays every screen on one canvas, running. Click anything, change it, and the edit lands in your source file. Let your coding agent write the app, and put it right by hand where you see it.

<p>
  <a href="https://neohaggard.github.io/splay/"><b>Try it on the website</b></a> ·
  <a href="https://neohaggard.github.io/splay/docs/">Docs</a> ·
  <a href="CHANGELOG.md">What’s new</a> ·
  <a href="CONTRIBUTING.md">Contributing</a>
</p>

[![CI](https://github.com/neohaggard/splay/actions/workflows/ci.yml/badge.svg)](https://github.com/neohaggard/splay/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/neohaggard/splay)](https://github.com/neohaggard/splay/releases/latest)
[![Licence](https://img.shields.io/badge/licence-Apache--2.0-blue)](LICENSE)

## Install

### As an app

For a Mac with Apple silicon and macOS 13 or newer. You don't need Node.

1. Download [Splay.dmg](https://github.com/neohaggard/splay/releases/latest/download/Splay.dmg), open it, and drag Splay to Applications.
2. Open Splay. macOS stops it the first time, because it isn't signed by Apple. Go to System Settings → Privacy & Security, and press **Open Anyway** beside Splay.

Then open your own app, or press **Try the sample**. Your app needs Expo Router, with its packages installed. To update, download it again and replace the one you have. The app doesn't update itself.

### As a command

You need Node 22.23.4 or newer. This installs the `splay` command, then opens its sample app in your browser:

```sh
npm install -g --allow-remote=root https://github.com/neohaggard/splay/releases/latest/download/splay.tgz
splay --sample
```

The first time, the sample’s own packages come from npm, which can take a minute. Then open your own app. It needs Expo Router, with its packages installed.

```sh
cd path/to/my-app
splay
```

`--allow-remote=root` lets npm 12 and newer install this one file from GitHub, which they otherwise refuse. Run the line again to update. Splay isn’t on npm: the package called `splay` there is someone else’s.

The command opens in your browser. Splay is tested in Chrome, and works in other Chromium browsers. Its screens have also been tried by hand in Safari’s engine. Firefox hasn’t been tried.

## What it does to your code

- **Opening an app adds nothing to it.** No package, setting or file.
- **An edit is the smallest change that works.** Splay replaces the characters that differ and leaves your formatting alone.
- **Your code stays on your computer.** Splay goes online for one thing: if your app has no web renderer of its own, it downloads one from npm into `~/.splay`.
- **Every edit can be undone**, exactly. If you’ve changed the same place since, Splay stops and says so.

You can check that last one. This makes over a thousand real edits to a copy of the sample app, undoes each one and compares every byte. It takes about a minute, in a copy of this repository:

```sh
bun run --cwd packages/engine corpus shoal
```

## With a coding agent

Splay has no AI in it and nothing to connect. Run whichever agent you use in your app’s folder as usual. Splay watches the files, so its work shows up on the canvas when it saves. Undo in Splay only takes back your own edits.

## What it can’t do yet

- It only opens apps that use Expo Router.
- The canvas is your app’s web version, so it’s close to iOS and not identical. You can compare a screen with the iOS simulator on a Mac.
- Values worked out while the app runs can’t be edited in place. Splay shows where they come from.
- It’s for one person at one computer, and so far people have only used it on a Mac. The tests also run on Linux. Windows hasn’t been tried.

## Build it yourself

You need [Bun](https://bun.sh) as well as Node.

```sh
git clone https://github.com/neohaggard/splay.git
cd splay
bun install
bun run build
bun start --sample
```

To make the desktop app, on a Mac with Apple silicon, run `bun run package:desktop` after the build. You'll find `Splay.app` in `.artifacts/desktop`.

## Find your way around

| Folder | What’s in it |
| --- | --- |
| [`apps/studio`](apps/studio) | The canvas and its panels |
| [`apps/desktop`](apps/desktop) | The desktop app |
| [`apps/site`](apps/site) | The website and docs |
| [`packages/protocol`](packages/protocol) | What the parts say to each other |
| [`packages/engine`](packages/engine) | Reads the project and writes edits |
| [`packages/bridge`](packages/bridge) | Runs the app and talks to each screen |
| [`packages/server`](packages/server) | Joins them and serves the studio |
| [`packages/cli`](packages/cli) | The `splay` command |
| [`examples/shoal`](examples/shoal) | The sample app |

The reasons behind it are in [docs/DECISIONS.md](docs/DECISIONS.md), with more in [docs/VISION.md](docs/VISION.md), [docs/DESIGN.md](docs/DESIGN.md) and [docs/decisions](docs/decisions). To help, read [CONTRIBUTING.md](CONTRIBUTING.md). To report a security problem, read [SECURITY.md](SECURITY.md).

[Apache-2.0](LICENSE)
