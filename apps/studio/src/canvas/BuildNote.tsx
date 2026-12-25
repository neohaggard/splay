import type { Project } from "@splay/protocol"
import { WarningCircle } from "@phosphor-icons/react"

import { client } from "../client"
import { Button } from "../components/Button"
import { Fan } from "../components/Fan"
import { Words } from "../components/HowTo"
import { fileName } from "../lib/ids"
import { open, restart } from "../state/project"
import { restartAll, useAllBlank } from "../state/seed"
import { report, useStudio } from "../state/store"

const startAgain = (project: Project) => void open(project.isSample ? { sample: true } : { root: project.root })

/** The app stopped by itself while it was in use. It comes back by itself, or this says why not. */
export function StoppedNote() {
  const boot = useStudio(s => s.boot), project = useStudio(s => s.project)
  if (!boot || !project) return null
  const failed = boot.stage === "failed"
  return (
    <div role={failed ? "alert" : "status"} className="afloat flex max-w-[600px] animate-[rise_220ms_var(--ease-out)] items-center gap-3 rounded-xl bg-raise py-2.5 pr-2.5 pl-3.5 shadow-lift" data-solid>
      {failed ? <WarningCircle size={22} className="shrink-0 text-bad" /> : <Fan count={4} open size={30} />}
      <p className="min-w-0 py-1.5 pr-2 text-base [overflow-wrap:anywhere]">{failed ? <Words>{boot.detail ?? "The app stopped."}</Words> : <><b className="font-bold">{project.name} stopped by itself.</b> Starting it again. Your changes are saved.</>}</p>
      {failed && <Button size="lg" className="shrink-0" onClick={() => startAgain(project)}>Start again</Button>}
    </div>
  )
}

/** The app runs and most of it shows nothing, so something every screen depends on didn't work. */
export function EmptyNote() {
  const all = useAllBlank(), canUndo = useStudio(s => s.canUndo), project = useStudio(s => s.project)
  if (!all || !project) return null
  return (
    <div role="alert" className="afloat flex max-w-[600px] animate-[rise_220ms_var(--ease-out)] items-center gap-3 rounded-xl bg-raise py-2.5 pr-2.5 pl-3.5 shadow-lift" data-solid data-empty>
      <WarningCircle size={22} className="shrink-0 text-bad" />
      <p className="min-w-0 py-1.5 pr-2 text-base text-balance"><b className="font-bold">{all.app ? `${project.name} didn’t draw anything.` : `${all.blank} of ${all.of} screens drew nothing.`}</b> {canUndo ? "If loading it again doesn’t help, undo your last change." : "If starting it again doesn’t help, look at what every screen shares, like the root layout."}</p>
      {/* Starting again forgets what could be undone, and that may be the very thing that broke it */}
      {canUndo ? <Button size="lg" className="shrink-0" onClick={restartAll}>Load again</Button> : <Button size="lg" className="shrink-0" onClick={() => void restart(project)}>Start again</Button>}
    </div>
  )
}

/** Said once, and not on every screen: one unclosed bracket stops the whole app from compiling, and the screens keep what they last drew. */
export function BuildNote() {
  const problem = useStudio(s => s.build), drawn = useStudio(s => Object.values(s.frames).some(f => f.status === "ready"))
  if (!problem) return null
  const { file, line, message } = problem
  return (
    <div role="alert" className="afloat flex max-w-[600px] animate-[rise_220ms_var(--ease-out)] items-center gap-3 rounded-xl bg-raise py-2.5 pr-2.5 pl-3.5 shadow-lift" data-solid>
      <WarningCircle size={22} className="shrink-0 text-bad" />
      <div className="min-w-0 text-base">
        <p><b className="font-bold">{file ? fileName(file) : "The app"} doesn’t compile{line ? `, line ${line}` : ""}.</b> {drawn ? "The screens show it as it was before." : "The screens come back when it does."}</p>
        <p className="code mt-0.5 line-clamp-2 text-ink-2 [overflow-wrap:anywhere]">{message}</p>
      </div>
      {file && <Button size="lg" className="shrink-0" onClick={() => void client.call("build.open", {}).catch(report)}>Open it</Button>}
    </div>
  )
}
