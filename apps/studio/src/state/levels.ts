import type { ElementRef, LiveNode, LiveTree, Rect, Through } from "@splay/protocol"

import { parseId, refKey } from "../lib/ids"

/** Something you can select: a View, some words, or a component where it is used. */
export interface Level { key: string; ref: ElementRef; name: string; rect: Rect; radius: number; text?: string; /** Which copy this is, so a value passed in from outside can be followed to where it is written. */ through?: Through }

export interface Layer { level: Level; children: Layer[]; /** How many times this one line of code is drawn here. */ times: number; twins: Level[] }

const HOSTS = /^(View|Text|ScrollView|Image|Pressable|TextInput|FlatList|SectionList|SafeAreaView|KeyboardAvoidingView|Link|Switch|Modal|Touchable\w+)$|\./
/** Something the app's author made, as opposed to a building block of React Native. */
export const isComponent = (name: string) => !HOSTS.test(name)

/** Something deep inside a row belongs to that row, so each node takes the place in a list from whatever holds it. */
const inRows = (stack: LiveNode[]): LiveNode[] => { let item: number | undefined; return stack.map(n => { item = n.item ?? item; return item === n.item ? n : { ...n, item } }) }

const throughOf = (n: LiveNode, text = n.text): Through => ({ owners: n.owners.map(({ id, item }) => ({ id, ...(item !== undefined && { item }) })), ...(n.item !== undefined && { item: n.item }), ...(text !== undefined && { text }) })
const toLevel = (n: LiveNode): Level => ({ key: n.key, ref: parseId(n.id), name: n.name, rect: n.rect, radius: n.radius ?? 0, text: n.text, through: throughOf(n) })
const sameBox = (a: Rect, b: Rect) => Math.abs(a.x - b.x) < 0.6 && Math.abs(a.y - b.y) < 0.6 && Math.abs(a.width - b.width) < 0.6 && Math.abs(a.height - b.height) < 0.6

/**
 * Layout files wrap every screen in the same navigators and providers. They'd bury the screen under things nobody is
 * looking for, so the ones that fill it are left out, and so is everything above them.
 */
const isPlumbing = (n: LiveNode, screen: Rect) => /(^|\/)_layout(\.\w+)?\.[jt]sx?#/.test(n.id) && n.rect.width >= screen.width * 0.97 && n.rect.height >= screen.height * 0.8

/**
 * A card drawn as `Card → Link → Pressable` is one box to look at, and clicking through three identical outlines feels
 * broken. We keep where it is used and what its own file draws, which is where its style lives; for words, only the
 * place they're written.
 */
const visible = (chain: LiveNode[]): Level[] => {
  const words = chain.findLast(n => n.text !== undefined)?.text, files = [...new Set(chain.map(n => parseId(n.id).file))].slice(0, words === undefined ? 2 : 1)
  const kept = chain.filter(n => files.includes(parseId(n.id).file)).map(toLevel)
  if (words !== undefined) { const last = kept.at(-1)!; last.text = words; last.through = { ...last.through!, text: words } }
  return kept
}

/** Outermost first: every level under a point. */
export const levelsOf = (stack: LiveNode[]): Level[] => {
  if (!stack.length) return []
  const inside = inRows(stack).slice(stack.findLastIndex(n => isPlumbing(n, stack[0]!.rect)) + 1).filter(n => n.id), chains: LiveNode[][] = []
  for (const n of inside) { const chain = chains.at(-1); if (chain && sameBox(chain[0]!.rect, n.rect)) chain.push(n); else chains.push([n]) }
  return chains.flatMap(visible)
}

/** `file` is the screen's own: a sheet is drawn over another screen, whose layers belong to that one. */
export const layersOf = (root: LiveTree | null, file?: string): Layer[] => {
  if (!root) return []
  const screen = root.node.rect, tops = unwrap(root, screen), own = tops.filter(t => t.node.id && parseId(t.node.id).file === file)
  const fills = (t: LiveTree) => t.node.rect.width >= screen.width * 0.97 && t.node.rect.height >= screen.height * 0.8
  return group((own.length ? tops.filter(t => own.includes(t) || !fills(t)) : tops).flatMap(t => build(t)))
}

const unwrap = (t: LiveTree, screen: Rect): LiveTree[] => {
  const holds = (x: LiveTree): boolean => isPlumbing(x.node, screen) || x.children.some(holds)
  return holds(t) ? t.children.flatMap(c => unwrap(c, screen)) : [t]
}

const build = (from: LiveTree, item?: number): Layer[] => {
  const t = withItem(from, item)
  if (!t.node.id) return t.children.flatMap(c => build(c, t.node.item))
  const chain = [t]
  for (let next = t; next.children.length === 1 && next.children[0]!.node.id && sameBox(next.children[0]!.node.rect, t.node.rect);) chain.push((next = withItem(next.children[0]!, next.node.item)))
  const inside = group(chain.at(-1)!.children.flatMap(c => build(c, chain.at(-1)!.node.item)))
  return visible(chain.map(c => c.node)).reduceRight<Layer[]>((children, level) => [{ level, children, times: 1, twins: [] }], inside)
}

const withItem = (t: LiveTree, item?: number): LiveTree => (t.node.item !== undefined || item === undefined ? t : { ...t, node: { ...t.node, item } })

/** Rows drawn from one line of code become one row, because editing any of them edits them all. */
const group = (layers: Layer[]): Layer[] => {
  const out: Layer[] = []
  for (const l of layers) {
    const last = out.at(-1)
    if (last && refKey(last.level.ref) === refKey(l.level.ref)) { last.times++; last.twins.push(l.level) } else out.push(l)
  }
  return out
}

export const flatten = (layers: Layer[]): Layer[] => layers.flatMap(l => [l, ...flatten(l.children)])

/** The way down to a level, outermost first. */
export const pathTo = (layers: Layer[], key: string): Level[] => {
  for (const l of layers) {
    const here = l.level.key === key ? l.level : l.twins.find(t => t.key === key)
    if (here) return [here]
    const below = pathTo(l.children, key)
    if (below.length) return [l.level, ...below]
  }
  return []
}

const covers = (l: Level, width: number, height: number) => l.rect.width >= width * 0.97 && l.rect.height >= height * 0.5

/** What one click picks: the outermost thing that isn't just the screen itself, or a neighbour of what is already selected. */
export const pick = (levels: Level[], screen: { width: number; height: number }, current: Level[] = []): Level | undefined => {
  let common = -1
  while (common + 1 < levels.length && common + 1 < current.length && levels[common + 1]!.key === current[common + 1]!.key) common++
  if (current.length && common === current.length - 1 && !covers(levels[common]!, screen.width, screen.height)) return levels[common]
  const atSameDepth = common >= 0 && common === current.length - 2 ? levels[common + 1] : undefined
  if (atSameDepth && !covers(atSameDepth, screen.width, screen.height)) return atSameDepth
  return levels.find(l => !covers(l, screen.width, screen.height)) ?? levels.at(-1)
}
