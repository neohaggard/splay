# How Splay looks, and why

Splay shows someone's app. Their screens should be the most colourful thing in the window, so the tool is quiet, exact and
made of paper. Everything with character comes from one idea: **the fan**.

The values live in `apps/studio/src/styles/theme.css`. If this page and that file disagree, the file is right.

## The fan

To splay is to spread from one point. Sheets spread from one point mean **one thing, many places**: a style nine elements
share, a row drawn from a list, a component used on six screens, the parts of an app. One lone sheet means "only here".

- **Never use it as decoration.** If a fan doesn't stand for a number of real things, it doesn't belong.
- It appears as the logo, a part of the app, a shared value beside its control, the choice "all 9, or just this one", and
  the wait while an app builds. Opening an app deals the fan onto the canvas.

**Geometry.** On a 20-unit square: a sheet is 8 × 12 with corners of 1.8, and every sheet turns around the same point,
(10, 18.5), just below its bottom edge. Two to five sheets share 64° when open and sit 7° apart when stacked. More than five
things still draw as five. The front sheet has a full outline, the ones behind 62%. Large fans of real screens keep the
rules: one point below the cards, equal angles, front card on the right.

**The logo** is four sheets, open, in the first four fan colours, with an ink outline. In dark, the outline is light. Beside
it the name is set in Mona Sans, bold and wide.

**Card backs.** A screen that isn't running yet is a sheet in its part's colour, with rays from the same point, one of them straight up the middle. It turns over
only when the live screen is there, so nobody sees an empty white phone.

## Colour

**Six fan colours** mark the parts of an app: labels, layers, flow lines. They share one lightness and nearly one strength,
so no part looks more important than another. Never use them for buttons, status or emphasis. Screens that belong to no part
sit together under a neutral ink, `--fan--1`, so they never borrow another part's colour. Parts that touch on the canvas never
share one either: with more than six, the layout changes their order until they don't.

| | light | dark | text on light | text on dark |
|---|---|---|---|---|
| 0 coral | `oklch(0.7 0.155 40)` | `oklch(0.74 0.145 40)` | `oklch(0.48 0.13 38)` | `oklch(0.8 0.115 42)` |
| 1 ochre | `oklch(0.7 0.135 82)` | `oklch(0.74 0.13 82)` | `oklch(0.47 0.1 75)` | `oklch(0.8 0.115 84)` |
| 2 leaf | `oklch(0.7 0.15 138)` | `oklch(0.74 0.145 138)` | `oklch(0.46 0.11 140)` | `oklch(0.8 0.125 138)` |
| 3 lagoon | `oklch(0.7 0.115 200)` | `oklch(0.74 0.115 200)` | `oklch(0.46 0.085 205)` | `oklch(0.8 0.1 200)` |
| 4 violet | `oklch(0.7 0.14 308)` | `oklch(0.74 0.13 308)` | `oklch(0.48 0.14 308)` | `oklch(0.81 0.1 308)` |
| 5 rose | `oklch(0.7 0.155 358)` | `oklch(0.74 0.145 358)` | `oklch(0.49 0.15 358)` | `oklch(0.81 0.11 358)` |

**Selection is cobalt**, `oklch(0.53 0.235 263)`, and `oklch(0.62 0.2 262)` in dark. It is kept out of the fan and means one
thing: this is what you are working on. On a screen it always has a thin white edge outside it, so it reads over any app,
blue ones too. Not for links or main buttons.

**The rest is paper on a card table.** Neutrals lean a breath towards green: enough to be ours, too little to colour how you
judge an app. Desk (behind) `oklch(0.915 0.006 155)`, sheet (panels) `oklch(0.982 0.003 155)`, raise (what floats) white, ink
`oklch(0.23 0.012 165)`. In dark: desk 0.158, sheet 0.208, raise 0.25, ink 0.955. Things that float get lighter in dark,
because a shadow can't be seen there. The main button is ink, not a colour.

## Type

**Mona Sans**, self-hosted, open licence. Its width can change, so the letters can splay as well: titles are set wide, dense
labels narrow, and it is still one typeface. That is the reason for the choice; Inter can't do it.

| use | size / line | width | weight |
|---|---|---|---|
| hero | 52 / 52 | 125%, −0.035em | 700 |
| title | 20 / 25 | 112%, −0.012em | 700 |
| text | 15 / 20 and 13 / 18 | 100% | 475 |
| controls | 12 / 16 | 100% | 500 to 600 |
| small, dense | 11 / 16 | 88% | 475 |

Numbers that change use tabular figures. **Martian Mono**, condensed to 78%, is only for code and file names: if it is in
mono, it is really in the user's project. Sentence case everywhere. No capitals with wide spacing.

On the website the same face goes larger: headings at 125% width, weight 760, letter-spacing -0.045em, the first from 42 to
124 px and the rest from 34 to 72 px.

## Shape and space

A 4-point grid. Corners: 5 small parts, 7 controls, 11 rows and notes, 16 panels that float. Panels are docked and straight,
with one hairline: the canvas runs under them. Only what belongs to a spot on the canvas floats, next to that spot. No glass,
no gradients, no glow. Icons are Phosphor, regular; when an icon can show the thing itself (a screen with a tab bar, a row, a
gap), draw it.

## Motion

Motion shows where something came from, then gets out of the way.

- **Colour and hover** 120 ms. **Menus** grow from what opened them, 130 ms, from 96%.
- **Curves**: `cubic-bezier(0.2, 0.8, 0.2, 1)` for the interface, `cubic-bezier(0.22, 0.9, 0.26, 1)` for dealing.
- **The deal**: each sheet takes 640 ms and starts 42 ms after the last, in the order you read the canvas. It turns over in
  about 400 ms once its screen is live. Lines draw after that.
- **The wait is progress.** The hand spreads as the app really builds. No spinners, and no invented percentages.
- With reduced motion, everything arrives in place at once and nothing is lost.

## Voice

Plain and short, like a colleague at the next desk. Say what happened and what to do next.

- Say what people see: "6 elements share badge. Change which?", not "Shared style reference detected".
- "Your code", "your app", "just this one". Say *screen*, not *route*; *words*, not *text node*.
- Errors name the file and the fix. Never blame, never apologise twice, no exclamation marks.
- If something can't be edited, say why: "It comes in through `meet`."
- No "seamless", "effortless", "powerful", "supercharge". Claims come with a number or a picture.

## Moments that have to be right

- **The wait after the deal.** Screens start together, because that is quickest, and turn over the way you read them. A count
  says how many are done, and that a first time takes the longest.
- **Typing on a screen.** The app draws the words in its own type while you type. When they come from somewhere else, the
  panel says so in one line, "Set where Log uses Button", with a way to go there.
- **An app that opens on its onboarding.** Every screen would show the same page. One note says so, you go through it once on
  the canvas, and all the screens start from there.
- **A big app.** Labels keep their size when screens get small, so rows move apart to make room for them.
- **A narrow window.** Under 900 px the panels lie over the canvas, and step aside when a question comes up there.
- **Something missing.** Say what, then give the exact command, with a copy button. Keep what does work in view.

## What we don't do

Purple gradients, sparkle trails, chat as the home of the product, floating grey toolbars, cards inside cards, icons in
tinted circles, and demo screens that aren't the real thing.
