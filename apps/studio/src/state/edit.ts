import type { Edit, ElementInfo, ElementRef, Origin, StyleEntry, StyleValue, Token } from "@splay/protocol"

import { client } from "../client"
import { toId } from "../lib/ids"
import type { Level } from "./levels"
import { roleOf, shortToken, valueOn } from "../lib/styles"
import { makeRoom } from "../lib/window"
import { drawnIn, forgetDrawn } from "./drawn"
import { frames } from "./frames"
import { awaitArrival, infoOf, movesMade, placesOf, selectAgain, selectNew, setGhosts } from "./selection"
import { get, report, saveNow, schemeOf, set, toast } from "./store"

export type NewValue = StyleValue | { token: string }
export type Changes = Record<string, NewValue>

// ─────────── Who else a change touches ───────────

export interface Shared { sheet: string; count: number }
/** The shared style a property is, or would be, written in. */
export const sharedBy = (info: ElementInfo | null, props: string[]): Shared | null => {
  if (!info) return null
  const own = info.styles.filter(s => props.includes(s.prop)), sheets = info.styles.filter(s => s.origin === "sheet")
  const at: StyleEntry | undefined = own.find(s => s.origin === "sheet" && s.sharedBy > 1) ?? (own.length ? undefined : sheets.at(-1))
  return at?.sheet && at.sharedBy > 1 ? { sheet: at.sheet, count: at.sharedBy } : null
}

const scopeKey = (info: ElementInfo, sheet: string) => `${info.ref.file}:${sheet}`
export const scopeOf = (info: ElementInfo | null, sheet?: string) => (info && sheet ? get().scopes[scopeKey(info, sheet)] : undefined)
export const setScope = (info: ElementInfo, sheet: string, scope: "one" | "shared") => set(s => ({ scopes: { ...s.scopes, [scopeKey(info, sheet)]: scope } }))

/** Where these values are passed in from, when that is one place for all of them. */
const passedFrom = (info: ElementInfo | null, props: string[]): Origin | undefined => info?.styles.find(s => props.includes(s.prop) && s.from)?.from
/** A plain constant has no single place to make an exception in. */
const onlyEverywhere = (from: Origin) => from.label.startsWith("In ")
const fromKey = (from: Origin) => `${from.file}:${from.label}`

const uses = new Map<string, Promise<ElementRef[]>>()
const usesOf = (info: ElementInfo, prop: string) => {
  const key = `${toId(info.ref)}:${prop}`
  let found = uses.get(key)
  if (!found) { found = client.call("usage.find", { ref: info.ref, prop }).then(r => r.uses.map(u => u.ref), () => [info.ref]); uses.set(key, found) }
  return found
}
const forgetUses = () => { uses.clear(); forgetDrawn() }
/** Lights up the other places a shared style appears. */
export const showPlaces = async (info: ElementInfo | null, prop?: string) => {
  if (!info || !prop) return setGhosts([])
  const refs = await usesOf(info, prop), chosen = new Set(get().selection.map(l => l.key))
  setGhosts(placesOf(refs).filter(p => !chosen.has(p.level.key)))
}

// ─────────── Trying a value ───────────

/** What a value comes to on one screen: a theme's name can mean something else in dark. */
const plain = (v: NewValue, board: string): StyleValue => { const t = v && typeof v === "object" && get().project?.tokens.find(x => x.name === v.token); return t ? valueOn(t, schemeOf(board)) : v && typeof v === "object" ? null : v }

/** What is being tried on screen: an element everywhere, or one copy of it on one screen. */
interface Tried { id: string; board?: string; key?: string }
let touched = new Map<string, Tried>()
const put = (t: Tried, changes: Changes) => { for (const link of frames.all) if (!t.board || link.id === t.board) link.preview(t.id, Object.fromEntries(Object.entries(changes).map(([k, v]) => [k, plain(v, link.id)])), t.key) }
const asTried = (all: Tried[]) => new Map(all.map(t => [`${t.id} ${t.board ?? ""} ${t.key ?? ""}`, t]))

const show = (all: Tried[], changes: Changes) => {
  const next = asTried(all)
  for (const [k, t] of touched) if (!next.has(k)) put(t, {})
  for (const t of next.values()) put(t, changes)
  touched = next
}
const everywhere = (refs: ElementRef[]): Tried[] => refs.map(ref => ({ id: toId(ref) }))

/** Puts a value on screen without writing it. Shared styles move everywhere at once, because that is what will happen. */
export const preview = (changes: Changes, only?: "one" | "shared") => {
  const { info, selection, active } = get(), refs = selection.map(l => l.ref), props = Object.keys(changes), shared = sharedBy(info, props), from = passedFrom(info, props)
  if (!info) return
  if (from && refs.length === 1) {
    const one = !from.shared || (only ?? get().scopes[fromKey(from)]) === "one"
    return show(one ? [{ id: toId(refs[0]!), board: active, key: selection[0]!.key }] : everywhere(refs), changes)
  }
  const scope = only ?? (shared ? scopeOf(info, shared.sheet) ?? "shared" : "one")
  if (!shared || scope === "one" || refs.length > 1) return show(everywhere(refs), changes)
  void usesOf(info, info.styles.find(s => s.sheet === shared.sheet)!.prop).then(all => show(everywhere(all), changes))
}
export const endPreview = () => { for (const t of touched.values()) put(t, {}); touched = new Map() }

