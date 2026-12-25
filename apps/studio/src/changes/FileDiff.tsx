import type { FileChange } from "@splay/protocol"

import { PathText } from "../components/PathText"
import { cx } from "../lib/cx"
import { CodeLine, diffLines, sharedIndent } from "../lib/code"

/** What changed in one file, line by line. */
export function FileDiff({ file }: { file: FileChange }) {
  return (
    <div className="pb-3">
      <PathText path={file.file} className="code px-4 pt-1 pb-1.5 text-ink-2" />
      <pre className="code leading-[18px] select-text" tabIndex={0}>
        {diffLines(file.before, file.after).map((h, i, _, from = sharedIndent(h.lines.map(l => l.text))) => <div key={i} className={i ? "mt-1.5 border-t border-dashed border-line-2 pt-1.5" : ""}>{h.lines.map((l, j) => <div key={j} className={cx("flex pr-4", l.kind === "add" && "bg-good-soft", l.kind === "cut" && "bg-bad-soft")}><span className="w-10 shrink-0 pr-2 num text-right text-ink-3 select-none">{l.line}</span><span className={cx("w-3 shrink-0 select-none", l.kind === "add" ? "text-good" : "text-bad")}>{l.kind === "add" ? "+" : l.kind === "cut" ? "−" : ""}</span><CodeLine text={l.text} from={from} className="flex-1" /></div>)}</div>)}
      </pre>
    </div>
  )
}
