# Studio

**One signature, the fan, and only for "one thing, many places".** It carries real information (nine elements share this
style), so it earns its space everywhere it appears. *Turned down:* a mascot, gradients, a second accent. *Cost:* it can't be
used to decorate, so quiet places stay quiet.

**Our own canvas.** The world is one transformed element; labels and handles divide by the zoom in CSS, so panning renders
nothing in React. *Turned down:* tldraw (licence), React Flow (made for node graphs). *Cost:* we own pinch, inertia and hit
testing.

**Real pages, not pictures.** Each screen is a live iframe on its own origin and in its own process, so sixteen apps can load
while the studio stays smooth. *Cost:* memory. 

**The deal has the machine to itself.** Pages start loading once the sheets have landed. Measured on the real server: 60
frames a second during the deal, worst frame 33 ms. *Cost:* the first live screen comes about a second later, hidden by the
sheet's own back, or by its picture in the sample.

**All screens load at once, up to 40, and are shown in reading order.** The bridge measured small
groups at over twice the time for the whole app.
Pages finish in any order, so a finished one waits for those before it, for 1.2 seconds at most. *Cost:* the first screen
may show slightly later. Past 40, the rest load three at a time as they come into view.

**The app draws the words while you type.** An unseen field takes the keys, the screen shows them in its own font, and tells
us where the caret goes. *Turned down:* an editor laid over the screen, which doesn't have the app's fonts.

**Theme values first, any value second.** Sliders have the theme's steps spaced evenly, because the right answer is usually
a step. ⌘ lets go of them. *Cost:* a value between steps takes one more key.

**We ask "just this one, or all 9?" once per style, then remember.** Asking every time is nagging; never asking is how people
break five screens. *Cost:* the second edit is silent, so the choice also shows at the top of the panel.

**Several elements, one change.** Restyling a selection is one call, all or nothing, and one undo. *Turned down:* one call
per element, which left half a change behind when one was refused. *Cost:* one element that can't take the style stops the
rest, and we say which.

**Identical boxes are one step.** `Card → Link → Pressable` draws one rectangle. We keep where it is used and what its own
file draws. *Cost:* deeper wrappers can only be reached by opening their file.

**No single key writes to your code.** T and B insert things in other design tools, where nothing is saved to source. Here a
stray letter would be an edit. Insert is in the menu and in ⌘K.

**React 19, Vite, Tailwind 4, Base UI, zustand.** Base UI brings behaviour and accessibility without a look; zustand can be
read outside React, which the canvas needs sixty times a second. *Turned down:* Radix with shadcn (its look is everywhere),
Redux. No server framework: this is one local page, and the server ships it as files.

**A typed `Client` is the only way out.** `src/client` talks to the server, and `src/mock` implements the same interface with
an app of its own, for development and tests. A build contains none of the mock.

**An app on the canvas can't press the studio's buttons.** Its page may send messages, and so may any package in it. So the studio
takes zoom, search, hiding the panels and Escape from the screen that has the keyboard while you use it, and nothing that edits,
undoes or opens. Frames are also sandboxed: they keep storage, forms, dialogs, pop-ups and downloads, and can't send the tab
elsewhere. *Turned down:* passing every shortcut on, which let a page undo your work. *Cost:* ⌘Z does nothing for the studio while
you are typing in a live screen. *Not covered:* a page that needs a sandbox permission we left out would fail there and work in a browser.

**A double-click on words starts typing, however many boxes they are in.** Going one level deeper each time is right for boxes, but
people double-click words to change them. *Turned down:* one level at a time everywhere, as in Figma. *Cost:* to select a box
between the screen and the words you use the layers, the trail at the bottom, or Shift Enter.

**A key waits for what was clicked.** What the source says about an element arrives a moment after the click. A key pressed in that
moment used to go to the element chosen before, so Backspace could delete the wrong one. It now waits, and is forgotten if you
select something else. A held arrow key is written at once when you undo, select or close the page. *Cost:* on a slow machine
the key works a little later.

**News from the screens is drawn together.** One save makes every screen report within a few milliseconds. Past about 50 of those
React gives up and drops the rest, which happened at 36 screens. `setSoon` collects them for one drawing.

**A mistake in the code is said once.** One unclosed bracket stops the whole app from compiling. Every screen used to turn into the same
error; now they keep what they last drew, and one note names the file and line. The canvas keeps its screens and links too,
because half a file has none. *Cost:* until it compiles, the canvas shows the version before.

**A theme colour lights up only where it is drawn.** Code like `quiet ? ink : accent` mentions both colours whichever it draws, so
a list of uses marked black buttons as red. The studio now asks each screen what every copy really paints, and marks, counts and
tries the new colour on those alone. What is scrolled away or under a sheet is counted apart. *Turned down:* working it out from the
code, which can't know a value at run time. *Cost:* the marks come a moment after you point, and saving can still change a place
no screen shows now.

**The app's colours follow the screens.** With dark screens you see and edit the dark values, because that is what you are looking
at. The Theme panel can still show the other. A colour with no dark value is one colour, changed in both.

**The changes button has a diff icon, not a fan.** One sheet read as a screen. The fan stands for things you can spread out, and
a list of edits isn't one.

**A weight that comes with the font isn't shown as chosen.** An Expo app loads one file for each weight, so a bold title has no
`fontWeight` and the browser says 400. The panel names the font instead, and the weights stay there to press.

**A change that was taken back stays in the list but isn't counted.** The number says how much differs from when you opened the app.

**A screen that shows nothing says which screen opens it.** *Turned down:* a guess at the values it waits for, which would show
a state the app never has. When most screens are empty, or not even the app's layout was drawn, it is the app that is broken: that
is said once, with a way to start it again.

**After an edit, you are still where you were.** The same element stays selected, found by the name its author gave it, or else its
nearest parent, because an agent or an editor may have rewritten the code around it. *Cost:* a renamed element with several others
like it can end on its parent.

**The screen a question is about stays whole beside the card.** The canvas zooms out a little when both don't fit, and goes back when
the card closes, unless you moved it yourself. *Turned down:* sliding the canvas, which cut off the screen being judged.