/** Shows words before they're written. Words passed in from outside change in this one copy; the rest change wherever they're drawn. */
export const tryText = (level: Level, info: ElementInfo | null, value: string | null) => {
  const id = toId(level.ref), key = info?.text?.from && !value?.includes("{") ? level.key : undefined
  if (key) frames.get(get().active)?.send({ type: "previewText", id, value, key })
  else for (const link of frames.all) link.send({ type: "previewText", id, value })
}

// ─────────── Writing it ───────────

/** While one state is being edited, a value that belongs to it is written to it. The rest are the same in every state. */
const inState = (edit: Edit): Edit => {
  const { when, info } = get()
  return edit.type === "style" && when && Object.keys(edit.changes).every(p => info?.styles.some(s => s.prop === p && s.when === when)) ? { ...edit, when } : edit
}

/** A typed number that happens to be one of the theme's is better written by its name, so it follows the theme later. */
const offer = (edit: Extract<Edit, { type: "style" }>, { prop, token }: { prop: string; token: string }) => {
  toast(`That’s ${shortToken(token)} in your theme.`, { action: { label: `Use ${shortToken(token)}`, run: () => void apply({ ...edit, changes: { [prop]: { token } } }, false) } })
}

/** What was selected when something was added, moved or taken away, so taking that back also goes back there. */
const cameFrom = new Map<string, { board?: string; refs: ElementRef[] }>()
const selected = () => { const { active, selection } = get(); return { board: active, refs: selection.map(l => l.ref) } }

/** Edits that leave something else selected than before. */
const MAKES = new Set<Edit["type"]>(["duplicate", "insert", "wrap", "move"])

export const apply = (edit: Edit, follow = true) => { const done = write(edit, follow); if (follow && MAKES.has(edit.type)) awaitArrival(done); return done }

const write = async (edit: Edit, follow: boolean) => {
  const made = movesMade(), before = saveNow()
  if (before) await before
  try {
    const tried = touched
    touched = new Map()
    const prior = selected(), { change, ref, offers } = await client.call("edit.apply", { edit: inState(edit) })
    if (follow) cameFrom.set(change.id, prior)
    if (edit.type === "style" && offers?.[0]) offer(edit, offers[0])
    forgetUses()
    const { active } = get(), redrawn = nextRedraw()
    void redrawn.then(() => { for (const [k, t] of tried) if (!touched.has(k)) put(t, {}) })
    if (follow && ref && active) { await redrawn; await selectNew(active, ref, made) }
  } catch (e) { endPreview(); report(e) }
}

/** Several elements, one change: all of them are written or none, and one undo takes it back. */
const applyAll = async (edits: Edit[]) => {
  await saveNow()
  try {
    const tried = touched
    touched = new Map()
    const prior = selected(), { change } = await client.call("edit.apply", { edits: edits.map(inState) })
    if (edits[0]?.type !== "style") cameFrom.set(change.id, prior)
    forgetUses()
    void nextRedraw().then(() => { for (const [k, t] of tried) if (!touched.has(k)) put(t, {}) })
  } catch (e) { endPreview(); report(e) }
}

/** The frame says when it has redrawn; an edit that changes nothing visible never makes it, so don't wait long. */
const nextRedraw = () => new Promise<void>(done => {
  const { active, frames: before } = get(), version = active ? before[active]?.version : 0
  const stop = setInterval(() => { const now = get(); if (now.frames[active!]?.version !== version || performance.now() > late) { clearInterval(stop); setTimeout(done, 40) } }, 20), late = performance.now() + 900
})

/** Writes styles for the selection, asking first when a shared style is about to change for the first time. */
export const commit = async (changes: Changes) => {
  const { info, selection } = get()
  if (!info || !Object.keys(changes).length) return
  const props = Object.keys(changes), shared = sharedBy(info, props), from = passedFrom(info, props), through = selection[0]?.through
  if (from && selection.length === 1) {
    const scope = !from.shared ? "one" : onlyEverywhere(from) ? "shared" : get().scopes[fromKey(from)] ?? (await askFrom(from, changes))
    return scope ? apply({ type: "style", ref: info.ref, changes, scope, through }, false) : endPreview()
  }
  let scope: "one" | "shared" = "one"
  if (shared && selection.length === 1) {
    const known = scopeOf(info, shared.sheet) ?? (await askScope(info, shared, changes))
    if (!known) return endPreview()
    scope = known
  }
  if (selection.length > 1) return applyAll(await Promise.all(selection.map(async (l): Promise<Edit> => {
    const own = passedFrom(await infoOf(l.ref, l.through).catch(() => null), props)
    return { type: "style", ref: l.ref, changes, scope: own?.shared && onlyEverywhere(own) ? "shared" : "one", through: l.through }
  })))
  await apply({ type: "style", ref: info.ref, changes, scope: shared ? scope : "shared", through }, false)
}

