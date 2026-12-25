import { WarningCircle, X } from "@phosphor-icons/react"

import { NARROW, useWindowWidth } from "../lib/window"
import { useAllBlank, useWall } from "../state/seed"
import { dismiss, useStudio } from "../state/store"
import { Words } from "./HowTo"

/** What just happened. Only its buttons take the pointer: whatever is under it can still be dragged. */
export function Toasts() {
  const toasts = useStudio(s => s.toasts), wall = useWall(), broken = useStudio(s => !!s.build || (!!s.boot && s.boot.stage !== "ready")), empty = !!useAllBlank(), noted = !!wall || broken || empty, canvas = useStudio(s => !!s.project && s.dealt), left = useStudio(s => s.leftOpen), right = useStudio(s => s.rightOpen), wide = useWindowWidth() >= NARROW
  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed z-[70] flex flex-col items-center gap-1.5 px-4" style={{ left: canvas && wide && left ? 256 : 0, right: canvas && wide && right ? 296 : 0, bottom: noted ? "calc(max(var(--over-map, 0px), 56px) + 80px)" : "max(var(--over-map, 0px), 52px)" }}>
      {toasts.map(t => (
        <div key={t.id} data-toast className="flex min-h-9 max-w-[520px] animate-[rise_180ms_var(--ease-out)] items-center gap-3 rounded-lg bg-ink py-1.5 pr-1.5 pl-3 text-sm font-medium text-sheet shadow-lift">
          {t.bad && <WarningCircle size={16} className="shrink-0" />}<span><Words>{t.text}</Words></span>
          {t.action ? <button onClick={() => { t.action!.run(); dismiss(t.id) }} className="tap pointer-events-auto h-6 rounded-sm bg-sheet/15 px-2 font-bold hover:bg-sheet/25">{t.action.label}</button> : <button aria-label="Dismiss" onClick={() => dismiss(t.id)} className="tap pointer-events-auto grid size-6 place-items-center rounded-sm opacity-60 hover:opacity-100"><X size={12} /></button>}
        </div>
      ))}
    </div>
  )
}
