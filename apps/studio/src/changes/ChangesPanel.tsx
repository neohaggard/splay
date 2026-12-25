import { useEffect, useState } from "react"

import type { Change, FileChange } from "@splay/protocol"
import { ArrowUUpLeft, CaretRight, Check, Copy, GitDiff, X } from "@phosphor-icons/react"

import { client } from "../client"
import { Button, IconButton } from "../components/Button"
import { cx } from "../lib/cx"
import { diffLines } from "../lib/code"
import { revert } from "../state/edit"
import { report, set, useStudio } from "../state/store"
import { FileDiff } from "./FileDiff"

/** Everything done since the app was opened, in words first and code second. Lies over the canvas so nothing moves. */
export function ChangesPanel() {
  const open = useStudio(s => s.changesOpen), changes = useStudio(s => s.changes), [all, setAll] = useState(false), kept = changes.filter(c => !c.undone), files = new Set(kept.flatMap(c => c.files.map(f => f.file))).size
  if (!open) return null
  return (
    <aside aria-label="Changes" className="absolute inset-y-0 right-0 z-20 flex w-[440px] max-w-full animate-[slide_220ms_var(--ease-out)] flex-col border-l border-line bg-sheet shadow-lift">
      <header className="flex items-start gap-2 px-4 pt-3.5 pb-3">
        <div className="min-w-0 flex-1"><h2 className="text-xl font-bold tracking-tight">Changes</h2><p className="mt-0.5 text-sm text-ink-2">{kept.length ? `${kept.length} since you opened the app, in ${files} ${files === 1 ? "file" : "files"}. They’re already saved in your code.` : "Nothing has changed since you opened the app."}</p></div>
        <IconButton label="Close" keys="esc" side="left" onClick={() => set({ changesOpen: false })}><X size={15} /></IconButton>
      </header>
      {changes.length === 0 ? <Empty /> : (
        <>
          {/* With everything taken back there is no diff left to see */}
          <div className={cx("flex items-center gap-1.5 border-b border-line px-4", kept.length > 0 && "pb-3")}>{kept.length > 0 && <><Button onClick={() => setAll(a => !a)}>{all ? "Show them one by one" : "See it as one diff"}</Button><CopyDiff /></>}</div>
          <div className="min-h-0 flex-1 overflow-y-auto" data-scrolls>{all && kept.length > 0 ? <Diff /> : <ol>{changes.map(c => <Item key={c.id} change={c} />)}</ol>}</div>
        </>
      )}
    </aside>
  )
}

function Empty() {
  return <div className="flex flex-col items-start gap-3 px-4 pt-6"><GitDiff size={34} className="text-ink-3" /><p className="max-w-[30ch] text-base text-ink-2">Change something on the canvas and it lands here, with the exact lines it touched and a way back.</p></div>
}

const ago = (at: number) => { const m = Math.round((Date.now() - at) / 60000); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) }

function Item({ change }: { change: Change }) {
  const [open, setOpen] = useState(false), added = change.files.reduce((s, f) => s + f.added, 0), removed = change.files.reduce((s, f) => s + f.removed, 0)
  return (
    <li className={cx("border-b border-line", change.undone && "text-ink-3")}>
      <div className="group flex items-center gap-1 pr-3 pl-2 hover:bg-well/60">
        <button aria-expanded={open} onClick={() => setOpen(o => !o)} className="flex min-w-0 flex-1 items-center gap-2 py-2.5 pl-1 text-left">
          <CaretRight size={11} weight="bold" className="shrink-0 text-ink-3 transition-transform duration-150" style={{ rotate: open ? "90deg" : "0deg" }} />
          <span className="min-w-0 flex-1">
            <span className={cx("block text-base font-semibold [overflow-wrap:anywhere]", change.undone && "line-through")}>{change.summary}</span>
            <span className="mt-0.5 flex items-center gap-1.5 text-xs text-ink-2"><span>{ago(change.at)}</span><span className="narrow truncate">{change.files.map(f => f.file.split("/").pop()).join(", ")}</span></span>
          </span>
          {!change.undone && <span className="flex shrink-0 gap-1.5 text-xs font-semibold"><span className="text-good">+{added}</span><span className="text-bad">−{removed}</span></span>}
        </button>
        {change.undone ? <span className="px-2 text-xs">Taken back</span> : <Button look="quiet" aria-label={`Take back: ${change.summary}`} onClick={() => void revert(change.id)}><ArrowUUpLeft size={14} />Revert</Button>}
      </div>
      {open && <Diff id={change.id} at={change.at} />}
    </li>
  )
}

function Diff({ id, at }: { id?: string; at?: number }) {
  const [files, setFiles] = useState<FileChange[] | null>(null), latest = useStudio(s => s.changes)
  useEffect(() => { let on = true; client.call("history.diff", { id }).then(f => { if (on) setFiles(f) }, report); return () => { on = false } }, [id, at, id ? null : latest])
  if (!files) return <p className="px-4 pb-3 text-sm text-ink-3">Reading the code</p>
  if (!files.length) return <p className="px-4 py-4 text-sm text-ink-2">Your code is the same as when you opened the app.</p>
  return files.map(f => <FileDiff key={f.file} file={f} />)
}

function CopyDiff() {
  const [done, setDone] = useState(false)
  const copy = async () => {
    const files = await client.call("history.diff", {}).catch(() => [])
    await navigator.clipboard.writeText(files.map(f => `--- a/${f.file}\n+++ b/${f.file}\n${diffLines(f.before, f.after, 3).map(h => h.lines.map(l => `${l.kind === "add" ? "+" : l.kind === "cut" ? "-" : " "}${l.text}`).join("\n")).join("\n...\n")}`).join("\n\n"))
    setDone(true); setTimeout(() => setDone(false), 1600)
  }
  return <Button look="quiet" onClick={() => void copy()}>{done ? <Check size={14} className="text-good" /> : <Copy size={14} />}{done ? "Copied" : "Copy the diff"}</Button>
}
