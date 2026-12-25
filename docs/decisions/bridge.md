# Running the app: the bridge

`packages/bridge` runs an Expo Router app in the browser, as many live screens, without changing its folder.

- **The app's own Expo runs it, with a guard loaded first** (`inside/guard.ts`). The guard sends anything Expo would write
  into the project to a folder of Splay's, listens on this machine only, and turns the web target on in memory. Turned down:
  our own bundler (every app's Metro and Babel setup would have to be copied) and editing the app's config (it must stay as it is).
  Cost: a few patches to Metro's insides, which a new SDK can move. Tested on SDK 55, 57 and 58.
- **Every element carries its place in the source**, added to the text before the app's own compiler runs. So NativeWind,
  Uniwind and the React Compiler work as usual. Turned down: a Babel plugin (needs the app's config) and React's debug info
  (gone or wrong in some versions). Only the browser build is stamped.
- **Safari works, and isn't tested automatically.** Safari calls two names under `localhost` different sites, so our own guard refused
  the runtime and every screen stayed blank. Shared files are now asked for with `crossorigin`, which sends an origin the guard
  can check. Tested by hand in macOS's WebKit; a test repeats its headers. Firefox has not been tried.
- **One origin per frame** (`<frame>.app.localhost`), so each screen has its own storage and its own thread budget. Cost: needs a browser
  that resolves `*.localhost`. Chrome is what we test.
- **Only this machine's own pages may ask.** Metro and the frames answer requests that name this machine as their host and come
  from the preview or the studio, for pages and WebSockets alike. Otherwise any website you have open could read your
  source from them. Native apps send neither header the way a browser does and still connect.
- **One process for all frames.** Four processes loaded 20 screens in about half the time, but used up to twice the memory and
  left frames on old code or reloading over and over after quick saves. With one: 0 stale screens in 1,760 checks.
- **All frames stay live, up to about 40, and load together.** Loading them in small groups shows the first screen sooner but
  took over twice as long for all. Past 40, or before a frame is ready, show `FrameClient.snapshot`: 25 to 50 ms, about 20 KB.
  Swapping live frames for pictures during a zoom removed dropped frames in our test page, but the studio's own
  canvas had none to remove, so it isn't used.
- **A frame checks that it is current.** If it hears of no update 2.5 s after the code changed, it reloads itself, and only itself.
- **Metro could lose a save** made while an app was logging: looking up a message's source line used up the change. The guard
  stops that lookup from taking it.
- **Sign-in and onboarding are done once, by hand, in one frame.** Its storage is then captured and given to every frame. Turned down:
  guessing how to skip a gate, which is different in every app. Cost: state held only on a server or in memory isn't captured.
- **iOS parts are drawn, not faked as working.** Safe areas, sheets, large titles, tab bars and the status bar are drawn to look
  like iOS. A native view with no web version is a labelled placeholder. Cost: it is a close likeness, not the simulator.

Measured on an M4 with 24 GB, in headless Chromium, with other work running:

| | Sample app, 16 screens | Larger app, 20 screens | Larger app, 40 screens |
| --- | --- | --- | --- |
| Server ready, warm | 2.3 to 3.3 s | 2.7 to 4.9 s | |
| All screens drawn | 1.9 to 2.8 s | 4.6 to 5.9 s | 10.9 s |
| Memory | 46 MB a screen | 51 MB a screen | 1.7 GB in all |
| Save shown on every screen, median | 0.2 to 0.4 s | 0.3 s | 0.3 s |
| Pan | 60 fps | 60 fps | 60 fps |

The first start ever, with nothing cached, took 9 s for the sample app.

## Staying put through an update

**A screen stays on its page when a save starts the whole app again.** Saving a file the root layout imports (a theme, some
data) restarts the app in every frame, and a layout that waits for its fonts makes the router open the first page. The frame
notes its page as the update arrives and goes back to it, with a sheet back over its screen, and the studio never hears of the
detour. A press or a key in that moment wins. Turned down: loading the page again, which is slower and flashes.

**Metro's old versions are kept for whoever still has them.** A page that asks for the code just after a save moves Metro on a
version, and Metro then tells every open screen that its version was not found, so they all load again. The guard remembers the
last 30 versions with what changed, and hands an open screen what it missed. It costs a patch to one of Metro's classes
(`IncrementalBundler`), which does nothing if a later version of Metro names things differently.

**Each app folder has its own Metro cache entries.** Two copies of an app can share linked packages, and Metro keyed those files by
content alone, so one copy could be given the other's list of screens and open empty. The folder is now part of the key.
*Cost:* the first start of a second copy compiles everything again.

**"Back to" returns to the open screen.** `navigate` put another copy on top each time, so an app used for a while held many. We call
`dismissTo` where Expo Router has it. *Cost:* on versions without it, copies still pile up.

**A port is taken by listening on it, and an Expo proves whose it is.** Two Splays started at the same moment found the same ports
free, and one then built its canvas from the other's Expo. Now the preview listens before anything else, and Expo moves to the next port when it
loses one. Each Expo has a random name that Splay sends with every request; the guard refuses any other name. *Cost:* a lost port means
starting Expo again, a few seconds.

**A blank screen is reported only once it has settled.** Nothing has moved for five seconds, no request is open, and the frame is being painted;
after 30 seconds it is reported whatever is still going on. A picture or a canvas always counts as something. What lies wholly behind the
status bar or the home indicator doesn't, nor does one flat colour. *Cost:* a screen that is empty under its header isn't reported.
