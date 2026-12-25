import type { ElementInfo, ElementRef, LiveNode, Through } from "@splay/protocol"

import { client } from "../client"
import { idKey, refKey, toId } from "../lib/ids"
import { drawnWhen } from "../lib/conditions"
import { asSeen } from "./conditions"
import { deviceOf } from "./devices"
import { frames } from "./frames"
import { flatten, layersOf, levelsOf, pathTo, pick, type Level } from "./levels"
import { boardOf, get, report, saveNow, screenOf, set, setSoon, useStudio } from "./store"

// ─────────── What the source says about an element ───────────

const infos = new Map<string, Promise<ElementInfo>>()
/** Asked for once per version of the file, and per copy: two Buttons share one Text inside but not its words. */
export const infoOf = (ref: ElementRef, through?: Through): Promise<ElementInfo> => {
  const id = through ? `${toId(ref)} ${JSON.stringify(through)}` : toId(ref)
  let found = infos.get(id)
  if (!found) { found = client.call("element.get", { ref, through }); infos.set(id, found); found.catch(() => infos.delete(id)) }
  return found
}
export const forgetInfos = () => infos.clear()

let asked = 0
const refreshInfo = async () => {
  const turn = ++asked, level = get().selection.at(-1)
  if (!level) return set({ info: null, source: null, when: undefined, computed: {} })
  const [source, computed] = await Promise.all([infoOf(level.ref, level.through).catch(() => null), frames.get(get().active)?.inspect(level.key) ?? {}])
  if (turn !== asked) return
  // An element that was just selected shows the state it is in; after that the choice is the person's
  const before = get().source, same = before?.ref.file === source?.ref.file && before?.ref.index === source?.ref.index
  const when = !same ? drawnWhen(source, computed) : source?.styles.some(s => s.when === get().when) ? get().when : undefined
  set({ source, info: asSeen(source, when), when, computed })
}

/** Whether what is known is about the element that is selected now, and not the one before it. */
const isKnown = () => { const { info, selection } = get(), level = selection.at(-1); return !!info && !!level && refKey(info.ref) === refKey(level.ref) }
let arriving: Promise<unknown> | null = null
/** Something new is on its way and will be selected, so a key pressed until then is for that and not for what it was made from. */
export const awaitArrival = (coming: Promise<unknown>) => { arriving = coming; void coming.finally(() => { if (arriving === coming) arriving = null }) }

/**
 * Does something to the selected element once its source is known. That is a moment after the click, and a key pressed
 * in that moment would otherwise go to the element chosen before. Forgotten when something else is selected meanwhile. Its
 * turn starts from the top, because the key before it may have just made something new.
 */
export const whenKnown = (act: () => void) => {
  if (arriving) { const made = moves; return void arriving.then(() => { if (moves === made) whenKnown(act) }) }
  if (isKnown()) return act()
  const key = get().selection.at(-1)?.key
  if (!key) return
  const stop = useStudio.subscribe(s => { if (s.selection.at(-1)?.key !== key) return done(); if (isKnown()) { done(); whenKnown(act) } }), late = setTimeout(stop, 5000), done = () => { clearTimeout(late); stop() }
}

// ─────────── Selecting ───────────

let moves = 0
/** Goes up each time the person chooses something or scrolls a screen, so late news can tell whether they are still where they were. */
export const movesMade = () => moves
export const scrollScreen = (board: string, x: number, y: number, dx: number, dy: number) => { moves++; frames.get(board)?.send({ type: "scroll", x, y, dx, dy }) }

export const select = (board: string | undefined, selection: Level[], trail: Level[] = selection) => {
  moves++
  void saveNow()
  // Choosing something else is no answer, so what was being tried goes back
  get().question?.answer(null)
  const before = get().active
  if (before && before !== board) frames.get(before)?.track([])
  set({ active: board, selection, trail, hover: undefined, ghosts: [], editingText: false, question: null })
  frames.get(board)?.track(selection.map(l => toId(l.ref)))
  void refreshInfo()
}
export const clearSelection = () => select(get().active, [])
export const selectBoard = (id: string) => select(id, [])

export const levelsAt = async (board: string, x: number, y: number) => levelsOf((await frames.get(board)?.hitTest(x, y)) ?? [])

export type Depth = "outer" | "deeper" | "deepest"
let last: Promise<unknown> = Promise.resolve()
/** One click at a time: a double-click goes one level deeper than what its first click picked, so it has to know that. */
export const selectAt = (board: string, x: number, y: number, depth: Depth, add = false) => (last = last.then(() => pickAt(board, x, y, depth, add)))

