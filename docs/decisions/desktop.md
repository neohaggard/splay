# The desktop app

**It is a window around the `splay` command, and nothing else.** The app starts the same command people run in a terminal, one for each
window, and shows its address. So there is one Splay to keep right, and closing a window ends everything that came with it, simulators
included. The two talk over a channel that only parent and child have, and the command ends when it closes, however the app ended.
*Cost:* running `splay` in a folder the app has open shows the app's own server in the browser, and that tab ends with the window.

**Electron, not Electrobun or Tauri.** Those two show pages in the Mac's own WebKit, and WebKit on macOS 15 and older is reported not to find
addresses like `today.app.localhost`, which is where every screen on the canvas lives. Splay is tested in Chromium, and here the app
is the same Chromium the tests drive. Electrobun can carry Chromium too, but then it is no smaller than Electron, and younger.
*Cost:* about 400 MB on disk, and a new version whenever Chromium has a security fix that matters. Look again once macOS 26 is the oldest we support.

**It brings its own Node, not Bun.** Splay starts the app's Expo with a guard that stops it from writing to the project, loaded through `NODE_OPTIONS`.
Bun ignores that without a word, so the first promise Splay makes would be broken quietly. The Node inside Electron would do, but it is not quite
the one people run Expo with, and `npm` would still be missing. *Cost:* 50 MB more to download, and a version to raise by hand, with its sums, in
`apps/desktop/scripts/package.ts`.

**It asks the login shell for its environment.** An app opened from Finder doesn't get the PATH that Homebrew and nvm set up, and then can't find what
the project needs. The app's own Node goes last, so anything the person has installed wins. A shell that says nothing for ten seconds is given up on.

**It isn't signed by Apple.** That takes a paid certificate. macOS asks people to allow the app once, and we say how rather than have
them turn the check off. *Cost:* that extra step, and no automatic updates, which need a signature too.

**The window has no bar of its own.** Its buttons lie in the studio's top bar, as in most Mac apps. The browser tells the page how much room they
take (`titlebar-area-x`), so the studio needs no word from the app and looks the same in a tab, where there is none. *Cost:* the top bar's
height is written down twice, in `TopBar.tsx` and in `window.ts`.

**The menu leaves the studio's keys alone.** ⌘O already opens the code in an editor, so *Open App…* has no key, and there are no zoom items because
⌘+ and ⌘− zoom the canvas. Undo in the menu does what ⌘Z does: it takes back an edit, or typing when a text field has the keyboard.
