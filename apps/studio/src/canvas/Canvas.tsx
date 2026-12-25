import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react"

import type { Project } from "@splay/protocol"
import { ContextMenu } from "@base-ui/react/context-menu"

import { deviceOf } from "../state/devices"
import { pick } from "../state/levels"
import { levelsAt, scrollScreen, selectAt, selectBoard, whenKnown } from "../state/selection"
import { useWall } from "../state/seed"
import { boardOf, get, set, useStudio, type Board } from "../state/store"
import { Arriving } from "./Arriving"
import { ScopeCard } from "./ScopeCard"
import { camera } from "./camera"
import "./canvas.css"
import { FlowLines } from "./FlowLines"
import { BoardLabels, SectionLabels } from "./Labels"
import { layOut, type Layout } from "./layout"
import { ElementMenu } from "./ElementMenu"
import { Minimap } from "./Minimap"
import { beginReorder } from "./reorder"
import { ScreenCard } from "./ScreenCard"
import { Selection } from "./Selection"
import { useDeal, useLive, useReveal } from "./useDeal"

const DRAG_AFTER_PX = 4, TWICE_MS = 380

let current: Layout | null = null
/** Shows a board, or everything when there is none to show. */
export const showBoard = (id?: string, close = false) => {
  if (!current) return
  const r = id && current.places[id]
  camera.fly(r ? camera.fitView({ ...r, y: r.y - 40, height: r.height + 40 }, close ? 28 : 72, close ? 1.4 : 1) : camera.fitView(current.bounds, 40))
}
export const showSelection = () => {
  const { active, selection } = get(), at = active && current?.places[active], l = selection.at(-1)
  if (!at) return showBoard()
  if (!l) return showBoard(active)
  camera.fly(camera.fitView({ x: at.x + l.rect.x, y: at.y + l.rect.y, width: l.rect.width, height: l.rect.height }, 120, 2.4))
}

const boardAt = (layout: Layout, boards: Board[], x: number, y: number) => {
  for (const b of boards) { const r = layout.places[b.id]; if (r && x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height) return { id: b.id, x: x - r.x, y: y - r.y } }
}

