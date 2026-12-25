# The engine: reading and editing source

**It never runs the app's code.** Values are worked out by reading the source: names, imports, theme objects, simple
functions. *Turned down:* importing the theme, which would run someone's code inside Splay. *Cost:* values made by packages,
animations or phone sizes are shown as "not editable here", with the reason.

**Edits are text patches, not a printed syntax tree.** Babel says where things are; only the characters that change are
written. *Turned down:* recast and Prettier, which reflow lines nobody touched and argue with the project's formatter.
*Cost:* commas, indentation and comments are our job, which is why the corpus test exists.

**Each edit is drafted in memory, read back, then saved.** If the element doesn't end up with the value that was asked for,
the edit is refused and nothing is written. Several files are written all or none, each by renaming a finished copy,
and each is looked at once more right before that. A read-only file is refused.

**An element is a file, its place in the list of JSX elements, and a hash of the file.** The preview counts the same way, so
the app needs no ids in its code. An old reference still works after Splay's own edits, which it can follow exactly. After a change
from outside, the element's own text and the elements around it must be the same as they were; otherwise it is refused,
because the wrong element is worse than no element. *Turned down:* comparing only the order of tags, which took one of two
swapped twins for the other. *Cost:* after someone else edits the element you selected, you select it again.

**A shared style changes for one element by adding an override beside it,** in the file's own way: `[styles.card, { … }]`,
or `cn(shared, "p-5")` when the project's helper lets the later class win. *Cost:* overrides can pile up. The studio says how
many elements share a style, so changing all of them is one click away.

**Several elements restyled together are one change, all or none.** If everything that shares a style is among them, the shared style itself
changes, since a row of identical overrides says the same thing worse.

**A typed number that matches a token is offered, not swapped.** Except where a token already was: there, the matching one
from the same family is used, because that is what the code was saying.

**Tailwind values follow the project's config and are checked against the real compiler.** `rem` is 16, as on the web and in
Uniwind. NativeWind on a phone uses 14 unless told otherwise, so its default steps are slightly smaller there. Setting a text size
brings that step's line height along, as Tailwind means it to.

**Undo merges; it doesn't restore old files.** If a file changed elsewhere since, only Splay's part is taken back. When both
touched the same lines, undo stops and says so. *Cost:* history lives in memory and ends when Splay closes; git is the
long-term record.

**The list of changes says what differs now, not what was clicked.** A revert isn't listed; the change it took back is marked as undone.
So is one whose value was set back by hand or in another editor, which is checked on the text itself. ⌘Z still goes through every step.
*Turned down:* listing every step, which counted 2 when nothing differed.

**Wrapping keeps the look, so the new View takes over the element's place.** Position, share of the space and percentages move to it, and
the element fills it where it filled its parent. Measured in a browser on 1,376 combinations of parent and element: all but 2 stay
exactly where they were, and those are text with an aspect ratio. (The height of a text's own invisible box can change; its words don't move.) *Cost:* a constant such as `top: CORNER` is written as its number on the
View, and a place that depends on something while the app runs is refused. Styles passed in by whoever uses a component aren't seen.

**A style the sheet already has is used again** when every property is written the same. *Cost:* the two elements then share it, so a later
edit to one of them is an override.

**A component's unset props are offered from its own type,** and not from installed packages, whose long lists would bury them.

**The disk is checked on every call.** Watching files is only for telling the studio sooner. It costs about a millisecond per
hundred files, and means a missed notice can never lead to a wrong edit.

**A value is followed to where it is written, and only edited there when one place is left.** The words in a shared Button
live on the element that uses it, so the studio sends the chain an element was drawn through and the engine follows props,
children, defaults, constants, conditions and lists back to the source. The words on screen decide between the sides of a condition and the rows
of a list. If two places fit, or something unseen could be the source, it names them and changes nothing. *Turned down:* taking the best
match, and trusting the row's number in a filtered list. *Cost:* some text that is almost certainly a fallback stays read-only.

**A component's default is left alone when one element is edited.** That element gets the prop it left out. Changing the default is
a separate choice, because it changes everyone. Constants and data have no such middle way, so they are marked as shared.

**Words that code relies on can't be retyped.** Ids, and strings that are also a type's option, a key or something compared with, are refused with the line
that uses them. *Cost:* the check goes by the word, so an unrelated use of the same word nearby can block an edit.

**Edits keep the app typechecking.** The engine reads the types of the app's own components, enough to refuse a value or a style they
don't take. *Turned down:* running TypeScript on every edit, which takes seconds. *Cost:* types inside installed packages aren't
read, so a made-up icon name isn't caught.

**The corpus edits copies of real apps.** Invented examples are tidier than real code. `bun run corpus` makes and undoes
thousands of edits; `corpus:types` keeps them and compares TypeScript's errors before and after; `corpus:visible` runs the
app and counts how much of its text can be edited. The sample is built in. Other apps are listed in `corpus.local.json`, which isn't
committed.
