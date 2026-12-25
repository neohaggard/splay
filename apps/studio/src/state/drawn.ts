import type { ComputedStyle, ElementRef, LiveTree, Rect, Token } from "@splay/protocol"

import { client } from "../client"
import { sameColour } from "../lib/colour"
import { refKey } from "../lib/ids"
import { valueOn } from "../lib/styles"
import { deviceOf } from "./devices"
import { frames } from "./frames"
import type { Level } from "./levels"
import { placesOf, setGhosts } from "./selection"
import { boardOf, schemeOf } from "./store"

/** One copy of an element that shows a theme value now, and the properties it shows it in. */
export interface Drawn { board: string; level: Level; props: string[]; /** Not scrolled away, and not under a sheet. */ inSight: boolean }
/** `unseen` is what the code uses the value for that no screen has as an element of its own, so it can't be looked at. */
export interface DrawnToken { places: Drawn[]; unseen: { ref: ElementRef; prop: string }[] }

const SIDES = ["Top", "Right", "Bottom", "Left"]
/** Where a browser keeps what React Native calls something else. */
const measured = (prop: string): string[] => {
  const [, kind, axis] = prop.match(/^(padding|margin)(Horizontal|Vertical)?$/) ?? []
  if (kind) return (axis === "Horizontal" ? ["Left", "Right"] : axis === "Vertical" ? ["Top", "Bottom"] : SIDES).map(s => kind + s)
  if (prop === "gap") return ["rowGap", "columnGap"]
  if (prop === "borderRadius") return ["borderTopLeftRadius", "borderBottomRightRadius"]
  return [prop]
}
const SIZES = ["fontSize", "lineHeight", "width", "height", "rowGap", "columnGap", "borderTopLeftRadius", ...SIDES.flatMap(s => [`padding${s}`, `margin${s}`])]
const PAINTED = ["backgroundColor", "color", "borderColor", "borderTopColor"]

/**
 * Whether this copy is really drawn with the value. A style like `quiet ? ink : accent` uses `accent` in the code whichever
 * way it goes, and only some of its copies are that colour.
 */
const shows = (token: Token, value: string | number, prop: string, computed: ComputedStyle): boolean => {
  if (token.group === "color") return typeof computed.paints === "string" ? computed.paints.split(" ").some(c => sameColour(c, String(value))) : (prop in computed ? [prop] : PAINTED).some(p => computed[p] !== undefined && sameColour(String(computed[p]), String(value)))
  if (token.group === "shadow") return !!computed.boxShadow && computed.boxShadow !== "none"
  if (typeof value === "number") { const at = measured(prop); return (at.some(p => p in computed) ? at : SIZES).some(p => Math.abs(parseFloat(String(computed[p])) - value) < 0.6) }
  return prop in computed ? String(computed[prop]).toLowerCase().includes(value.toLowerCase()) : Object.keys(computed).length > 0
}

/** A few points, because the middle of a card can have something of its own lying on it. */
const isInSight = async (board: string, { key, rect }: Level) => {
  const { width, height } = deviceOf(boardOf(board)?.device ?? "iphone"), x = Math.max(0, rect.x), y = Math.max(0, rect.y), w = Math.min(width, rect.x + rect.width) - x, h = Math.min(height, rect.y + rect.height) - y
  if (w <= 1 || h <= 1) return false
  const hits = await Promise.all([[0.5, 0.5], [0.15, 0.2], [0.85, 0.8]].map(([a, b]) => frames.get(board)?.hitTest(x + w * a!, y + h * b!) ?? []))
  return hits.some(stack => stack.some(n => n.key === key))
}

/** Where everything is at this moment. What was read when a screen loaded can be from before its sheet had slid in. */
const rectsNow = async (boards: string[]) => {
  const rects = new Map<string, Rect>(), read = (board: string, t: LiveTree) => { rects.set(`${board} ${t.node.key}`, t.node.rect); t.children.forEach(c => read(board, c)) }
  await Promise.all(boards.map(async b => { const root = await frames.get(b)?.tree(); if (root) read(b, root) }))
  return rects
}

const known = new Map<string, Promise<DrawnToken>>()
/** The screens have redrawn, or are about to. */
export const forgetDrawn = () => known.clear()

/** Every place a theme value is on screen. Remembered until the screens change, because trying another value on them would hide the answer. */
export const drawnIn = (token: Token): Promise<DrawnToken> => {
  const key = `${token.name} ${token.value} ${token.dark}`
  let found = known.get(key)
  if (!found) { found = look(token).catch(() => ({ places: [], unseen: [] })); known.set(key, found) }
  return found
}

const look = async (token: Token): Promise<DrawnToken> => {
  const { uses } = await client.call("usage.find", { token: token.name }), props = new Map<string, string[]>()
  for (const u of uses) props.set(refKey(u.ref), [...(props.get(refKey(u.ref)) ?? []), u.prop])
  const all = placesOf(uses.map(u => u.ref)), seen = new Set(all.map(p => refKey(p.level.ref))), now = await rectsNow([...new Set(all.map(p => p.board))])
  const places = await Promise.all(all.map(async ({ board, level: { rect, ...rest } }) => {
    const level: Level = { ...rest, rect: now.get(`${board} ${rest.key}`) ?? rect }
    const value = valueOn(token, schemeOf(board)), computed = await frames.get(board)?.inspect(level.key) ?? {}, own = value === null ? [] : [...new Set(props.get(refKey(level.ref)))].filter(p => shows(token, value as string | number, p, computed))
    return { board, level, props: own, inSight: own.length > 0 && (await isInSight(board, level)) }
  }))
  return { places: places.filter(p => p.props.length), unseen: uses.filter(u => !seen.has(refKey(u.ref))) }
}

let turn = 0
/** Lights up what is drawn with a theme value, or puts the light out. */
export const lightUp = async (token: Token | null) => {
  const mine = ++turn
  if (!token) return setGhosts([])
  const { places } = await drawnIn(token)
  if (mine === turn) setGhosts(places.filter(p => p.inSight))
}