type Scope = "one" | "shared"
const askWhich = (question: { title: string; count?: number }, changes: Changes, remember: (scope: Scope) => void) => new Promise<Scope | null>(resolve => {
  get().question?.answer(null)
  preview(changes, "shared")
  set({ ...makeRoom(), question: { ...question, hover: scope => preview(changes, scope), answer: scope => { if (scope) remember(scope); set({ question: null }); setGhosts([]); resolve(scope) } } })
})
const askScope = (info: ElementInfo, shared: Shared, changes: Changes) => {
  void showPlaces(info, info.styles.find(s => s.sheet === shared.sheet)?.prop)
  return askWhich({ title: `${shared.count} elements share “${shared.sheet.replace(/^styles\./, "")}”. Change which?`, count: shared.count }, changes, scope => setScope(info, shared.sheet, scope))
}
const askFrom = (from: Origin, changes: Changes) => askWhich({ title: `${from.label}${from.uses ? `, used in ${from.uses} places` : ""}. Change which?`, count: from.uses }, changes, scope => set(s => ({ scopes: { ...s.scopes, [fromKey(from)]: scope } })))

export const commitText = (value: string) => { const { info, selection } = get(); if (info?.text?.editable && value !== info.text.value) void apply({ type: "text", ref: info.ref, value, through: selection[0]?.through }, false) }
export const commitProp = (name: string, value: string | number | boolean | null) => { const { info } = get(); if (info) void apply({ type: "prop", ref: info.ref, name, value }, false) }

/** Tries a theme value wherever it is drawn now, and only on screens in the theme that is being changed. */
export const previewToken = async (token: Token, value: StyleValue, mode: "light" | "dark" = "light") => {
  const { places, unseen } = await drawnIn(token), follows = (board: string) => token.dark === undefined || schemeOf(board) === mode, tried = new Map<string, [Tried, Changes]>()
  const add = (t: Tried, prop: string) => { const k = `${t.id} ${t.board} ${t.key ?? ""}`; tried.set(k, [t, { ...tried.get(k)?.[1], [prop]: value }]) }
  for (const { board, level, props } of places) if (follows(board)) for (const p of props) add({ id: toId(level.ref), board, key: level.key }, p)
  for (const { ref, prop } of unseen) for (const link of frames.all) if (follows(link.id)) add({ id: toId(ref), board: link.id }, prop)
  touched = asTried([...tried.values()].map(([t]) => t))
  for (const [t, changes] of tried.values()) put(t, changes)
}
export const commitToken = (name: string, value: StyleValue, mode: "light" | "dark") => apply({ type: "token", name, value, mode }, false)

// ─────────── Structure ───────────

const each = (type: "duplicate" | "remove") => {
  const { info, selection } = get()
  if (selection.length > 1) void applyAll(selection.map(l => ({ type, ref: l.ref })))
  else if (info) void apply({ type, ref: info.ref })
}
export const duplicate = () => each("duplicate")
export const remove = () => each("remove")
export const wrap = (direction: "row" | "column") => { const { info } = get(); if (info) void apply({ type: "wrap", ref: info.ref, direction }) }
export const insert = async (what: "view" | "text" | "image" | "button") => {
  const { info } = get()
  if (!info) return toast("Select where it should go first.")
  if (roleOf(info) === "box") return apply({ type: "insert", parent: info.ref, at: info.children.length, what })
  if (!info.parent) return
  const parent = await client.call("element.get", { ref: info.parent }), at = parent.children.findIndex(c => c.index === info.ref.index)
  await apply({ type: "insert", parent: info.parent, at: at + 1, what })
}
export const move = async (ref: ElementRef, parent: ElementRef, at: number) => apply({ type: "move", ref, parent, at })

/** Settles what is still being made. When that has to be asked about first, taking it back is the whole of an undo. */
const settled = async () => { const saved = saveNow(), { question } = get(); question?.answer(null); await saved; return !question }
export const undo = async () => { if (!(await settled())) return; try { const { change } = await client.call("history.undo", {}), back = change && cameFrom.get(change.id); forgetUses(); if (change) toast(`Undone: ${change.summary}`); if (back?.board) void selectAgain(back.board, back.refs) } catch (e) { report(e) } }
export const redo = async () => { await saveNow(); try { const { change } = await client.call("history.redo", {}); forgetUses(); if (change) toast(`Redone: ${change.summary}`) } catch (e) { report(e) } }
export const revert = async (id: string) => { try { await client.call("history.revert", { id }); forgetUses() } catch (e) { report(e) } }
