# Site

**The page runs Splay instead of describing it.** The first three screens are one canvas: the sample's screens as a hand, dealt into place, then one of them live. That screen is the sample's production bundle with Splay's own runtime in it, and the code beside it comes from Splay's real engine running in the browser on the sample's source. *Turned down:* a video (can't be touched), a drawn copy of the studio (could promise what the product doesn't do). *Cost:* just under 1 MB, fetched after the page is idle and not at all with data saving on. There is no Metro in the page, so a new value is shown the way the studio shows it mid-drag, before the rebuild.

**Scrolling moves the cards, and stopping lets the move finish.** Every frame is worked out from one number, how far through the tour someone is. It follows the scroll through a spring, so a mouse wheel is as smooth as a trackpad. After a short pause it goes on to the end of the move, so nobody is left looking at half of one. *Turned down:* what we had first, where scrolling only picked a step and CSS played it: nothing answered the first 600 pixels, and turning round halfway restarted every card with its own delay. Also turned down: scroll snapping, which takes the page out of your hands. *Cost:* the movement is ours to draw, on the main thread.

**Astro, with plain TypeScript for the live part.** The page is nearly all words and pictures, so it should be HTML before any script runs. The result is a folder of files any host can serve. *Turned down:* Next.js (a runtime for a page that needs none), the studio's own Vite and React setup (would send React to read a paragraph). *Cost:* one more tool in the repo.

**The studio's identity, set larger.** Same type, colours, fan and card backs; `bun run test` fails if the colours drift from the studio's. The site adds only display sizes and one full card back as the ground of the last section. The canvas is arranged by the studio's own layout code, imported, so it can't fall behind. *Turned down:* a separate marketing look. *Cost:* a change to `apps/studio/src/canvas/layout.ts` can break the site's build.

**Pictures are taken by scripts from the real thing.** `bun run sample` photographs the app, `bun run studio` the studio in use, `bun run card` the page itself. When the product changes, run them again. *Cost:* they need the studio and CLI built, and a few minutes.

**The page says what it can't do.** No users, quotes or numbers are shown, because there are none. Limits get a section of their own on the home page, since a developer finds them in ten minutes anyway.

**The runtime's origin check is replaced for the site's copy only.** On your computer it answers only pages on your computer. Here it answers only the site it's part of. The build stops if that check moves in the source.

**A build can't name the computer it was made on.** `scripts/private.ts` fails the build if a home folder or a temporary path appears in it. `bun run check:public` looks through every file that would be committed, and for the names of other projects on this computer too. *Turned down:* looking for project names in every build, because a folder called "notes" would stop a stranger's build.

**The site starts light, whatever the computer prefers.** The pictures and the sample are at their clearest in light, and everyone sees
the same first page. The button in the bar switches to dark and keeps the choice. *Cost:* someone who lives in dark mode presses it once.
