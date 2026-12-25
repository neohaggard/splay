/**
 * The contract between Splay's four parts: engine (reads and edits source), server (runs everything),
 * bridge (lives inside each previewed screen) and studio (the UI). Change this file first, then its users.
 */

export { formatId, hashSource, parseId } from "./id.ts"

// ───────────────────────────── Elements ─────────────────────────────

/**
 * Points at one JSX element in source. `index` is its position in a pre-order walk of every JSXElement in the file
 * (fragments are not counted), so style and text edits never move it. `hash` is the short content hash of the file the
 * reference came from; the engine accepts a stale hash when the file's sequence of JSX tags is unchanged.
 */
export interface ElementRef {
  /** Relative to `Project.root`, with forward slashes. A shared package of a monorepo starts with `../`. */
  file: string
  index: number
  hash?: string
}

/** The string form carried on every element at runtime as the `data-splay` prop: `file#index@hash`. */
export type ElementId = string

export type StyleValue = string | number | null

/** Where a style value is written, which decides what editing it affects. */
export type StyleOrigin = "inline" | "sheet" | "class" | "default"

/**
 * Which copy of an element was picked, so a value set through props can be followed to where it is written. A `LiveNode`
 * has all of these fields: send them with `element.get`, and again with a text or style edit of the same node.
 */
export interface Through {
  /** Outermost first, as in `LiveNode.owners`. */
  owners: { id: ElementId; item?: number }[]
  /** As in `LiveNode.item`. A hint: a filtered or sorted list doesn't match the order in the source. */
  item?: number
  /** The words on screen. They tell the rows of a list, or the sides of a condition, apart. */
  text?: string
}

/** Where a value is really written, when that isn't on the element itself. */
export interface Origin {
  /** Ready to show: "Set where Today uses Button". */
  label: string
  file: string
  /** Counts from 1. */
  line: number
  /** The element it is written on, when it is written on one. */
  ref?: ElementRef
  /** Changing it can change other places too: a constant, a data file, or a component used more than once. */
  shared: boolean
  /** How many places, when that is known. */
  uses?: number
}

export interface StyleEntry {
  /** React Native style name, e.g. `paddingHorizontal`. */
  prop: string
  /** Resolved literal when statically known, otherwise null. */
  value: StyleValue
  /** What the source says, e.g. `spacing.md` or `p-4`. */
  raw: string
  origin: StyleOrigin
  /** The style's name when shared, e.g. `styles.card`. */
  sheet?: string
  /** Token name when the value comes from the theme. */
  token?: string
  /** How many JSX elements use the same declaration. 1 means only this one. */
  sharedBy: number
  /**
   * The condition this value needs, as written: `selected`, `!open`, `size === "lg"`, `dark:`. Absent when it always
   * applies. A property can appear once for each condition.
   */
  when?: string
  editable: boolean
  /** Plain-English reason when it isn't editable. */
  reason?: string
  /** Set when the value comes from somewhere else, such as a prop. */
  from?: Origin
}

/** `value` shows computed parts as written, e.g. `{count} sets`. They must come back unchanged in a text edit. */
export interface TextInfo { value: string; editable: boolean; reason?: string; from?: Origin }

/**
 * `choices` lists every value a prop takes, when those are a few fixed words. `unset` marks a prop the component offers and this
 * element doesn't set: `raw` is then empty, `value` null, and it says what kind of value a prop edit can give it.
 */
export interface PropEntry { name: string; raw: string; value: string | number | boolean | null; editable: boolean; choices?: string[]; unset?: "choice" | "switch" | "text" | "number" }

export interface ElementInfo {
  ref: ElementRef
  /** `View`, `Text`, `Card`, `Animated.View`. */
  tag: string
  kind: "container" | "text" | "image" | "input" | "component" | "other"
  /** Lines and columns count from 1. */
  line: number
  column: number
  endLine: number
  styles: StyleEntry[]
  /** Sentences about styling that can't be read from here, such as what a parent passes in. */
  styleNotes?: string[]
  text?: TextInfo
  props: PropEntry[]
  /** How the element is styled today, so new values are written the same way. */
  styling: "inline" | "sheet" | "class" | "none"
  /** Inside a `.map()`: one source element, many on screen. */
  repeated: boolean
  parent?: ElementRef
  children: ElementRef[]
  /** For a component: where it is defined and how many places use it. */
  component?: { name: string; file?: string; uses: number }
}

