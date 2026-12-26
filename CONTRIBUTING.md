# Contributing

Thanks for looking. Splay is early, so a clear bug report is as useful as code.

## Report a bug

[Open an issue](https://github.com/neohaggard/splay/issues/new/choose). Say what you did, what you expected and what happened. For an edit that went wrong, include the few lines of source before and after. Leave out anything private.

## Set up

You need Node 22.23.4 or newer and Bun. Build and run Splay as [the README](README.md#build-it-yourself) shows. While you work on the studio alone, this runs it on made-up data, without an app:

```sh
bun run --cwd apps/studio dev
```

## Test

Some tests run the built product, and some need the sample app's own packages:

```sh
bun run build
(cd examples/shoal && bun install)
bunx playwright install chromium
```

Then:

```sh
bun run typecheck
bun run test
bun run test:e2e
```

`test` runs every folder's suite, three at a time. To run only the ones you touched, name them: `bun run test engine studio`. `test:e2e` opens the built Splay on a copy of the sample app in a real browser and works through the main journey, checking the files after each step.

If you changed the desktop app, `bun run package:desktop` makes it and `bun run test:desktop` uses it the way a person does. That works on a Mac with Apple silicon, and on Linux for testing only (without a screen, put `xvfb-run -a` in front).

If you changed how edits are written, also run `bun run --cwd packages/engine corpus shoal`. It makes real edits to the sample app and checks that each one can be undone exactly.

GitHub runs all of this on every pull request, the main journey and the desktop app on a Mac and the rest on Linux.

## Commits

Commits and pull request titles follow [Conventional Commits](https://www.conventionalcommits.org), and CI checks them. The scope is the folder's name: `fix(engine): keep the comment beside a removed style`. The types are `build`, `chore`, `ci`, `docs`, `feat`, `fix`, `perf`, `refactor`, `revert`, `style` and `test`. Keep a refactor in its own commit.

## What we hold to

1. **Opening a project never changes it.**
2. **An edit is the smallest text change that works**, written the way the file already is.
3. **Never lie.** If a value can’t be edited, or a preview isn’t the real thing, say so.
4. **The code stays on the computer.** The only downloads are packages from npm: the sample app's, and a web renderer for apps that have none.
5. **A test runs the real thing.** Don't weaken one to make it pass, and say what you didn't check.

`packages/protocol/src/index.ts` is how the parts fit together, so read it first. Server code is made of small classes with a comment on each one that says why it exists. Interface text is plain, short and true.

If a choice might be questioned later, add a few lines to `docs/decisions`: what, why, what you turned down and what it costs. [docs/DESIGN.md](docs/DESIGN.md) has the design rules.

## Release

1. Set the new version in `packages/cli/package.json`, and give it a section in [CHANGELOG.md](CHANGELOG.md).
2. Commit that as `chore(release): 0.2.0`, and wait for CI to pass.
3. Tag it and push the tag: `git tag v0.2.0 && git push origin v0.2.0`.

GitHub then runs every check again, packs `splay.tgz`, installs it to see that it works, and publishes it and the tested `Splay.dmg` as a release with the changelog's words. The website is published from `main` on every push.

By contributing, you agree that your work is under the [Apache-2.0 licence](LICENSE).
