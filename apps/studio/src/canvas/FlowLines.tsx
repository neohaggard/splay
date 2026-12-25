import type { CSSProperties } from "react"

import type { Rect, ScreenLink } from "@splay/protocol"

import { useStudio, type Board } from "../state/store"
import type { Layout } from "./layout"

interface FlowLinesProps { links: ScreenLink[]; boards: Board[]; layout: Layout; hueOf: (screen: string) => number; dealt: boolean }

/** The gap to the next screen, or to the next part. */
const NEAR = 240

interface Side { x: number; y: number; nx: number; ny: number }

/** Leaves and arrives square to whichever sides face each other, so a line never cuts across the two screens it joins. */
const route = (a: Rect, b: Rect) => {
  const right = b.x >= a.x + a.width, left = b.x + b.width <= a.x, below = b.y >= a.y + a.height
  const level = Math.abs(a.y - b.y) < 200, drop = 0.36
  let from: Side, to: Side
  if (level && right) { from = { x: a.x + a.width, y: a.y + a.height * drop, nx: 1, ny: 0 }; to = { x: b.x, y: b.y + b.height * drop, nx: -1, ny: 0 } }
  else if (level && left) { from = { x: a.x + a.width / 2, y: a.y + a.height, nx: 0, ny: 1 }; to = { x: b.x + b.width / 2, y: b.y + b.height, nx: 0, ny: 1 } }
  else if (below) { from = { x: a.x + a.width / 2, y: a.y + a.height, nx: 0, ny: 1 }; to = { x: b.x + b.width / 2, y: b.y - 64, nx: 0, ny: -1 } }
  else { from = { x: a.x + a.width / 2, y: a.y - 64, nx: 0, ny: -1 }; to = { x: b.x + b.width / 2, y: b.y + b.height, nx: 0, ny: 1 } }
  const reach = Math.min(260, Math.max(40, Math.hypot(to.x - from.x, to.y - from.y) * 0.42))
  const c1 = { x: from.x + from.nx * reach, y: from.y + from.ny * reach }, c2 = { x: to.x + to.nx * reach, y: to.y + to.ny * reach }
  return { c1, c2, d: `M${from.x} ${from.y}C${c1.x} ${c1.y} ${c2.x} ${c2.y} ${to.x} ${to.y}`, to, from }
}

const crosses = ({ from, c1, c2, to }: ReturnType<typeof route>, others: Rect[]) => Array.from({ length: 18 }, (_, i) => (i + 1) / 19).some(t => {
  const k = 1 - t, at = (axis: "x" | "y") => k ** 3 * from[axis] + 3 * k * k * t * c1[axis] + 3 * k * t * t * c2[axis] + t ** 3 * to[axis], x = at("x"), y = at("y")
  return others.some(r => x > r.x && x < r.x + r.width && y > r.y && y < r.y + r.height)
})

/** Which screen opens which, in the colour of where you'd land. Quiet until one of the two screens is in play. */
export function FlowLines({ links, boards, layout, hueOf, dealt }: FlowLinesProps) {
  const active = useStudio(s => s.boards.find(b => b.id === s.active)?.screen), over = useStudio(s => s.boards.find(b => b.id === s.hover?.board)?.screen)
  if (!dealt) return null
  const focus = active ?? over
  return (
    <svg className="pointer-events-none absolute top-0 left-0 overflow-visible" width="1" height="1" aria-hidden>
      {links.map((link, i) => {
        const a = boards.find(b => b.screen === link.from && !b.extra), b = boards.find(x => x.screen === link.to && !x.extra), from = a && layout.places[a.id], to = b && layout.places[b.id]
        if (!from || !to) return null
        const line = route(from, to), focused = !!focus && (link.from === focus || link.to === focus), others = Object.entries(layout.places).filter(([id]) => id !== a.id && id !== b.id).map(([, r]) => r)
        // At rest, only steps to a neighbour. Longer ones would run through labels, so they wait until you ask about a screen.
        if (!focused && !(Math.abs(from.y - to.y) < 1 && to.x > from.x && to.x - from.x - from.width < NEAR && !crosses(line, others))) return null
        const hue = `var(--fan-${hueOf(link.to)})`, near = !focus || link.from === focus || link.to === focus
        return (
          <g key={`${link.from}>${link.to}`} opacity={near ? 1 : 0.28} style={{ transition: "opacity 180ms" }}>
            <path d={line.d} pathLength={1} className="flow" data-draw stroke={hue} style={{ "--draw-delay": `${360 + i * 45}ms` } as CSSProperties} />
            <g className="flow-ends" style={{ "--draw-delay": `${900 + i * 45}ms` } as CSSProperties}>
            <circle cx={line.from.x} cy={line.from.y} style={{ r: "calc(3.5px / var(--z))" } as CSSProperties} fill={hue} />
            <Arrow side={line.to} fill={hue} />
            </g>
          </g>
        )
      })}
    </svg>
  )
}

function Arrow({ side, fill }: { side: Side; fill: string }) {
  const angle = (Math.atan2(-side.ny, -side.nx) * 180) / Math.PI
  return <path d="M0 0L-9 -5.5V5.5Z" fill={fill} style={{ transform: `translate(${side.x}px, ${side.y}px) rotate(${angle}deg) scale(calc(1 / var(--z)))` }} />
}
