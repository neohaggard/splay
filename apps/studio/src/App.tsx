import { useEffect } from "react"

import { Tooltip } from "@base-ui/react/tooltip"
import { PlugsConnected, WarningCircle } from "@phosphor-icons/react"

import { Canvas } from "./canvas/Canvas"
import { BuildNote, EmptyNote, StoppedNote } from "./canvas/BuildNote"
import { WallNote } from "./canvas/WallNote"
import { ChangesPanel } from "./changes/ChangesPanel"
import { CommandMenu } from "./command/CommandMenu"
import { Shortcuts } from "./command/Shortcuts"
import { Compare } from "./compare/Compare"
import { Toasts } from "./components/Toasts"
import { Inspector } from "./inspector/Inspector"
import { cx } from "./lib/cx"
import { Breadcrumbs } from "./panels/Breadcrumbs"
import { LeftPanel } from "./panels/LeftPanel"
import { TopBar } from "./panels/TopBar"
import { Opening } from "./start/Opening"
import { Start } from "./start/Start"
import { useAllBlank } from "./state/seed"
import { onKey } from "./state/shortcuts"
import { set, useStudio } from "./state/store"

export function App() {
  const project = useStudio(s => s.project), connection = useStudio(s => s.connection)
  useEffect(() => { addEventListener("keydown", onKey); return () => removeEventListener("keydown", onKey) }, [])
  useEffect(() => { document.title = project ? `${project.name} · Splay` : "Splay" }, [project])
  if (connection === "unauthorized") return <Disconnected />
  return (
    <Tooltip.Provider delay={450}>
      {project ? <Studio /> : <Start />}
      <Toasts />
    </Tooltip.Provider>
  )
}

function Studio() {
  const project = useStudio(s => s.project)!, { leftOpen, rightOpen, dealt, comparing, connection } = useStudio()
  return (
    <div className="flex h-full flex-col">
      <TopBar />
      {connection === "lost" && <div role="alert" className="relative z-30 flex h-8 shrink-0 items-center justify-center gap-2 bg-bad-soft text-sm font-medium"><WarningCircle size={15} className="text-bad" />Splay stopped answering. Trying again. Your code is safe.</div>}
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <Canvas project={project} />
        <Opening />
        <Side side="left" open={leftOpen && dealt} label="Screens and theme"><LeftPanel /></Side>
        <Side side="right" open={rightOpen && dealt} label="Settings"><Inspector /></Side>
        <div className="pointer-events-none absolute bottom-3 z-10 flex [&>*]:pointer-events-auto max-[900px]:left-3! max-[900px]:right-3!" style={{ left: leftOpen ? 268 : 12, right: rightOpen ? 308 + 190 : 200 }}><Breadcrumbs /></div>
        {dealt && <div className="pointer-events-none absolute z-10 flex justify-center [&>*]:pointer-events-auto max-[900px]:left-3! max-[900px]:right-3!" style={{ bottom: "max(var(--over-map, 0px), 56px)", left: leftOpen ? 268 : 12, right: rightOpen ? 308 : 12 }}><Note /></div>}
        <ChangesPanel />
        {comparing && <Compare />}
      </div>
      <CommandMenu />
      <Shortcuts />
    </div>
  )
}

/** One thing at a time, the most pressing first: an app that isn't running, code that doesn't compile, an app stuck on its first page. */
const Note = () => { const stopped = useStudio(s => s.boot?.stage !== "ready"), broken = useStudio(s => !!s.build), empty = !!useAllBlank(); return stopped ? <StoppedNote /> : broken ? <BuildNote /> : empty ? <EmptyNote /> : <WallNote /> }

/** Docked beside the canvas when there's room; over it, one at a time, when there isn't. */
function Side({ side, open, label, children }: { side: "left" | "right"; open: boolean; label: string; children: React.ReactNode }) {
  return (
    <>
      {open && <button aria-label="Close panel" onClick={() => set(side === "left" ? { leftOpen: false } : { rightOpen: false })} className="absolute inset-0 z-10 animate-[appear_160ms] bg-ink/20 min-[900px]:hidden" />}
      <aside aria-label={label} inert={!open} className={cx("absolute inset-y-0 z-10 max-w-[calc(100%-48px)] border-line bg-sheet transition-[translate,visibility] duration-300 ease-out", side === "left" ? "left-0 w-64 border-r" : "right-0 w-[296px] border-l", !open && (side === "left" ? "invisible -translate-x-full" : "invisible translate-x-full"))}>{children}</aside>
    </>
  )
}

function Disconnected() {
  return <main className="grid h-full place-content-center gap-3 bg-desk p-6"><PlugsConnected size={30} className="text-ink-2" /><h1 className="text-xl font-bold">This tab isn’t connected</h1><p className="max-w-[36ch] text-lg text-ink-2">Run <span className="code text-base! text-ink">splay</span> again in your terminal. It opens a new tab that is.</p></main>
}