// ───────────────────────────── Project ─────────────────────────────

export interface Project {
  id: string
  name: string
  root: string
  expoVersion?: string
  styling: ("stylesheet" | "nativewind" | "uniwind")[]
  screens: Screen[]
  sections: Section[]
  links: ScreenLink[]
  tokens: Token[]
  isSample: boolean
  git?: { branch: string; dirty: number }
}

/** A part of the app: a tab, a route group, or a folder of related screens. `hue` 0–5 picks its fan colour; -1 is what is left over (`more`), drawn neutral. */
export interface Section { id: string; name: string; hue: -1 | 0 | 1 | 2 | 3 | 4 | 5 }

export interface Screen {
  /** The route pattern, e.g. `/recipe/[id]`. */
  id: string
  title: string
  file: string
  section: string
  /** `tab` | `stack` | `modal` | `sheet`, as the layout presents it. */
  presentation: "tab" | "stack" | "modal" | "sheet"
  params: { name: string; example: string; guessed: boolean }[]
  /** The path to load with example params filled in. */
  path: string
}

export interface ScreenLink { from: string; to: string; ref?: ElementRef }

export interface Token {
  /** Dotted path, e.g. `colors.accent`. */
  name: string
  group: "color" | "space" | "radius" | "type" | "shadow" | "other"
  value: StyleValue
  /** Set when the theme has a second value for dark. */
  dark?: StyleValue
  file: string
  uses: number
  editable: boolean
}

// ───────────────────────────── Edits ─────────────────────────────

/** `one` changes only this element, writing an override if needed. `shared` changes the declaration everywhere. */
export type EditScope = "one" | "shared"

/**
 * In a style edit, null removes the property and `when` picks one conditional value (see `StyleEntry.when`).
 * With `through`, text and style edits change the value where it is really written (see `Origin`); `ref` stays the element shown.
 * In a move or insert, `at` is a position in `ElementInfo.children` of the parent, counted without the moved element.
 */
export type Edit =
  | { type: "style"; ref: ElementRef; changes: Record<string, StyleValue | { token: string }>; scope: EditScope; when?: string; through?: Through }
  | { type: "text"; ref: ElementRef; value: string; through?: Through }
  | { type: "prop"; ref: ElementRef; name: string; value: string | number | boolean | null }
  | { type: "move"; ref: ElementRef; parent: ElementRef; at: number }
  | { type: "duplicate"; ref: ElementRef }
  | { type: "remove"; ref: ElementRef }
  | { type: "wrap"; ref: ElementRef; direction: "row" | "column" }
  | { type: "insert"; parent: ElementRef; at: number; what: "view" | "text" | "image" | "button" }
  | { type: "token"; name: string; value: StyleValue; mode?: "light" | "dark" }

/** A file's whole text on both sides of a change. */
export interface FileChange { file: string; before: string; after: string }

/** One undoable step. Edits to the same thing within a moment merge into one. */
export interface Change {
  id: string
  at: number
  /** Plain words: "Card padding 16 → 20". */
  summary: string
  /** `header` is there when it gives its screen a header of its own or takes that away, or anything else a screen tells its navigator. */
  files: { file: string; added: number; removed: number; header?: "sets" | "drops" }[]
  /** Not in the app any more: undone, reverted, or put back by a later edit. */
  undone: boolean
  /** The change that this one took back. In an answer or event only: a step that just takes others back isn't listed. */
  reverts?: string
}

// ───────────────────────────── Frames (studio ↔ bridge, postMessage) ─────────────────────────────

export interface Rect { x: number; y: number; width: number; height: number }

/** One rendered element. The same `id` appears many times when the source element is repeated or reused. */
export interface LiveNode {
  key: string
  id: ElementId
  /** Outermost first: the components this element is rendered through. */
  owners: { id: ElementId; name: string; item?: number }[]
  /** Its place in the array it was drawn from, counting nulls. Missing for anything that isn't a direct child of an array. */
  item?: number
  name: string
  rect: Rect
  radius?: number
  text?: string
}

export interface LiveTree { node: LiveNode; children: LiveTree[] }

/**
 * Computed look, used to show real numbers when source only has an expression. `paints` holds the colours the element really
 * puts on screen, as `#d92d10 #ffffff80`: its own, and those of anything inside it that isn't an element of the source.
 */
