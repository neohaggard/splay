import type { FromFrame, Project, ServerEvent } from "@splay/protocol"

import { client } from "../client"
import { NARROW } from "../lib/window"
import type { DeviceId } from "./devices"
import { forgetDrawn } from "./drawn"
import { frames, type Push } from "./frames"
import { forgetInfos, moveRects, refreshLayers, select } from "./selection"
import { onFrameKey } from "./shortcuts"
import { boardOf, emptyWorkspace, get, report, saveNow, set, setSoon, toast, type Board } from "./store"

// ─────────── Opening ───────────

export const open = async (input: { root: string } | { sample: true }) => {
  set({ problem: null, boot: { stage: "reading" } })
  try {
    adopt(await client.call("projects.open", input))
  } catch (e) {
    const { message, hint } = e as { message: string; hint?: string }
    set({ boot: null, problem: { message, hint, retry: () => void open(input) } })
  }
}

export const close = async () => {
  await client.call("projects.close", {}).catch(() => {})
  leave()
}

/** Stops the app and starts it from nothing. Opening one that runs already changes nothing, so it is closed first, and with it goes what could be undone. */
export const restart = async (project: Project) => { await close(); await open(project.isSample ? { sample: true } : { root: project.root }) }

const leave = () => { frames.closeAll(); forgetInfos(); set({ ...emptyWorkspace, project: null, boot: null, problem: null }) }

const adopt = (project: Project) => {
  const same = get().project?.root === project.root
  if (!same) { frames.closeAll(); forgetInfos(); set({ ...emptyWorkspace }) }
  const boards = arrange(project, same ? get().boards : recall(project)), { active } = get()
  // Its screen is gone, and what stays chosen out of sight could still be changed by a key
  if (active && !boards.some(b => b.id === active)) select(undefined, [])
  set({ project, boards })
}

// ─────────── Boards ───────────

/** The path of a screen for some example params, without asking the server. */
const pathFor = (id: string, params: Record<string, string>) => Object.entries(params).reduce((p, [k, v]) => p.replace(`[...${k}]`, v).replace(`[${k}]`, encodeURIComponent(v)), id)

/** One board for each screen the project has now, keeping sizes, themes and extra states that were set up before. */
const arrange = (project: Project, before: Board[]): Board[] => project.screens.flatMap(s => {
  const own = before.filter(b => b.screen === s.id), main = own.find(b => !b.extra)
  return [{ id: s.id, screen: s.id, device: "iphone" as const, scheme: "light" as const, extra: false, ...main, path: s.path }, ...own.filter(b => b.extra)]
})

const memory = (root: string) => `splay.canvas:${root}`
const recall = (project: Project): Board[] => { try { return JSON.parse(localStorage.getItem(memory(project.root)) ?? "[]") as Board[] } catch { return [] } }
const remember = () => { const { project, boards } = get(); if (project) localStorage.setItem(memory(project.root), JSON.stringify(boards.filter(b => b.extra || b.device !== "iphone" || b.scheme !== "light"))) }
const change = (ids: string[], patch: Partial<Board>) => { set(s => ({ boards: s.boards.map(b => (ids.includes(b.id) ? { ...b, ...patch } : b)) })); remember() }

export const setDevice = (ids: string[], device: DeviceId) => change(ids, { device })
export const setScheme = (ids: string[], scheme: Board["scheme"]) => { change(ids, { scheme }); ids.forEach(id => frames.get(id)?.send({ type: "scheme", scheme })); forgetDrawn() }

export const setParams = async (id: string, params: Record<string, string>) => {
  const board = boardOf(id)
  if (!board) return
  if (board.extra) change([id], { params, path: pathFor(board.screen, params) })
  else {
    try { const screen = await client.call("screen.params", { screen: board.screen, params }); set(s => ({ project: s.project && { ...s.project, screens: s.project.screens.map(x => (x.id === screen.id ? screen : x)) } })); change([id], { path: screen.path }) } catch (e) { return report(e) }
  }
  frames.get(id)?.send({ type: "navigate", path: boardOf(id)!.path })
}

/** Brings a screen that was used to go somewhere else back to its own page. */
export const goHome = (id: string) => { const board = boardOf(id); if (board) frames.get(id)?.send({ type: "navigate", path: board.path }) }

export const addState = (screen: string, params: Record<string, string>) => {
  const s = get(), last = s.boards.findLastIndex(b => b.screen === screen), from = s.boards[last]
  if (!from) return
  const board: Board = { ...from, id: `${screen}~${Date.now().toString(36)}`, extra: true, params, path: pathFor(screen, params) }
  set({ boards: s.boards.toSpliced(last + 1, 0, board) })
  remember()
  select(board.id, [])
}

