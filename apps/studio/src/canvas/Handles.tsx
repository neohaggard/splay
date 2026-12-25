import { useState, useSyncExternalStore, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react"

import type { ElementInfo, Rect } from "@splay/protocol"

import { entry, nearest, num, roleOf, shortToken, sideEntry, SIDES, sidesOf, stops, type Side } from "../lib/styles"
import { commit, preview, type Changes, type NewValue } from "../state/edit"
import { flatten, type Level } from "../state/levels"
import { useStudio } from "../state/store"
import { camera } from "./camera"

interface HandlesProps { board: string; level: Level; info: ElementInfo; rect: Rect }
interface Grip { prop: string; start: number; group: "space" | "radius" | "size"; label: string; min?: number; /** Turns a movement on screen into a change of value. */ toward: (dx: number, dy: number) => number; also?: (value: NewValue) => Changes }

const SNAP_PX = 1.6
/** Half the corner handle, with a little air. */
const KNOB_PX = 6
const u = (n: number) => `calc(${n} * var(--u))`

/** Spacing, size and corners, changed where you see them. Dragging clicks onto the theme's own steps; hold ⌘ to move freely. */
export function Handles({ board, level, info, rect }: HandlesProps) {
  const tokens = useStudio(s => s.project?.tokens ?? []), layers = useStudio(s => s.layers[board] ?? [])
  const [drag, setDrag] = useState<{ prop: string; value: number; token?: string; label: string } | null>(null)

  const grab = (grip: Grip) => (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0) return
    e.stopPropagation()
    const el = e.currentTarget, x = e.clientX, y = e.clientY, steps = grip.group === "size" ? [] : stops(tokens, grip.group)
    let next: Changes | null = null
    el.setPointerCapture(e.pointerId)
    setDrag({ prop: grip.prop, value: grip.start, label: grip.label })
    const onMove = (m: PointerEvent) => {
      const z = camera.view.z, raw = Math.max(grip.min ?? 0, Math.round(grip.start + grip.toward((m.clientX - x) / z, (m.clientY - y) / z))), hit = m.metaKey || m.ctrlKey ? undefined : nearest(steps, raw, SNAP_PX)
      const value: NewValue = hit ? { token: hit.name } : raw
      next = { [grip.prop]: value, ...grip.also?.(value) }
      setDrag({ prop: grip.prop, value: hit ? Number(hit.value) : raw, token: hit?.name, label: grip.label })
      preview(next)
    }
    const onUp = () => {
      el.removeEventListener("pointermove", onMove)
      setDrag(null)
      if (next) void commit(next)
    }
    el.addEventListener("pointermove", onMove)
    el.addEventListener("lostpointercapture", onUp, { once: true })
  }

  const open = (prop: string) => entry(info, prop)?.editable !== false
  const me = flatten(layers).find(l => l.level.key === level.key || l.twins.some(t => t.key === level.key)), kids = me && me.level.key === level.key ? me.children.flatMap(c => [c.level, ...c.twins]).map(l => l.rect) : []
  const row = entry(info, "flexDirection")?.value === "row", gap = entry(info, "gap")
  const pad = Object.fromEntries(SIDES.map(s => [s, num(sideEntry(info, "padding", s))])) as Record<Side, number>
  const radius = level.radius, showRadius = rect.width * camera.view.z > 44 && rect.height * camera.view.z > 30 && open("borderRadius") && roleOf(info) !== "text"

  // Inside the corner, unless something is drawn there already: then just outside it, so it never lies on the words
  const inside = `max(${Math.min(radius, rect.width / 2, rect.height / 2)}px, ${u(12)})`, z = useSyncExternalStore(camera.subscribe, () => Math.round(camera.view.z * 20) / 20) || 0.05
  const spot = Math.max(Math.min(radius, rect.width / 2, rect.height / 2), 12 / z), near = spot + KNOB_PX / z, from = spot - KNOB_PX / z, leaves = flatten(me?.children ?? []).filter(l => !l.children.length).flatMap(l => [l.level, ...l.twins])
  const own = [me?.level, ...(me?.twins ?? [])].find(l => l?.key === level.key)?.rect ?? level.rect
  const covers = leaves.some(l => { const x = l.rect.x - own.x, y = l.rect.y - own.y; return x < near && x + l.rect.width > from && y < near && y + l.rect.height > from })

  return (
    <>
      {roleOf(info) === "box" && SIDES.map(side => {
        const declared = sideEntry(info, "padding", side), prop = declared?.prop ?? `padding${side}`, size = pad[side], tall = side === "Top" || side === "Bottom"
        if (declared && !declared.editable) return null
        const box: CSSProperties = tall ? { left: 0, right: 0, height: `max(${size}px, ${u(6)})`, [side.toLowerCase()]: 0 } : { top: pad.Top, bottom: pad.Bottom, width: `max(${size}px, ${u(6)})`, [side.toLowerCase()]: 0 }
        const on = drag && sidesOf("padding", drag.prop).includes(side)
        return (
          <div key={side} className="band pointer-events-auto" data-x={tall ? undefined : ""} data-on={on ? "" : undefined} data-handle={`padding-${side.toLowerCase()}`} style={box}
            onPointerDown={e => grab({ prop: e.altKey ? `padding${side}` : prop, start: size, group: "space", label: "Padding", toward: (dx, dy) => ({ Top: dy, Bottom: -dy, Left: dx, Right: -dx })[side] })(e)} />
        )
      })}

      {gap?.editable && kids.slice(0, -1).map((a, i) => {
        const b = kids[i + 1]!, from = row ? a.x + a.width : a.y + a.height, size = (row ? b.x : b.y) - from
        if (size < 1) return null
        const box: CSSProperties = row ? { left: from - rect.x, width: size, top: pad.Top, bottom: pad.Bottom } : { top: from - rect.y, height: size, left: pad.Left, right: pad.Right }
        return <div key={i} className="band pointer-events-auto" data-x={row ? "" : undefined} data-on={drag?.prop === "gap" ? "" : undefined} data-handle="gap" style={box} onPointerDown={grab({ prop: "gap", start: num(gap), group: "space", label: "Gap", toward: (dx, dy) => (row ? dx : dy) })} />
      })}

      {roleOf(info) !== "text" && open("width") && <Knob at={{ left: "100%", top: "50%" }} cursor="ew-resize" name="width" tall onPointerDown={grab({ prop: "width", start: Math.round(rect.width), group: "size", label: "Width", min: 4, toward: dx => dx })} />}
      {roleOf(info) !== "text" && open("height") && <Knob at={{ left: "50%", top: "100%" }} cursor="ns-resize" name="height" wide onPointerDown={grab({ prop: "height", start: Math.round(rect.height), group: "size", label: "Height", min: 4, toward: (_, dy) => dy })} />}
      {showRadius && <Knob at={covers ? { left: u(-6), top: u(-6) } : { left: inside, top: inside }} cursor="nwse-resize" name="radius" round onPointerDown={grab({ prop: "borderRadius", start: Math.min(radius, Math.round(rect.height / 2)), group: "radius", label: "Corners", toward: (dx, dy) => (dx + dy) / 2 })} />}

      {drag && (
        <div className="steady absolute left-1/2 top-0" style={{ transformOrigin: "0 0" }}>
          <div className="readout -translate-x-1/2 -translate-y-[calc(100%+8px)]">{drag.label} {drag.value}{drag.token && <span className="opacity-80"> · {shortToken(drag.token)}</span>}</div>
        </div>
      )}
    </>
  )
}

function Knob({ at, cursor, name, round, tall, wide, onPointerDown }: { at: CSSProperties; cursor: string; name: string; round?: boolean; tall?: boolean; wide?: boolean; onPointerDown: (e: ReactPointerEvent<HTMLElement>) => void }) {
  return (
    <div className="absolute size-0" style={{ ...at, transform: "scale(calc(1 / var(--z)))" }}>
      <div className="knob pointer-events-auto" data-handle={name} onPointerDown={onPointerDown} style={{ cursor, borderRadius: round ? 9 : 3, ...(tall && { width: 6, height: 18, margin: "-9px -3px" }), ...(wide && { width: 18, height: 6, margin: "-3px -9px" }) }} />
    </div>
  )
}
