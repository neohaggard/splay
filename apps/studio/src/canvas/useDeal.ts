import { useEffect, useMemo, useRef, useState } from "react"

import type { Rect } from "@splay/protocol"

import { HELD } from "../lib/covers"
import { set, useStudio, type Board, type FrameState } from "../state/store"
import { camera } from "./camera"
import { CARD_WIDTH, heldAngle, PIVOT, takeHand } from "./hand"
import type { Layout } from "./layout"
import type { HandPose } from "./ScreenCard"

const SHEET_WIDTH = 224
const HOLD_MS = 480
/** The pages start once the sheets have landed, so the deal has the machine to itself. */
const LOAD_AFTER_MS = 1250
/** Up to this many run at once without trouble; the bridge measured it. */
const TOGETHER = 40, AT_ONCE = 3
const TURN_MS = 70, PATIENCE_MS = 1200

/** How far the hand has opened: it spreads as the app really builds, so the wait shows progress rather than a spinner. */
const useSpread = () => {
  const boot = useStudio(s => s.boot)
  if (!boot || boot.stage === "reading") return 26
  if (boot.stage === "failed") return 9
  if (boot.stage === "starting") return 34
  return boot.stage === "ready" ? 78 : 38 + 40 * (boot.progress ?? 0.2)
}

/** Holds the screens as a hand of sheets until the app is built, then deals them out to their places. */
export const useDeal = (boards: Board[], layout: Layout, order: (b: Board) => number) => {
  const ready = useStudio(s => s.boot?.stage === "ready" && !!s.boot.previewUrl), dealt = useStudio(s => s.dealt), spread = useSpread()
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!ready || dealt) return
    const deal = setTimeout(() => set({ dealt: true }), HOLD_MS)
    return () => clearTimeout(deal)
  }, [ready, dealt])
  useEffect(() => {
    if (!dealt) return setLoading(false)
    const go = setTimeout(() => setLoading(true), LOAD_AFTER_MS)
    return () => clearTimeout(go)
  }, [dealt])

  // The start page's hand, for the first moment, then its place in the middle of the canvas.
  const [from, setFrom] = useState(takeHand)
  useEffect(() => { if (from) requestAnimationFrame(() => requestAnimationFrame(() => setFrom(null))) }, [from])

  const poses = useMemo(() => {
    if (dealt) return {}
    const b = camera.box, view = camera.fitView(layout.bounds, 40), n = boards.length, world = (x: number, y: number) => ({ x: (x - view.x) / view.z, y: (y - view.y) / view.z })
    return Object.fromEntries(boards.map(board => {
      const r = layout.places[board.id]!, i = order(board), width = from ? CARD_WIDTH : SHEET_WIDTH, tall = (width * r.height) / r.width
      const pivot = from ? world(from.x - b.left, from.y - b.top) : world(b.width / 2, b.height * 0.44 + tall * (PIVOT - 0.5)), behind = HELD.findIndex(id => id === board.screen)
      const angle = from ? heldAngle(behind < 0 ? HELD.length - 1 : behind, HELD.length) : n > 1 ? (0.5 - i / (n - 1)) * spread : 0
      const pose: HandPose = { x: pivot.x - (r.x + r.width / 2), y: pivot.y - (r.y + r.height * PIVOT), angle, scale: width / (r.width * view.z) }
      return [board.id, pose]
    }))
  }, [dealt, boards, layout, spread, order, from])

  return { poses, dealt, loading }
}

/** The way you'd read the canvas: along each row, from the top. */
const reading = (boards: Board[], layout: Layout) => boards.filter(b => layout.places[b.id]).sort((a, b) => { const p = layout.places[a.id]!, q = layout.places[b.id]!; return p.y - q.y || p.x - q.x })
const settled = (f?: FrameState) => f?.status === "ready" || f?.status === "error"

/** Which screens run. Together is quickest, because they share one bundle; past the most that's comfortable, a few at a time as they come into view. */
export const useLive = (boards: Board[], layout: Layout, may: boolean) => {
  const frames = useStudio(s => s.frames), [live, setLive] = useState<ReadonlySet<string>>(new Set())
  useEffect(() => {
    if (!may) return setLive(old => (old.size ? new Set() : old))
    const pick = () => setLive(old => {
      const known = new Set([...old].filter(id => boards.some(b => b.id === id))), left = reading(boards, layout).filter(b => !known.has(b.id)), busy = [...known].filter(id => !settled(frames[id])).length
      const next = known.size < TOGETHER ? left.slice(0, TOGETHER - known.size) : left.filter(b => inView(layout.places[b.id]!)).slice(0, Math.max(0, AT_ONCE - busy))
      return !next.length && known.size === old.size ? old : new Set([...known, ...next.map(b => b.id)])
    })
    pick()
    return camera.subscribe(pick)
  }, [may, boards, layout, frames])
  return live
}
const inView = (r: Rect) => { const { view, box } = camera, x = view.x + r.x * view.z, y = view.y + r.y * view.z; return x < box.width && y < box.height && x + r.width * view.z > 0 && y + r.height * view.z > 0 }

/** Turns screens over in reading order, though they finish in any. One slow screen holds the rest up only briefly. */
export const useReveal = (boards: Board[], layout: Layout, live: ReadonlySet<string>) => {
  const frames = useStudio(s => s.frames), [shown, setShown] = useState<ReadonlyMap<string, number>>(new Map()), [late, setLate] = useState<ReadonlySet<string>>(new Set()), waiting = useRef({ id: "", since: 0 })
  useEffect(() => {
    if (!live.size) { setShown(old => (old.size ? new Map() : old)); setLate(old => (old.size ? new Set() : old)); return }
    const left = reading(boards, layout).filter(b => live.has(b.id) && !shown.has(b.id)), held = left.find(b => !settled(frames[b.id]) && !late.has(b.id)), now = (held ? left.slice(0, left.indexOf(held)) : left).filter(b => settled(frames[b.id]))
    if (now.length) setShown(old => new Map([...old, ...now.map((b, i) => [b.id, i * TURN_MS] as const)]))
    if (!held || !left.some(b => settled(frames[b.id]) && !now.includes(b))) { waiting.current.id = ""; return }
    if (waiting.current.id !== held.id) waiting.current = { id: held.id, since: performance.now() }
    const giveUp = setTimeout(() => setLate(old => new Set([...old, held.id])), Math.max(0, PATIENCE_MS - (performance.now() - waiting.current.since)))
    return () => clearTimeout(giveUp)
  }, [boards, layout, live, frames, shown, late])
  return shown
}
