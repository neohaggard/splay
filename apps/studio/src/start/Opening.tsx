import { WarningCircle } from "@phosphor-icons/react"

import { Button } from "../components/Button"
import { close, open } from "../state/project"
import { useStudio } from "../state/store"

const SAYS = { installing: "", reading: "Finding your screens", starting: "Starting your app", bundling: "Building your app", ready: "Dealing", failed: "" }

/** What's happening while the screens are still in the hand. */
export function Opening() {
  const { boot, dealt, project } = useStudio()
  if (dealt || !project || !boot) return null
  const [title, ...rest] = (boot.detail ?? "").split(": ")
  if (boot.stage === "failed") return (
    <div role="alert" className="afloat absolute inset-x-0 bottom-[7%] z-10 mx-auto flex w-[min(520px,calc(100%-32px))] animate-[rise_200ms_var(--ease-out)] flex-col items-start gap-1.5 rounded-xl bg-raise p-5 shadow-lift">
      <div className="flex items-center gap-2"><WarningCircle size={20} className="text-bad" /><h2 className="text-xl font-bold tracking-tight">{project.name} didn’t start</h2></div>
      <p className="text-base text-ink-2 select-text [overflow-wrap:anywhere]">{rest.join(": ") || title}</p>{rest.length > 0 && <p className="code text-ink-2 select-text">{title}</p>}
      <div className="mt-2.5 flex gap-1.5"><Button look="solid" onClick={() => void open(project.isSample ? { sample: true } : { root: project.root })}>Try again</Button><Button onClick={() => void close()}>Open another app</Button></div>
    </div>
  )
  const progress = boot.stage === "ready" ? 1 : boot.stage === "bundling" ? boot.progress : undefined
  return (
    <div role="status" className="absolute inset-x-0 bottom-[11%] z-10 flex flex-col items-center gap-1 text-center" style={{ transition: "opacity 200ms", opacity: boot.stage === "ready" ? 0 : 1 }}>
      <div className="wide text-xl font-bold">{SAYS[boot.stage]}</div>
      <div className="text-base text-ink-2">{progress !== undefined ? `${Math.round(progress * 100)}% built` : boot.detail}</div>
    </div>
  )
}