export type ComputedStyle = Record<string, string | number>

export type ToFrame =
  | { splay: 1; type: "hello"; frame: string }
  | { splay: 1; type: "mode"; mode: "design" | "use" }
  | { splay: 1; type: "hitTest"; req: number; x: number; y: number }
  | { splay: 1; type: "tree"; req: number }
  | { splay: 1; type: "track"; ids: ElementId[] }
  | { splay: 1; type: "inspect"; req: number; key: string }
  /** Try a value on screen before it is written. An empty object clears it. `key` limits it to one copy in this frame. */
  | { splay: 1; type: "preview"; id: ElementId; styles: Record<string, StyleValue>; key?: string }
  /** `value` is written as `TextInfo.value` is: computed parts keep showing what they show. `item` limits it to one row of a list, and `key` to one copy in this frame. That copy's words are replaced whole. */
  | { splay: 1; type: "previewText"; id: ElementId; value: string | null; item?: number; key?: string }
  /** Where the characters from `start` to `end` of an element's words are drawn. The studio draws the caret there while you type. */
  | { splay: 1; type: "caret"; req: number; key: string; start: number; end: number }
  | { splay: 1; type: "scheme"; scheme: "light" | "dark" }
  | { splay: 1; type: "scroll"; x: number; y: number; dx: number; dy: number }
  | { splay: 1; type: "navigate"; path: string }
  /** A picture of the screen as it is now. `scale` is pixels per point, 2 when left out. */
  | { splay: 1; type: "snapshot"; req: number; scale?: number }
  /** Asks for everything the app has saved in this frame, to give to the others. */
  | { splay: 1; type: "capture"; req: number }

export type FromFrame =
  /** Something is on screen. `lockedScheme` is set when the app's config allows only light or only dark. */
  | { splay: 1; type: "ready"; frame: string; path: string; background: string; lockedScheme?: "light" | "dark" }
  /** Everything under the point, outermost first. */
  | { splay: 1; type: "hit"; req: number; stack: LiveNode[] }
  | { splay: 1; type: "tree"; req: number; root: LiveTree | null }
  | { splay: 1; type: "rects"; nodes: LiveNode[] }
  /** One rect for each line, in the frame's own pixels; a rect of no width when `start` equals `end`. Empty when it can't be measured. */
  | { splay: 1; type: "caret"; req: number; rects: Rect[] }
  | { splay: 1; type: "inspected"; req: number; computed: ComputedStyle }
  | { splay: 1; type: "path"; path: string }
  /**
   * The screen has settled with nothing visible on it, some seconds after `ready`; `false` once something is. Screens that draw
   * something never send it. It ends with the page: after another `ready` it is sent again if it still holds.
   * `app` is set when none of the app was drawn, layouts included. That, or most screens being blank at once, means the app or
   * the preview is broken, and not that this screen waits for another.
   */
  | { splay: 1; type: "blank"; blank: boolean; app?: true }
  /** New code is on screen, so earlier errors no longer hold. */
  | { splay: 1; type: "updated" }
  /** Native-only parts this screen draws as labelled placeholders. Sent again as more appear. */
  | { splay: 1; type: "nativeOnly"; parts: { module: string; name: string; reason: string }[] }
  /** Pass `state` to the server unread: it can hold a session. */
  | { splay: 1; type: "captured"; req: number; state: unknown }
  | { splay: 1; type: "error"; message: string; file?: string; line?: number }
  | { splay: 1; type: "snapshot"; req: number; image: string | null }
  /** Use mode only, while the screen has focus: Escape, and anything pressed with ⌘ or Ctrl, so zooming and leaving still work. The studio obeys only from the screen someone is in, and never edits or undoes for one. */
  | { splay: 1; type: "key"; key: string; meta: boolean; ctrl: boolean; shift: boolean; alt: boolean }
  /** Use mode only: a pinch or Ctrl+wheel over the screen, which zooms the canvas and not the page. */
  | { splay: 1; type: "pinch"; x: number; y: number; delta: number }

// ───────────────────────────── Server (studio ↔ server) ─────────────────────────────

