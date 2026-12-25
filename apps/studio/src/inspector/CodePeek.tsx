import { useEffect, useRef, useState } from "react"

import type { ElementInfo } from "@splay/protocol"
import { ArrowSquareOut, CaretRight } from "@phosphor-icons/react"

import { client } from "../client"
import { IconButton } from "../components/Button"
import { cx } from "../lib/cx"
import { CodeLine, sharedIndent } from "../lib/code"
import { fileName } from "../lib/ids"
import { openInEditor } from "../state/editor"

type Source = { code: string; startLine: number; line: number; endLine: number }
const MAX_LINES = 14

/** The real lines behind the selection. They change as you edit, which is the whole point of Splay. */
export function CodePeek({ info }: { info: ElementInfo }) {
  const [open, setOpen] = useState(() => localStorage.getItem("splay.code") !== "closed"), [source, setSource] = useState<Source | null>(null), before = useRef<{ key: string; lines: Set<string> } | null>(null), [fresh, setFresh] = useState<Set<string>>(new Set())
  const key = `${info.ref.file}#${info.ref.index}`

  useEffect(() => {
    let on = true
    void client.call("element.source", { ref: info.ref, context: 0 }).then(s => {
      if (!on) return
      // A shared style lives further down the file, so show those lines too when that's where the look is written.
      const lines = s.code.split("\n"), old = before.current
      setFresh(old?.key === key ? new Set(lines.filter(l => !old.lines.has(l))) : new Set())
      before.current = { key, lines: new Set(lines) }
      setSource(s)
    }, () => {})
    return () => { on = false }
  }, [info])

  const written = info.styles.filter(s => s.sheet), sheet = written.at(-1)?.sheet
  return (
    <section className="shrink-0 border-t border-line bg-sheet" aria-label="Code">
      <div className="flex h-9 items-center pr-2 pl-2">
        <button aria-expanded={open} onClick={() => { localStorage.setItem("splay.code", open ? "closed" : "open"); setOpen(!open) }} className="flex h-7 min-w-0 flex-1 items-center gap-1 rounded-md px-1.5 text-left">
          <CaretRight size={11} weight="bold" className="text-ink-3 transition-transform duration-150" style={{ rotate: open ? "90deg" : "0deg" }} />
          <span className="truncate text-sm font-bold">{fileName(info.ref.file)}</span><span className="text-sm text-ink-3">line {info.line}</span>
        </button>
        <IconButton label="Open in your editor" keys="mod+o" side="left" onClick={openInEditor}><ArrowSquareOut size={15} /></IconButton>
      </div>
      {open && source && (
        <pre className="code fades max-h-64 overflow-y-auto px-3.5 pb-3 leading-[17px] select-text" tabIndex={0}>
          {sheet && (() => { const lines = new Set(written.filter(s => s.sheet === sheet).map(s => s.raw.startsWith("...") ? `  ${s.raw},` : `  ${s.prop}: ${s.raw},`)); return (
            <div className="mb-2 border-b border-line pb-2">
              <div className="text-ink-2">{sheet.replace("styles.", "")}: {"{"}</div>
              {[...lines].map(l => <Line key={l} text={l} />)}
              <div className="text-ink-2">{"}"}</div>
            </div>
          ) })()}
          {source.code.split("\n").slice(0, MAX_LINES).map((l, i, all) => <CodeLine key={`${i}${l}`} text={l} from={sharedIndent(all)} className={cx(fresh.has(l) && "animate-[wrote_1400ms_ease-out]")} />)}
          {source.code.split("\n").length > MAX_LINES && <div className="text-ink-3">and {source.code.split("\n").length - MAX_LINES} more lines</div>}
        </pre>
      )}
    </section>
  )
}

/** Keyed by its own text, so a line that was just written arrives lit and fades. */
function Line({ text }: { text: string }) {
  const first = useRef(performance.now())
  return <CodeLine text={text} className={cx("rounded-sm", first.current > mountedAt + 600 && "animate-[wrote_1400ms_ease-out]")} />
}
let mountedAt = 0
export const markInspectorMounted = () => { mountedAt = performance.now() }
