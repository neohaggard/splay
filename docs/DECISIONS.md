# The decisions behind Splay

Each one says what we chose, why, and what it costs. Smaller ones are in `decisions/`.

## Product

**A studio for real mobile apps, not another design tool.** Onlook proved developers want to edit real code visually
(28k GitHub stars), and it is for the web. Mobile has the same problem, worse: you can only ever see one screen.
*Cost:* a narrower market than "design tool", and we depend on Expo.

**Expo Router first.** File-based routes mean the list of screens is knowable without running the app, which is what makes
"see everything" possible without setup. *Cost:* apps on plain React Navigation aren't supported yet.

**The code is the only file.** No `.splay` document to sync, merge or lose. Splay's own memory (window layout, example
params) stays outside the project. *Cost:* you can't sketch something that doesn't exist in code.

**Show the web version live, and check against the simulator.** React Native Web has run 40 screens at once in one browser
tab here; a simulator shows one screen at a time. It isn't pixel-identical to iOS, so the real thing is one click away and we say which one
you're looking at. *Cost:* native-only views appear as labelled placeholders.

**A visual editor, with no AI in it.** Splay once ran an agent itself, offered three designs of a screen in twenty styles and
served agents over MCP. Models then got good enough to design a screen by editing the code, which is where Splay's changes go
anyway. So all of that is gone, and an agent works in the files like anyone else: the watcher shows its work on the canvas, and
undo leaves it alone. *Turned down:* keeping only the MCP server, which gave agents a second way to do what they already do.
*Cost:* an agent can't see the canvas or your selection, so you tell it the file and line, which the panel shows.

## Technology

**Wrap the app's own bundler; add nothing to the app.** We start the project's own Expo with a config that loads theirs and
adds source positions as it compiles. Trying Splay is therefore free of risk: no install, no config, no diff.
*Cost:* the hook, `EXPO_OVERRIDE_METRO_CONFIG`, is marked internal by Expo and could change. It is one file to adapt.
So far we've run it on Expo 55, 57 and 58; other versions are untested.

**Edit text, not a syntax tree.** We parse to find the exact characters and replace only those. Tools that print code back
from a tree reformat what you wrote, and nobody trusts a tool that makes noisy diffs.

**TypeScript throughout, not Rust.** The hard work is understanding JavaScript in the same way the app's own compiler does,
and every user already has Node. Rust would make reading a project faster, but that already takes a tenth to
two fifths of a second here, and starting Expo takes seconds.

**A local web app, with a desktop app around it.** The canvas is made of web pages, so a browser is its natural home. The `splay` command serves
it, and the desktop app is a thin window around that same command, for people who would rather not start it from a terminal. It is built
on Electron; [decisions/desktop.md](decisions/desktop.md) says why. *Cost:* two ways to install Splay, and one of them is large.

**Our own canvas.** We need live pages with source-aware selection, not shapes. The popular canvas libraries either carry
restrictive licences or are built around drawing. Pan and zoom is a small amount of code we can make feel exactly right.

**Apache-2.0.** Companies can adopt it without asking a lawyer, and it includes a patent grant. *Cost:* someone could host it.
Our answer is to be the best version, not the only legal one.

**Node 22.23.4 is the oldest we support.** Expo's own minimum is 22.13, and the site's builder needs 22.23.4. One number for running
and building is easier to keep true than two. The command checks it before loading anything newer. *Cost:* a few people on early Node 22
have to update.

**Every build carries the licences of what is in it.** `scripts/notices.ts` asks the bundlers which packages went in, and stops the
build if one doesn't state a licence. *Turned down:* a list kept by hand, which is wrong after the next install.