/**
 * How the studio proves it is the studio. `splay` opens `http://127.0.0.1:<port>/#token=<token>`; the studio keeps the
 * token in sessionStorage, removes it from the address, and sends it as this header on every `/api` call. For events:
 * `new WebSocket("ws://<host>/events", [EVENTS_PROTOCOL, token])`. A 401 means the tab outlived its server: say so.
 */
export const TOKEN_HEADER = "x-splay-token"
export const EVENTS_PROTOCOL = "splay"

/** Called as `POST /api/<method>` with a JSON body. Errors are `{ error: { message, hint?, code? } }`.
 * `code` is the engine's, e.g. `unchanged` for an edit that would change nothing, which needs no message on screen. */
export interface Api {
  "projects.recent": { in: {}; out: { name: string; root: string; at: number; icon?: string; missing?: boolean }[] }
  "projects.browse": { in: { path?: string }; out: { path: string; parent?: string; entries: { name: string; path: string; isExpo: boolean }[] } }
  "projects.open": { in: { root: string } | { sample: true }; out: Project }
  "projects.close": { in: {}; out: {} }
  "project.get": { in: {}; out: Project | null }
  "screen.params": { in: { screen: string; params: Record<string, string> }; out: Screen }
  /**
   * Gives every frame what one frame has stored (the bridge's `FrameClient.capture()`), so screens behind onboarding or
   * sign-in can show. Kept for next time, outside the project. `null` goes back to a fresh app. Reload frames afterwards.
   */
  "preview.state": { in: { state: unknown }; out: {} }
  "element.get": { in: { ref: ElementRef; through?: Through }; out: ElementInfo }
  "element.source": { in: { ref: ElementRef; context?: number }; out: { code: string; startLine: number; line: number; endLine: number } }
  "element.open": { in: { ref: ElementRef }; out: {} }
  /** Opens the file that doesn't compile, see the `build` event. */
  "build.open": { in: {}; out: {} }
  /** Everywhere a theme token or a shared style declaration is used, so all of it can light up and preview at once. */
  "usage.find": { in: { token: string } | { ref: ElementRef; prop: string }; out: { uses: { ref: ElementRef; prop: string }[] } }
  /** `offers` names tokens with the exact value that was just typed, so the studio can suggest using one. */
  "edit.apply": {
    /**
     * With `edits`, several elements are restyled, duplicated or removed as one change, all or nothing. Every ref describes the files as
     * they were before the call. Edits that change nothing are skipped; two that lead to one place in the code must agree.
     */
    in: { edit: Edit } | { edits: Edit[] }
    /** After style edits, `refs` line up with `edits`. */
    out: { change: Change; ref?: ElementRef; refs?: ElementRef[]; offers?: { prop: string; token: string }[] }
  }
  /** Every change since the project was opened, oldest first. The ones not `undone` are what really differs now. */
  "history.list": { in: {}; out: Change[] }
  "history.undo": { in: {}; out: { change: Change | null } }
  "history.redo": { in: {}; out: { change: Change | null } }
  "history.revert": { in: { id: string }; out: { change: Change } }
  "history.diff": { in: { id?: string }; out: FileChange[] }
  "native.status": { in: {}; out: { available: boolean; devices: NativeDevice[]; reason?: string } }
  "native.capture": { in: { screen: string; udid?: string }; out: { image: string; at: number } }
}

/** `reason` is set when Splay won't use this device, e.g. something else booted it. */
export interface NativeDevice { udid: string; name: string; booted: boolean; reason?: string }

/** Why the app's code doesn't compile. `file` is in the project, or a full path when it is somewhere else. */
export interface BuildProblem { message: string; file?: string; line?: number }

/** What the desktop app tells the `splay` it started, over their channel. Closing the channel ends that `splay`. */
export interface ToCommand { open: string }

/** What that `splay` says back: the address to show, token included, once, and any problem with what it was asked. */
export type FromCommand = { url: string } | { problem: { message: string; hint?: string } }

/** Sent over the `/events` WebSocket. */
export type ServerEvent =
  | { type: "boot"; stage: "installing" | "reading" | "starting" | "bundling" | "ready" | "failed"; progress?: number; detail?: string; previewUrl?: string }
  | { type: "project"; project: Project }
  | { type: "change"; change: Change; canUndo: boolean; canRedo: boolean }
  | { type: "files"; files: string[] }
  /** The latest save doesn't compile, so every screen still shows the version before it. Null once it does again. */
  | { type: "build"; problem: BuildProblem | null }
