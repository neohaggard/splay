import { useEffect, useSyncExternalStore, type PointerEvent as ReactPointerEvent } from "react"

import { cx } from "../lib/cx"
import { useStudio, type Board } from "../state/store"
import { camera } from "./camera"
import type { Layout } from "./layout"

const WIDTH = 148, HEIGHT = 104
/** The widest message at the foot of the canvas. */
const MESSAGE = 600

/** Where you are in the whole app. Only there when you're close enough to lose the overview. */
export function Minimap({ layout, boards, hueOf }: { layout: Layout; boards: Board[]; hueOf: (screen: string) => number }) {
  const view = useSyncExternalStore(camera.subscribe, camera.snapshot), rightOpen = useStudio(s => s.rightOpen && innerWidth >= 900), busy = useStudio(s => !!s.question || s.changesOpen), { bounds } = layout, k = Math.min(WIDTH / bounds.width, HEIGHT / bounds.height), height = bounds.height * k, box = camera.box
  const fit = camera.fitView(bounds, 40), show = view.z > fit.z * 1.45 && innerWidth >= 700 && !busy
  // Between the panels there may be no room for a message beside the map; then messages go above it
  const beside = (box.width - camera.inset.left - camera.inset.right) / 2 - (WIDTH + 40) > MESSAGE / 2, above = show && !beside ? height + 16 + 12 + 10 : 0
  useEffect(() => { document.documentElement.style.setProperty("--over-map", `${above}px`); return () => { document.documentElement.style.removeProperty("--over-map") } }, [above])
  const seen = { left: (-view.x + camera.inset.left) / view.z - bounds.x, top: -view.y / view.z - bounds.y, width: (box.width - camera.inset.left - camera.inset.right) / view.z, height: box.height / view.z }
  const go = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.type === "pointermove" && !(e.buttons & 1)) return
    const r = e.currentTarget.getBoundingClientRect(), x = (e.clientX - r.left) / k + bounds.x, y = (e.clientY - r.top) / k + bounds.y
    camera.set({ z: view.z, x: camera.inset.left + (box.width - camera.inset.left - camera.inset.right) / 2 - x * view.z, y: box.height / 2 - y * view.z })
  }
  return (
    <div data-solid data-map aria-hidden className={cx("absolute bottom-3 rounded-lg bg-sheet p-2 shadow-lift transition-[opacity,translate] duration-200", show ? "opacity-100" : "pointer-events-none translate-y-1 opacity-0")} style={{ right: rightOpen ? 308 : 12 }}>
      <div className="relative overflow-hidden" style={{ width: bounds.width * k, height }} onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); go(e) }} onPointerMove={go}>
        {boards.map(b => { const r = layout.places[b.id]!; return <div key={b.id} className="absolute rounded-[2px]" style={{ left: (r.x - bounds.x) * k, top: (r.y - bounds.y) * k, width: r.width * k, height: r.height * k, background: `var(--fan-${hueOf(b.screen)})` }} /> })}
        <div className="absolute rounded-[3px] border-[1.5px] border-ink" style={{ left: seen.left * k, top: seen.top * k, width: seen.width * k, height: seen.height * k }} />
      </div>
    </div>
  )
}