export function Canvas({ project }: { project: Project }) {
  const boards = useStudio(s => s.boards), mode = useStudio(s => s.mode), active = useStudio(s => s.active), leftOpen = useStudio(s => s.leftOpen), rightOpen = useStudio(s => s.rightOpen), stage = useStudio(s => s.boot?.stage)
  const host = useRef<HTMLDivElement>(null), world = useRef<HTMLDivElement>(null)
  const [aspect, setAspect] = useState(1.3), [tall, setTall] = useState(850), walled = !!useWall(), [hand, setHand] = useState<"none" | "open" | "closed">("none")

  const layout = useMemo(() => layOut(project, boards, aspect, tall), [project, boards, aspect, tall])
  current = layout
  const ranks = useMemo(() => new Map(project.sections.flatMap(s => boards.filter(b => project.screens.find(x => x.id === b.screen)?.section === s.id)).map((b, i) => [b.id, i])), [boards, project])
  const order = useCallback((b: Board) => ranks.get(b.id) ?? 0, [ranks])
  const { poses, dealt, loading } = useDeal(boards, layout, order), live = useLive(boards, layout, loading), shown = useReveal(boards, layout, live)
  const hues = useMemo(() => new Map(project.screens.map(s => [s.id, project.sections.find(x => x.id === s.section)?.hue ?? -1])), [project])
  const hueOf = useCallback((screen: string) => hues.get(screen) ?? -1, [hues])

  // The canvas runs under the panels; "fit" and "centre" mean the part that shows.
  useLayoutEffect(() => {
    camera.attach(host.current, world.current)
    const wide = innerWidth >= 900
    camera.inset = { left: wide && leftOpen ? 256 : 0, right: wide && rightOpen ? 296 : 0, top: 0, bottom: walled ? 112 : 0 }
    const b = camera.box, next = (b.width - camera.inset.left - camera.inset.right) / b.height
    if (Math.abs(next - aspect) > 0.12) setAspect(next)
    if (Math.abs(b.height - tall) > 60) setTall(b.height)
  }, [leftOpen, rightOpen, aspect, tall, walled])
  // The note about onboarding needs room under the screens, and gives it back when it goes. Not while the user is looking at one.
  const wasWalled = useRef(walled)
  useEffect(() => { if (walled !== wasWalled.current && !get().active) showBoard(); wasWalled.current = walled }, [walled])
  useEffect(() => { const go = (e: Event) => showBoard((e as CustomEvent<string>).detail); addEventListener("splay:show", go); return () => removeEventListener("splay:show", go) }, [])
  const placed = useRef("")
  useLayoutEffect(() => {
    if (!boards.length || (placed.current === project.root && dealt)) return
    camera.set(camera.fitView(layout.bounds, 40))
    if (dealt) placed.current = project.root
  }, [layout, dealt, boards.length, project.root])

  // Focusing something inside must never scroll the canvas; only the camera moves it.
  useEffect(() => { const el = host.current!, still = () => { el.scrollTop = 0; el.scrollLeft = 0 }; el.addEventListener("scroll", still); return () => el.removeEventListener("scroll", still) }, [])

  // Wheel and pinch have to be able to stop the page from zooming, which React's own listeners can't.
  useEffect(() => {
    const el = host.current!
    const onWheel = (e: WheelEvent) => {
      if ((e.target as Element).closest("[data-scrolls]")) return
      e.preventDefault()
      if (e.ctrlKey || e.metaKey) return camera.zoomAt(e.clientX, e.clientY, Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * (e.ctrlKey ? 0.011 : 0.004)))
      const s = get(), hit = e.altKey && current && (() => { const p = camera.toWorld(e.clientX, e.clientY); return boardAt(current, s.boards, p.x, p.y) })()
      if (hit) return scrollScreen(hit.id, hit.x, hit.y, e.deltaX, e.deltaY)
      const line = e.deltaMode === 1 ? 16 : 1
      camera.pan(-(e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * line, -(e.shiftKey && !e.deltaX ? 0 : e.deltaY) * line)
    }
    const onPinch = (e: Event) => {
      const d = (e as CustomEvent<{ board: string; x: number; y: number; delta: number }>).detail, r = current?.places[d.board], b = camera.box
      if (r) camera.zoomAt(b.left + camera.view.x + (r.x + d.x) * camera.view.z, b.top + camera.view.y + (r.y + d.y) * camera.view.z, Math.exp(-d.delta * 0.011))
    }
    let scale = 1
    const onGesture = (e: Event) => { e.preventDefault(); const g = e as unknown as { scale: number; clientX: number; clientY: number }; if (e.type === "gesturechange") camera.zoomAt(g.clientX, g.clientY, g.scale / scale); scale = e.type === "gesturestart" ? 1 : g.scale }
    const onSpace = (e: KeyboardEvent) => {
      if (e.code !== "Space" || (e.target as Element).closest("input,textarea,button,[contenteditable],[role=dialog]")) return
      e.preventDefault()
      setHand(h => (e.type === "keyup" ? "none" : h === "closed" ? h : "open"))
    }
    el.addEventListener("wheel", onWheel, { passive: false })
    addEventListener("splay:pinch", onPinch)
    el.addEventListener("gesturestart", onGesture); el.addEventListener("gesturechange", onGesture)
    addEventListener("keydown", onSpace); addEventListener("keyup", onSpace)
    return () => { el.removeEventListener("wheel", onWheel); removeEventListener("splay:pinch", onPinch); el.removeEventListener("gesturestart", onGesture); el.removeEventListener("gesturechange", onGesture); removeEventListener("keydown", onSpace); removeEventListener("keyup", onSpace) }
  }, [])

  // ─────────── Pointer: pan, hover, select, reorder ───────────

  const touches = useRef(new Map<number, { x: number; y: number }>())
  const asking = useRef(false)
  const hover = async (e: ReactPointerEvent) => {
    if ((e.target as Element).closest("[data-solid]")) return get().hover && set({ hover: undefined })
    if (asking.current || mode === "use" || e.buttons) return
    const p = camera.toWorld(e.clientX, e.clientY), hit = boardAt(layout, boards, p.x, p.y)
    if (!hit) return get().hover && set({ hover: undefined })
    asking.current = true
    const levels = await levelsAt(hit.id, hit.x, hit.y), { trail, active: on } = get(), level = e.metaKey || e.ctrlKey ? levels.at(-1) : pick(levels, deviceOf(boardOf(hit.id)?.device ?? "iphone"), on === hit.id ? trail : [])
    asking.current = false
    const now = get().hover
    if (now?.level.key !== level?.key || now?.board !== hit.id) set({ hover: level && { board: hit.id, level } })
  }

  const before = useRef({ at: 0, x: 0, y: 0 })
  const down = (e: ReactPointerEvent<HTMLDivElement>) => {
    // Pointer events don't count clicks, so a second one close by and soon after is a double-click.
    const twice = e.timeStamp - before.current.at < TWICE_MS && Math.hypot(e.clientX - before.current.x, e.clientY - before.current.y) < 6
    before.current = { at: e.timeStamp, x: e.clientX, y: e.clientY }
    if ((e.target as Element).closest("[data-solid],[data-handle],[data-scrolls]")) return
    touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const el = host.current!, x = e.clientX, y = e.clientY, id = e.pointerId, p = camera.toWorld(x, y), hit = boardAt(layout, boards, p.x, p.y), panning = hand !== "none" || e.button === 1 || (e.pointerType === "touch" && !hit)
    if (e.button > 1 || (e.button === 2 && !hit)) return
    ;(document.activeElement as HTMLElement | null)?.blur()
    if (panning) setHand("closed")
    else if (hit && e.button === 0 && mode === "design") void selectAt(hit.id, hit.x, hit.y, e.metaKey || e.ctrlKey ? "deepest" : twice ? "deeper" : "outer", e.shiftKey).then(() => { if (twice) maybeType() })
    else if (hit && e.button === 2) { void levelsAt(hit.id, hit.x, hit.y).then(l => { if (!l.some(v => get().selection.some(s => s.key === v.key))) void selectAt(hit.id, hit.x, hit.y, "outer") }); return }
    else if (hit) { selectBoard(hit.id); if (mode === "use") return }
    else if (e.button === 0) selectBoard(undefined as never)

    el.setPointerCapture(id)
    let last = { x, y }, dragging = panning, reorder: Awaited<ReturnType<typeof beginReorder>> = null, pinch = 0
    const onMove = (m: PointerEvent) => {
      if (!touches.current.has(m.pointerId)) return
      touches.current.set(m.pointerId, { x: m.clientX, y: m.clientY })
      if (touches.current.size === 2) {
        const [a, b] = [...touches.current.values()], d = Math.hypot(a!.x - b!.x, a!.y - b!.y)
        if (pinch) camera.zoomAt((a!.x + b!.x) / 2, (a!.y + b!.y) / 2, d / pinch)
        pinch = d
        return
      }
      if (panning) { camera.pan(m.clientX - last.x, m.clientY - last.y); last = { x: m.clientX, y: m.clientY }; return }
      if (!dragging && Math.hypot(m.clientX - x, m.clientY - y) > DRAG_AFTER_PX) {
        dragging = true
        const { selection, active: on } = get(), one = selection.length === 1 ? selection[0]! : undefined
        if (one && hit && on === hit.id && mode === "design") void beginReorder(on, one).then(r => { reorder = r })
        else if (!hit) set({ hover: undefined })
      }
      if (reorder) reorder.move((m.clientX - x) / camera.view.z, (m.clientY - y) / camera.view.z)
      else if (dragging && (!hit || m.pointerType === "touch")) { camera.pan(m.clientX - last.x, m.clientY - last.y) }
      last = { x: m.clientX, y: m.clientY }
    }
    const onUp = (u: PointerEvent) => {
      touches.current.delete(u.pointerId)
      if (u.pointerId !== id) return
      el.removeEventListener("pointermove", onMove); el.removeEventListener("pointerup", onUp); el.removeEventListener("pointercancel", onUp)
      setHand(h => (h === "closed" ? (e.button === 1 ? "none" : e.pointerType === "touch" ? "none" : "open") : h))
      reorder?.end(u.type === "pointerup")
    }
    el.addEventListener("pointermove", onMove); el.addEventListener("pointerup", onUp); el.addEventListener("pointercancel", onUp)
  }

  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger render={<div />} ref={host} role="application" aria-label={`Canvas, ${project.screens.length} screens`} onPointerDown={down} onPointerMove={e => void hover(e)} onPointerLeave={() => set({ hover: undefined })}
        className="absolute inset-0 touch-none overflow-hidden bg-desk" style={{ cursor: hand === "open" ? "grab" : hand === "closed" ? "grabbing" : undefined }} data-canvas data-stage={stage} data-dealt={dealt}>
        <div ref={world} className="world">
          <FlowLines links={project.links} boards={boards} layout={layout} hueOf={hueOf} dealt={dealt} />
          {boards.map(b => { const screen = project.screens.find(s => s.id === b.screen); return screen && <ScreenCard key={b.id} board={b} screen={screen} hue={hueOf(b.screen)} place={layout.places[b.id]!} hand={poses[b.id]} order={order(b)} live={live.has(b.id)} turn={shown.get(b.id)} /> })}
          {dealt && <SectionLabels layout={layout} boards={boards} project={project} />}
          {dealt && <BoardLabels boards={boards} project={project} layout={layout} active={active} hueOf={hueOf} />}
          <Selection layout={layout} />
          <ScopeCard layout={layout} />
        </div>
        {dealt && loading && <div className="pointer-events-none absolute bottom-4 flex justify-center" style={{ left: camera.inset.left, right: camera.inset.right }}><Arriving shown={shown.size} of={boards.length} /></div>}
        {dealt && <Minimap layout={layout} boards={boards} hueOf={hueOf} />}
      </ContextMenu.Trigger>
      <ElementMenu />
    </ContextMenu.Root>
  )
}

/** A second click on words means you want to change them. */
const maybeType = () => { if (get().selection[0]?.text !== undefined) whenKnown(() => { if (get().info?.text?.editable) set({ editingText: true }) }) }