const pickAt = async (board: string, x: number, y: number, depth: Depth, add: boolean) => {
  const levels = await levelsAt(board, x, y), { active, trail, selection } = get(), here = active === board ? trail : []
  if (!levels.length) return selectBoard(board)
  const screen = deviceOf(boardOf(board)!.device), last = here.at(-1), at = last ? levels.findIndex(l => l.key === last.key) : -1
  // A double-click on words is for changing them, however many boxes they are in
  const leaf = levels.at(-1)!, words = depth === "deeper" && leaf.text !== undefined && !!(await infoOf(leaf.ref, leaf.through).catch(() => null))?.text?.editable
  const target = depth === "deepest" || words ? levels.at(-1)! : depth === "deeper" && at >= 0 ? levels[Math.min(at + 1, levels.length - 1)]! : pick(levels, screen, here)
  if (!target) return selectBoard(board)
  const way = levels.slice(0, levels.indexOf(target) + 1)
  if (add && active === board) {
    const has = selection.some(l => l.key === target.key), next = has ? selection.filter(l => l.key !== target.key) : [...selection, target]
    return select(board, next, next.length ? way : [])
  }
  select(board, [target], way)
}

export const selectLayer = (board: string, key: string, add = false) => {
  const way = pathTo(get().layers[board] ?? [], key), target = way.at(-1)
  if (!target) return
  if (add && get().active === board) { const now = get().selection; return select(board, now.some(l => l.key === key) ? now.filter(l => l.key !== key) : [...now, target], way) }
  select(board, [target], way)
  bringIntoView(board, target)
}

/** Apps keep a header and a tab bar over what scrolls, so an element behind one is as good as out of sight. */
const EDGE = 0.12
/** Scrolls inside the screen when the layer is above or below what's showing. */
const bringIntoView = (board: string, { rect }: Level, edge = 0) => {
  const { width, height } = deviceOf(boardOf(board)!.device), middle = rect.y + rect.height / 2, room = height * edge
  if (rect.y >= room && (rect.y + rect.height <= height - room || rect.height > height)) return
  frames.get(board)?.send({ type: "scroll", x: width / 2, y: height / 2, dx: 0, dy: middle - height / 2 })
}

export const selectParent = () => { const { active, trail } = get(); if (!active) return; if (trail.length <= 1) return clearSelection(); const up = trail.slice(0, -1); select(active, [up.at(-1)!], up) }

const familyOf = () => {
  const { active, trail, layers } = get(), key = trail.at(-1)?.key
  if (!active || !key) return
  const all = flatten(layers[active] ?? []), me = all.find(l => l.level.key === key || l.twins.some(t => t.key === key)), parent = all.find(l => l.children.includes(me!))
  return { active, me, brothers: parent?.children ?? layers[active] ?? [] }
}
export const selectChild = () => { const f = familyOf(), inside = f?.me?.children, child = inside?.find(c => c.level.rect.y + c.level.rect.height > 0) ?? inside?.[0]; if (f && child) selectLayer(f.active, child.level.key) }
export const selectSibling = (by: 1 | -1) => { const f = familyOf(); if (!f?.me) return; const n = f.brothers.length, next = f.brothers[(f.brothers.indexOf(f.me) + by + n) % n]; if (next) selectLayer(f.active, next.level.key) }

// ─────────── Keeping up with the screen ───────────

export const moveRects = (board: string, nodes: LiveNode[]) => {
  const s = get(), by = new Map(nodes.map(n => [n.key, n])), move = (l: Level) => { const n = by.get(l.key); return n ? { ...l, rect: n.rect, radius: n.radius ?? 0, text: n.text ?? l.text, through: l.through && { ...l.through, ...(n.text !== undefined && { text: n.text }) } } : l }
  if (s.ghosts.some(g => g.board === board)) set({ ghosts: s.ghosts.map(g => (g.board === board ? { ...g, level: move(g.level) } : g)) })
  if (s.active === board) set({ selection: s.selection.map(move), trail: s.trail.map(move) })
}

export const refreshLayers = async (board: string) => {
  const root = await frames.get(board)?.tree()
  if (!root) return
  await setSoon(s => ({ layers: { ...s.layers, [board]: layersOf(root, screenOf(board)?.file) } }))
  if (get().active !== board || !get().selection.length) return
  const { selection } = get(), gone = await Promise.all(selection.map(l => isGone(board, l)))
  if (get().selection === selection && gone.includes(true)) set({ selection: selection.filter((_, i) => !gone[i]) })
  if (get().active === board) reselect(board)
}

