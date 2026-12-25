import type { BuildProblem, Change, ComputedStyle, ElementInfo, Project, Token } from "@splay/protocol"
import { create } from "zustand"

import type { Connection } from "../client"
import type { DeviceId } from "./devices"
import type { Layer, Level } from "./levels"

/** One live screen on the canvas. A dynamic screen can have several, one per state. */
export interface Board { id: string; screen: string; path: string; params?: Record<string, string>; device: DeviceId; scheme: "light" | "dark"; extra: boolean }

export interface FrameState { status: "waiting" | "loading" | "ready" | "error"; path?: string; error?: string; /** Goes up whenever the screen redraws, so trees know to refresh. */ version: number; /** Parts only a phone can draw, shown here as labelled stand-ins. */ nativeOnly?: { name: string; reason: string }[]; lockedScheme?: "light" | "dark"; /** It has settled and shows nothing at all. */ blank?: boolean; /** Not even the app's own layout was drawn. */ blankApp?: boolean; /** The app's own background, for what Splay writes on it. */ background?: string }

export interface Boot { stage: "installing" | "reading" | "starting" | "bundling" | "ready" | "failed"; progress?: number; detail?: string; previewUrl?: string }

export interface Problem { message: string; hint?: string; retry?: () => void }
export interface Toast { id: number; text: string; action?: { label: string; run: () => void }; bad?: boolean }

/** A shared style is about to change: which of its places should it change? */
export interface ScopeQuestion { title: string; count?: number; answer: (scope: "one" | "shared" | null) => void; hover: (scope: "one" | "shared") => void }

export interface StudioState {
  connection: Connection
  project: Project | null
  boot: Boot | null
  problem: Problem | null
  /** The screens are out of the hand and in their places. */
  dealt: boolean

  boards: Board[]
  frames: Record<string, FrameState>
  layers: Record<string, Layer[]>
  /** The board being worked on. */
  active?: string
  selection: Level[]
  trail: Level[]
  hover?: { board: string; level: Level }
  /** Other places the selected style or token is used, lit up while it is being changed. */
  ghosts: { board: string; level: Level }[]
  /** What the source says about the selection, and the same as it is in the state being edited. */
  source: ElementInfo | null
  info: ElementInfo | null
  when?: string
  /** What it measures on screen, for values the source leaves to a component or a default. */
  computed: ComputedStyle
  editingText: boolean

  mode: "design" | "use"
  scopes: Record<string, "one" | "shared">
  question: ScopeQuestion | null

  changes: Change[]
  /** Whether there is a change to take back. Known from the list too, for a page that has just been loaded. */
  canUndo: boolean
  canRedo: boolean

  left: "screens" | "theme"
  leftOpen: boolean
  rightOpen: boolean
  changesOpen: boolean
  commandOpen: boolean
  helpOpen: boolean
  comparing?: string
  /** Why the latest save doesn't compile. */
  build: BuildProblem | null
  /** The screen the user is getting past onboarding in, and what they started from. */
  wall?: { board: string; path: string }
  theme: "light" | "dark" | "system"
  toasts: Toast[]
}

const savedTheme = (localStorage.getItem("splay.theme") as StudioState["theme"] | null) ?? "system"

export const emptyWorkspace = {
  boards: [], frames: {}, layers: {}, active: undefined, selection: [], trail: [], hover: undefined, ghosts: [], info: null, source: null, when: undefined, computed: {}, build: null, wall: undefined, editingText: false, mode: "design", scopes: {}, question: null,
  changes: [], canUndo: false, canRedo: false, changesOpen: false, comparing: undefined, dealt: false,
} satisfies Partial<StudioState>

export const useStudio = create<StudioState>()(() => ({
  ...emptyWorkspace, connection: "connecting", project: null, boot: null, problem: null, left: "screens", leftOpen: innerWidth >= 900, rightOpen: innerWidth >= 900, commandOpen: false, helpOpen: false, theme: savedTheme, toasts: [],
}))

export const get = useStudio.getState
export const set = useStudio.setState

type Patch = (s: ReturnType<typeof get>) => Partial<ReturnType<typeof get>>
let waiting: Patch[] = [], due: Promise<void> | undefined
/**
 * For news from the screens. One save makes every screen report within a few milliseconds, each in a task of its own.
 * Drawing the studio for each one is slow at 40 screens, and past about 50 React stops with an error and drops the rest.
 */
export const setSoon = (change: Patch): Promise<void> => {
  waiting.push(change)
  return (due ??= new Promise(done => setTimeout(() => {
    const all = waiting
    waiting = []
    due = undefined
    set(s => all.reduce((next, one) => ({ ...next, ...one(next) }), s))
    done()
  })))
}

let unsaved: (() => Promise<void>) | null = null
/** Keeps a change that is still being made, such as a held arrow key, until it's saved or `saveNow` asks for it. */
export const holdChange = (save: typeof unsaved) => { unsaved = save }
/** Writes it now, because something is about to happen that it has to come before: another selection, an undo, leaving. */
export const saveNow = () => { const save = unsaved; unsaved = null; return save?.() }

export const boardOf = (id?: string) => get().boards.find(b => b.id === id)
export const screenOf = (id?: string) => get().project?.screens.find(s => s.id === id)
/** Whether a screen is light or dark now; an app can allow only one. */
export const schemeOf = (id?: string) => get().frames[id ?? ""]?.lockedScheme ?? boardOf(id)?.scheme ?? "light"
/** What the whole canvas is: dark only when every screen is. */
export const useScheme = () => useStudio(s => (s.boards.length > 0 && s.boards.every(b => (s.frames[b.id]?.lockedScheme ?? b.scheme) === "dark") ? "dark" : "light"))
/** The theme the selected screen is in, or the canvas when none is. */
export const useSchemeHere = () => { const all = useScheme(), here = useStudio(s => (s.active ? s.frames[s.active]?.lockedScheme ?? s.boards.find(b => b.id === s.active)?.scheme : undefined)); return here ?? all }
export const hueOf = (screen?: string) => { const { project } = get(), s = project?.screens.find(x => x.id === screen); return project?.sections.find(x => x.id === s?.section)?.hue ?? -1 }

let toastId = 0
export const toast = (text: string, options: Omit<Toast, "id" | "text"> = {}) => {
  const id = ++toastId
  // News replaces older news, so a few quick undos don't pile up. A problem or something to press stays its time.
  set(s => ({ toasts: [...s.toasts.filter(t => (t.bad || t.action) && t.text !== text).slice(-2), { id, text, ...options }] }))
  setTimeout(() => dismiss(id), options.bad || options.action ? 7000 : 3600)
}
export const dismiss = (id: number) => set(s => ({ toasts: s.toasts.filter(t => t.id !== id) }))
/** Turns a failed call into words, instead of a promise nobody caught. */
export const report = (error: unknown) => {
  const e = error as { message?: string; hint?: string; code?: string }
  // Setting something to what it already is isn't a problem worth a word.
  if (e.code === "unchanged") return
  toast([e.message ?? "Something went wrong.", e.hint].filter(Boolean).join(" "), { bad: true })
}

const NO_TOKENS: Token[] = []
export const useTokens = () => useStudio(s => s.project?.tokens ?? NO_TOKENS)
const NO_LAYERS: Layer[] = []
/** What is on a screen; nothing until it has said so. */
export const useLayers = (board: string) => useStudio(s => s.layers[board] ?? NO_LAYERS)
