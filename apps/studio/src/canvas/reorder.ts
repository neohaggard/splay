import { useSyncExternalStore } from "react"

import type { Rect } from "@splay/protocol"

import { refKey } from "../lib/ids"
import { entry } from "../lib/styles"
import { move } from "../state/edit"
import { flatten, type Level } from "../state/levels"
import { infoOf } from "../state/selection"
import { get, toast } from "../state/store"

export interface Drop { box: Rect; line?: Rect; at: number }

let drop: Drop | null = null
const listeners = new Set<() => void>()
const put = (d: Drop | null) => { drop = d; listeners.forEach(fn => fn()) }
export const useDrop = () => useSyncExternalStore(fn => { listeners.add(fn); return () => { listeners.delete(fn) } }, () => drop)

/** Drags the selected element among its neighbours. Rows drawn from data can't be reordered here, and it says so. */
export const beginReorder = async (board: string, level: Level) => {
  const all = flatten(get().layers[board] ?? []), me = all.find(l => l.level.key === level.key || l.twins.some(t => t.key === level.key)), parent = all.find(l => me && l.children.includes(me)), info = get().info
  if (!me || !parent || !info?.parent) return null
  if (info.repeated) { toast("These rows come from a list in your data, so their order isn't set here."); return null }
  const parentInfo = await infoOf(info.parent).catch(() => null)
  if (!parentInfo || refKey(parentInfo.ref) !== refKey(parent.level.ref)) return null
  const row = entry(parentInfo, "flexDirection")?.value === "row", brothers = parent.children.filter(c => c !== me), box = level.rect

  return {
    move(dx: number, dy: number) {
      const at = { ...box, x: box.x + dx, y: box.y + dy }, middle = row ? at.x + at.width / 2 : at.y + at.height / 2
      const last = (b: typeof me) => (b.twins.at(-1) ?? b.level).rect, start = (b: typeof me) => b.level.rect
      const n = brothers.filter(b => (row ? (start(b).x + last(b).x + last(b).width) / 2 : (start(b).y + last(b).y + last(b).height) / 2) < middle).length
      const before = brothers[n - 1], after = brothers[n], p = parent.level.rect
      const edge = before && after ? (row ? (last(before).x + last(before).width + start(after).x) / 2 : (last(before).y + last(before).height + start(after).y) / 2) : before ? (row ? last(before).x + last(before).width + 6 : last(before).y + last(before).height + 6) : after ? (row ? start(after).x - 6 : start(after).y - 6) : 0
      const left = Math.min(...brothers.map(b => start(b).x), box.x), wide = Math.max(...brothers.map(b => start(b).width), box.width), top = Math.min(...brothers.map(b => start(b).y), box.y), tall = Math.max(...brothers.map(b => start(b).height), box.height)
      put({ box: at, at: n, line: brothers.length ? (row ? { x: edge, y: Math.max(p.y, top), width: 0, height: tall } : { x: Math.max(p.x, left), y: edge, width: wide, height: 0 }) : undefined })
    },
    end(keep: boolean) {
      const to = drop?.at
      put(null)
      if (!keep || to === undefined || to === parent.children.indexOf(me)) return
      const after = brothers[to], index = after ? parentInfo.children.filter(c => c.index !== info.ref.index).findIndex(c => refKey(c) === refKey(after.level.ref)) : parentInfo.children.length - 1
      void move(info.ref, parentInfo.ref, index)
    },
  }
}
