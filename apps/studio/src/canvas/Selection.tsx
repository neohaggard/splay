import { type CSSProperties } from "react"

import type { Rect } from "@splay/protocol"

import { flatten, type Level } from "../state/levels"
import { useStudio } from "../state/store"
import { sharedBy } from "../state/edit"
import { refKey } from "../lib/ids"
import { roleOf } from "../lib/styles"
import { Handles } from "./Handles"
import type { Layout } from "./layout"
import { useDrop } from "./reorder"
import { TypeHere } from "./TypeHere"

/** The part of an element that shows inside its screen; undefined when it is scrolled out of sight. */
const visible = (r: Rect, width: number, height: number): Rect | undefined => {
  const x = Math.max(0, r.x), y = Math.max(0, r.y), right = Math.min(width, r.x + r.width), bottom = Math.min(height, r.y + r.height)
  return right - x > 1 && bottom - y > 1 ? { x, y, width: right - x, height: bottom - y } : undefined
}

/** Everything drawn over the screens to say what is hovered, selected, or about to change with it. */
export function Selection({ layout }: { layout: Layout }) {
  const { active, selection, hover, ghosts, info, mode, editingText, boards, layers } = useStudio()
  const drop = useDrop()
  if (mode === "use") return null
  const place = (board: string, level: Level) => {
    const at = layout.places[board], b = boards.find(x => x.id === board), box = at && b && visible(level.rect, at.width, at.height)
    return box && { x: at.x + box.x, y: at.y + box.y, width: box.width, height: box.height }
  }
  const css = (r: Rect, level: Level): CSSProperties => ({ left: r.x, top: r.y, width: r.width, height: r.height, borderRadius: Math.min(level.radius, r.height / 2) })
  const one = selection.length === 1 ? selection[0] : undefined, onSelected = hover && selection.some(l => l.key === hover.level.key)

  return (
    <div className="pointer-events-none absolute top-0 left-0" aria-hidden={!editingText}>
      {ghosts.map((g, i) => { const r = place(g.board, g.level); return r && <div key={g.board + g.level.key} className="mark" data-kind="ghost" style={{ ...css(r, g.level), animationDelay: `${Math.min(i, 12) * 18}ms` }} /> })}
      {hover && !onSelected && !drop && (() => { const r = place(hover.board, hover.level); return r && <div className="mark" data-kind="hover" style={css(r, hover.level)} /> })()}

      {active && selection.map(level => {
        const r = place(active, level)
        if (!r) return null
        const layer = flatten(layers[active] ?? []).find(l => refKey(l.level.ref) === refKey(level.ref)), many = one ? Math.max(sharedBy(info, [])?.count ?? 1, layer?.times ?? 1, info && roleOf(info) === "closed" ? info.component?.uses ?? 1 : 1) : 1
        return (
          <div key={level.key} className="mark" data-kind="selected" style={css(r, level)}>
            {many > 1 && [1, 2].slice(0, many - 1).map(n => <div key={n} className="mark-sheet" style={{ borderRadius: "inherit", rotate: `calc(-1 * atan2(${n * 6} * var(--u), ${Math.max(r.height, r.width, 40)}px))` }} />)}
            {one && !drop && !editingText && info && refKey(info.ref) === refKey(level.ref) && (
              <>
                <div className="steady absolute left-0 top-full" style={{ transformOrigin: "0 0" }}>
                  <div className="readout mt-[9px]" style={{ marginLeft: -1 }}>{Math.round(level.rect.width)} × {Math.round(level.rect.height)}</div>
                </div>
                {roleOf(info) !== "closed" && <Handles board={active} level={level} info={info} rect={{ ...level.rect, width: r.width, height: r.height }} />}
              </>
            )}
            {one && editingText && info?.text && <TypeHere board={active} level={level} value={info.text.value} />}
          </div>
        )
      })}

      {drop && active && layout.places[active] && (
        <>
          <div className="mark opacity-60" style={{ left: layout.places[active].x + drop.box.x, top: layout.places[active].y + drop.box.y, width: drop.box.width, height: drop.box.height, borderRadius: 8, background: "color-mix(in oklch, var(--pick) 16%, transparent)" }} />
          {drop.line && <div className="absolute rounded-full bg-pick shadow-[0_0_0_calc(1.5*var(--u))_white]" style={{ left: layout.places[active].x + drop.line.x, top: layout.places[active].y + drop.line.y, width: drop.line.width || "calc(3 * var(--u))", height: drop.line.height || "calc(3 * var(--u))" }} />}
        </>
      )}
    </div>
  )
}