/** After something was added or taken away, another element can have this one's number. Only the engine knows which is which. */
const isGone = async (board: string, { ref }: Level) => {
  const now = flatten(get().layers[board] ?? []).find(l => refKey(l.level.ref) === refKey(ref))
  if (!ref.hash || !now || now.level.ref.hash === ref.hash) return false
  return client.call("element.get", { ref }).then(() => false, e => (e as { code?: string }).code === "stale")
}

/** After the code changed: finds the same elements again, or the one an edit just made. False when that isn't on the screen yet. */
export const reselect = (board: string, want?: ElementRef) => {
  const s = get(), layers = s.layers[board] ?? [], all = flatten(layers).flatMap(l => [l.level, ...l.twins])
  const find = (l: Level) => all.find(x => x.key === l.key && refKey(x.ref) === refKey(l.ref)) ?? all.find(x => refKey(x.ref) === refKey(l.ref))
  // Until the screen has drawn the new code, the number of what was made is still something else's
  const next = want ? all.filter(x => refKey(x.ref) === refKey(want) && x.ref.hash === want.hash).slice(0, 1) : s.selection.map(find).filter(l => !!l)
  if (want && !next.length) return false
  set({ selection: next, trail: next.length ? pathTo(layers, next.at(-1)!.key) : [] })
  frames.get(board)?.track(next.map(l => toId(l.ref)))
  if (want) bringIntoView(board, next[0]!, EDGE)
  void refreshInfo()
  return true
}

const ARRIVES_WITHIN_MS = 5000
/** Selects what an edit just made as soon as its screen shows it, unless the person has moved on. */
export const selectNew = async (board: string, ref: ElementRef, made: number) => {
  for (const late = performance.now() + ARRIVES_WITHIN_MS; performance.now() < late && moves === made; await new Promise(r => setTimeout(r, 30))) if (reselect(board, ref)) return
}

const BACK_WITHIN_MS = 2000
/** Selects elements again once their screen shows them as they were, unless something else was selected meanwhile. */
export const selectAgain = async (board: string, refs: ElementRef[]) => {
  const { active, selection } = get(), same = (a: ElementRef, b: ElementRef) => refKey(a) === refKey(b) && a.hash === b.hash
  if (active !== board) return
  for (const late = performance.now() + BACK_WITHIN_MS; performance.now() < late; await new Promise(r => setTimeout(r, 60))) {
    const all = flatten(get().layers[board] ?? []).flatMap(l => [l.level, ...l.twins]), found = refs.flatMap(ref => all.find(l => same(l.ref, ref)) ?? [])
    if (get().active !== board || get().selection.some(l => !selection.some(s => s.key === l.key) && !found.some(f => f.key === l.key))) return
    if (found.length === refs.length) return select(board, found, found.length ? pathTo(get().layers[board] ?? [], found.at(-1)!.key) : [])
  }
}

/** Asks each screen to say when something on it that is outlined moves. */
const follow = () => {
  const { active, selection, ghosts } = get()
  for (const link of frames.all) link.track([...(link.id === active ? selection : []), ...ghosts.filter(g => g.board === link.id).map(g => g.level)].map(l => toId(l.ref)))
}

/** Lights up other places that are about to change too. */
export const setGhosts = (ghosts: { board: string; level: Level }[]) => { if (!ghosts.length && !get().ghosts.length) return; set({ ghosts }); follow() }

/** Every place on the canvas that shows any of these elements. */
export const placesOf = (refs: ElementRef[]) => {
  const wanted = new Set(refs.map(refKey))
  return Object.entries(get().layers).flatMap(([board, layers]) => flatten(layers).flatMap(l => [l.level, ...l.twins]).filter(l => wanted.has(idKey(refKey(l.ref)))).map(level => ({ board, level })))
}

/** Selects an element wherever it shows, on this screen if it can. Opens its file when no screen shows it now. */
export const goTo = (ref: ElementRef) => {
  const places = placesOf([ref]), at = places.find(p => p.board === get().active) ?? places[0]
  if (!at) return void client.call("element.open", { ref }).catch(report)
  const moved = at.board !== get().active
  selectLayer(at.board, at.level.key)
  if (moved) dispatchEvent(new CustomEvent("splay:show", { detail: at.board }))
}