export const removeState = (id: string) => {
  const s = get(), at = s.boards.findIndex(b => b.id === id), board = s.boards[at]
  if (!board?.extra) return
  frames.close(id)
  set({ boards: s.boards.filter(b => b.id !== id) })
  if (s.active === id) select(board.screen, [])
  remember()
  toast("State removed from the canvas.", { action: { label: "Undo", run: () => { set(x => ({ boards: x.boards.toSpliced(at, 0, board) })); remember() } } })
}

// ─────────── Listening ───────────

const frameState = (id: string, patch: Partial<ReturnType<typeof get>["frames"][string]>) => setSoon(s => ({ frames: { ...s.frames, [id]: { ...(s.frames[id] ?? { status: "waiting", version: 0 }), ...patch } } }))
export const markLoading = (id: string) => { if (get().frames[id]?.status !== "ready") frameState(id, { status: "loading" }) }

const isInUse = (id: string) => get().mode === "use" && get().active === id
/**
 * Whether the keyboard is in this screen. Any code in the app can send the studio messages, packages included, but only
 * a person moves the keyboard into a frame.
 */
const hasKeyboard = (id: string) => isInUse(id) && frames.get(id)?.owns((document.activeElement as HTMLIFrameElement | null)?.contentWindow ?? null) === true

const onFrame = (id: string, m: Push | FromFrame) => {
  const version = (get().frames[id]?.version ?? 0) + 1
  switch (m.type) {
    case "ready": {
      frameState(id, { status: "ready", path: m.path, error: undefined, version, lockedScheme: m.lockedScheme, background: m.background, blank: false, blankApp: false })
      const link = frames.get(id), board = boardOf(id)
      link?.send({ type: "mode", mode: get().mode })
      if (board?.scheme === "dark") link?.send({ type: "scheme", scheme: "dark" })
      return void refreshLayers(id)
    }
    case "updated": forgetDrawn(); frameState(id, { status: "ready", error: undefined, version }); return void refreshLayers(id)
    case "blank": return frameState(id, { blank: m.blank, blankApp: m.app })
    case "nativeOnly": return frameState(id, { nativeOnly: m.parts })
    case "path": {
      frameState(id, { path: m.path })
      forgetDrawn()
      // The layers are another screen's now, once it has drawn
      return void setTimeout(() => void refreshLayers(id), 350)
    }
    case "rects": return moveRects(id, m.nodes)
    case "error": return frameState(id, { status: "error", error: [m.message, m.file && `${m.file}${m.line ? `, line ${m.line}` : ""}`].filter(Boolean).join("\n"), version })
    case "key": return hasKeyboard(id) ? onFrameKey(m) : undefined
    case "pinch": return isInUse(id) ? void window.dispatchEvent(new CustomEvent("splay:pinch", { detail: { board: id, x: m.x, y: m.y, delta: m.delta } })) : undefined
  }
}

/** A page that was just loaded has to work out from the list what can be taken back; after that every change says so itself. */
const refreshChanges = async (fresh = false) => { const changes = await client.call("history.list", {}).catch(() => null); if (changes) set({ changes: [...changes].reverse(), ...(fresh && { canUndo: changes.some(c => !c.undone), canRedo: !!changes.at(-1)?.undone }) }) }

const onServer = (e: ServerEvent) => {
  switch (e.type) {
    case "boot": {
      const { type: _, ...boot } = e
      // Before there is a project, nothing else would show that it went wrong
      if (!get().project && boot.stage === "failed") return set({ boot: null, problem: { message: boot.detail ?? "That didn’t open." } })
      // An app that stopped and is started again: the screens stay as they are until there is a new one to load
      const before = get().dealt ? get().boot : null
      set({ boot: before ? { previewUrl: before.previewUrl, ...boot } : boot })
      return before && before.stage !== "ready" && boot.stage === "ready" ? get().boards.forEach(b => frames.reload(b.id)) : undefined
    }
    case "project": return adopt(e.project)
    case "change": {
      set({ canUndo: e.canUndo, canRedo: e.canRedo })
      // A navigator keeps what a screen told it until the page is loaded again, so a header that was hidden would stay hidden
      if (e.change.files.some(f => f.header === (e.change.undone ? "sets" : "drops"))) setTimeout(() => get().boards.forEach(b => frames.reload(b.id)), 300)
      return void refreshChanges()
    }
    case "files": return forgetInfos()
    case "build": return set({ build: e.problem })
  }
}

export const start = () => {
  frames.onPush = onFrame
  // Leaving the field someone is typing in saves it, as it does anywhere else
  addEventListener("pagehide", () => { void saveNow(); if (document.activeElement instanceof HTMLElement) document.activeElement.blur() })
  // Beside the canvas both panels fit; over it they would cover it
  matchMedia(`(min-width: ${NARROW}px)`).addEventListener("change", ({ matches }) => set({ leftOpen: matches, rightOpen: matches }))
  client.onEvent(onServer)
  client.onConnection(connection => {
    set({ connection })
    if (connection !== "open") return
    void client.call("project.get", {}).then(p => { if (!p) return; if (!get().project) adopt(p); void refreshChanges(true) }).catch(() => {})
  })
}
