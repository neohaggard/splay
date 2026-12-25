import { showBoard, showSelection } from "../canvas/Canvas"
import { camera } from "../canvas/camera"
import { entry, num, roleOf } from "../lib/styles"
import { commit, duplicate, preview, redo, remove, undo } from "./edit"
import { openInEditor } from "./editor"
import { frames } from "./frames"
import { clearSelection, selectChild, selectParent, selectSibling, whenKnown } from "./selection"
import { get, holdChange, set, toast } from "./store"

export const setMode = (mode: "design" | "use") => {
  set({ mode, hover: undefined, editingText: false })
  frames.all.forEach(f => f.send({ type: "mode", mode }))
  if (mode === "use") { clearSelection(); const { active } = get(); if (active) showBoard(active) }
}

export const togglePanels = () => { const open = get().leftOpen || get().rightOpen; set({ leftOpen: !open, rightOpen: !open }) }

/** What the screen shows for a value the element doesn't set itself, so a nudge starts from there and not from nothing. */
const drawn = (prop: string) => { const { computed } = get(); return parseFloat(String(computed[prop] ?? computed[prop.replace(/Vertical$/, "Top").replace(/Horizontal$/, "Left")] ?? 0)) || 0 }

/** Arrow keys nudge what an element is for: words grow, anything else gets more or less space inside. */
let nudged: { prop: string; value: number; timer: number } | null = null
const nudge = (key: string, by: number) => {
  const { info } = get()
  if (!info || roleOf(info) === "closed") return
  const prop = roleOf(info) === "text" ? (key === "ArrowUp" || key === "ArrowDown" ? "fontSize" : "letterSpacing") : key === "ArrowUp" || key === "ArrowDown" ? (entry(info, "padding") ? "padding" : "paddingVertical") : entry(info, "padding") ? "padding" : "paddingHorizontal"
  const fixed = entry(info, prop)
  if (fixed?.editable === false) { toast(`This can’t be changed here. ${fixed.reason ?? ""}`.trim(), { bad: true }); return }
  const step = prop === "letterSpacing" ? 0.1 : 1, sign = key === "ArrowUp" || key === "ArrowRight" ? 1 : -1, from = nudged?.prop === prop ? nudged.value : num(entry(info, prop)) || drawn(prop)
  const value = Math.round((from + sign * by * step) * 10) / 10
  clearTimeout(nudged?.timer)
  preview({ [prop]: value })
  // One held key is one change, so undo takes it back in one step.
  const save = () => { clearTimeout(timer); nudged = null; holdChange(null); return commit({ [prop]: value }) }, timer = window.setTimeout(save, 420)
  nudged = { prop, value, timer }
  holdChange(save)
}

/** What a screen in use may ask of the studio: to look around and to stop using it. Never to change, undo or open anything. */
export const onFrameKey = ({ key, meta, ctrl }: { key: string; meta: boolean; ctrl: boolean }) => {
  if (key === "Escape") return setMode("design")
  if (!meta && !ctrl) return
  if (key === "=" || key === "+") camera.zoomTo(camera.view.z * 1.4)
  if (key === "-") camera.zoomTo(camera.view.z / 1.4)
  if (key === "0") camera.zoomTo(1)
  if (key === "\\") togglePanels()
  if (key.toLowerCase() === "k") set({ commandOpen: true })
}

const within = (e: KeyboardEvent, what: string) => !!(e.target as Element | null)?.closest?.(what)
const inField = (e: KeyboardEvent) => within(e, "input, textarea, [contenteditable]")
/** Something that is closing still has the keyboard for a moment, and no use for it. */
const typing = (e: KeyboardEvent) => inField(e) || within(e, "[role=dialog]:not([data-closed]), [role=menu]:not([data-closed])")
const onControl = (e: KeyboardEvent) => !!(e.target as Element | null)?.closest?.("button, [role=slider], [role=tree]")

export const onKey = (e: KeyboardEvent) => {
  const s = get(), mod = e.metaKey || e.ctrlKey, key = e.key.toLowerCase(), done = (run: () => void) => { e.preventDefault(); run() }
  if (!s.project) return
  if (mod && key === "k") return done(() => set({ commandOpen: !s.commandOpen }))
  // A colour is dragged in a dialog, and taking that back should work right there
  if (typing(e) && !(mod && (key === "\\" || ((key === "z" || key === "y") && !inField(e))))) return
  if (mod) {
    if (key === "z") return done(() => void (e.shiftKey ? redo() : undo()))
    if (key === "y") return done(() => void redo())
    if (key === "d") return done(() => whenKnown(duplicate))
    // Selecting all would only turn the panels' words blue
    if (key === "a" && !within(e, "pre")) return done(() => {})
    if (key === "o") return done(openInEditor)
    if (key === "\\") return done(togglePanels)
    if (key === "=" || key === "+") return done(() => camera.zoomTo(camera.view.z * 1.4))
    if (key === "-") return done(() => camera.zoomTo(camera.view.z / 1.4))
    if (key === "0") return done(() => camera.zoomTo(1))
    return
  }
  if (e.key === "Escape") return done(() => {
    if (s.question) return s.question.answer(null)
    if (s.comparing) return set({ comparing: undefined })
    if (s.changesOpen) return set({ changesOpen: false })
    if (s.mode === "use") return setMode("design")
    if (s.trail.length > 1) return selectParent()
    if (s.selection.length) return clearSelection()
    set({ active: undefined })
  })
  if (e.shiftKey && e.code === "Digit1") return done(() => showBoard())
  if (e.shiftKey && e.code === "Digit2") return done(showSelection)
  if (e.shiftKey && key === "enter") return done(selectParent)
  if (key === "?") return done(() => set({ helpOpen: true }))
  if (key === "v") return done(() => setMode("design"))
  if (key === "p") return done(() => setMode("use"))
  if (key === "c" && !e.shiftKey) return done(() => set({ changesOpen: !s.changesOpen }))
  if (onControl(e) || !s.selection.length || s.mode === "use") return
  if (key === "enter") return done(() => whenKnown(() => (get().info?.text?.editable ? set({ editingText: true }) : selectChild())))
  if (key === "tab") return done(() => selectSibling(e.shiftKey ? -1 : 1))
  if (key === "backspace" || key === "delete") return done(() => whenKnown(remove))
  if (key.startsWith("arrow")) return done(() => whenKnown(() => nudge(e.key, e.shiftKey ? 8 : 1)))
}
