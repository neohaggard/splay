import { useState } from "react"

import { MagnifyingGlass, X } from "@phosphor-icons/react"

import { cx } from "../lib/cx"
import { set, useStudio } from "../state/store"
import { ScreensTree } from "./ScreensTree"
import { ThemePanel } from "./ThemePanel"

const TABS = [{ id: "screens", name: "Screens" }, { id: "theme", name: "Theme" }] as const

export function LeftPanel() {
  const tab = useStudio(s => s.left), [find, setFind] = useState("")
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-10 shrink-0 items-center gap-3.5 px-3.5" role="tablist" aria-label="Left panel">
        {TABS.map(t => <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => set({ left: t.id })} className={cx("tap wide text-base font-bold", tab === t.id ? "text-ink" : "text-ink-3 hover:text-ink")}>{t.name}</button>)}
      </div>
      <label className="tap mx-2.5 mb-2 flex h-7 shrink-0 items-center gap-1.5 rounded-md bg-well px-2 focus-within:bg-raise focus-within:shadow-[0_0_0_1.5px_var(--pick)]">
        <MagnifyingGlass size={13} className="text-ink-3" />
        <input value={find} onChange={e => setFind(e.target.value)} onKeyDown={e => { if (e.key === "Escape") { e.stopPropagation(); setFind(""); e.currentTarget.blur() } }} placeholder={tab === "screens" ? "Find a screen or layer" : "Find a colour or size"} aria-label="Find" className="min-w-0 flex-1 bg-transparent text-sm outline-none" />
        {find && <button aria-label="Clear" onClick={() => setFind("")} className="text-ink-3 hover:text-ink"><X size={12} /></button>}
      </label>
      <div key={tab} className="min-h-0 flex-1 overflow-y-auto pb-4" data-scrolls role="tabpanel">{tab === "screens" ? <ScreensTree find={find.trim().toLowerCase()} /> : <ThemePanel find={find.trim().toLowerCase()} />}</div>
    </div>
  )
}
