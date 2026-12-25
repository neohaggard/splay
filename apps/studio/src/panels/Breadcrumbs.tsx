import { CaretRight } from "@phosphor-icons/react"

import { cx } from "../lib/cx"
import { NARROW, useWindowWidth } from "../lib/window"
import type { Level } from "../state/levels"
import { layerName, useLayerInfo } from "../state/names"
import { select, selectBoard } from "../state/selection"
import { set, useStudio } from "../state/store"

const MOST = 6, STEP_PX = 88

/** Where the selection sits, from the screen down. Any step can be selected. */
export function Breadcrumbs() {
  const { trail, active, project, boards, mode, dealt, leftOpen, rightOpen } = useStudio(), screen = project?.screens.find(s => s.id === boards.find(b => b.id === active)?.screen)
  const width = useWindowWidth(), narrow = width < NARROW
  if (!active || !screen || !dealt || mode === "use" || (narrow && (leftOpen || rightOpen))) return null
  const room = narrow ? width - 24 : width - (leftOpen ? 268 : 12) - (rightOpen ? 498 : 200), most = Math.min(MOST, Math.max(1, Math.floor(room / STEP_PX) - 2)), shown = trail.slice(-most)
  return (
    <nav aria-label="Where this is" className="flex max-w-full min-w-0 items-center overflow-hidden rounded-md bg-sheet px-1 shadow-lift-sm" data-solid>
      <Crumb on={!trail.length} onClick={() => selectBoard(active)}>{screen.title}</Crumb>
      {trail.length > most && <><CaretRight size={9} className="shrink-0 text-ink-3" /><span className="px-1 text-ink-3">…</span></>}
      {shown.map((l, i) => <LevelCrumb key={l.key} level={l} on={i === shown.length - 1} onClick={() => select(active, [l], trail.slice(0, trail.indexOf(l) + 1))} onHover={on => set({ hover: on ? { board: active, level: l } : undefined })} />)}
    </nav>
  )
}

function LevelCrumb({ level, on, onClick, onHover }: { level: Level; on: boolean; onClick: () => void; onHover: (on: boolean) => void }) {
  const info = useLayerInfo(level)
  return <><CaretRight size={9} className="shrink-0 text-ink-3" /><span className="min-w-0" onPointerEnter={() => onHover(true)} onPointerLeave={() => onHover(false)}><Crumb on={on} onClick={onClick}>{layerName(level, info)}</Crumb></span></>
}

function Crumb({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button aria-current={on ? "true" : undefined} onClick={onClick} className={cx("tap block h-6 max-w-32 min-w-0 truncate rounded-sm px-1.5 text-xs", on ? "font-bold text-ink" : "font-medium text-ink-2 hover:bg-well hover:text-ink")}>{children}</button>
}
