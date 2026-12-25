import type { ReactNode } from "react"

const TOKENS = /(\/\/.*$|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)|(<\/?[A-Z][\w.]*|<\/?|\/?>)|\b(import|from|export|default|function|const|return|as)\b|(#[0-9a-fA-F]{3,8}\b|-?\b\d+(?:\.\d+)?\b)|\b(colors|space|radius|type|shadow|spacing|styles|theme)(?=\.)/g

/** Just enough colour to read TSX by: words, tags, numbers, and the theme's names. */
export const colourCode = (line: string): ReactNode[] => {
  const out: ReactNode[] = []
  let at = 0
  for (const m of line.matchAll(TOKENS)) {
    if (m.index > at) out.push(line.slice(at, m.index))
    const colour = m[1] ? "var(--fan-ink-2)" : m[2] ? "var(--fan-ink-4)" : m[3] ? "var(--ink-3)" : m[4] ? "var(--fan-ink-0)" : "var(--fan-ink-3)"
    out.push(<span key={m.index} style={{ color: colour }}>{m[0]}</span>)
    at = m.index + m[0].length
  }
  out.push(line.slice(at))
  return out
}

/** One line of code. A long one goes on under itself, a little further in, so nothing is cut off and the shape still shows. */
export function CodeLine({ text, from = 0, className = "" }: { text: string; /** Indentation every line shares, which says nothing here. */ from?: number; className?: string }) {
  const words = text.trimStart(), indent = Math.max(0, text.length - words.length - from)
  return <div className={`min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere] ${className}`} style={{ paddingLeft: `${indent + 2}ch`, textIndent: "-2ch" }}>{words ? colourCode(words) : " "}</div>
}
export const sharedIndent = (lines: string[]) => Math.min(...lines.filter(l => l.trim()).map(l => l.search(/\S/)))

export interface DiffLine { kind: "same" | "add" | "cut"; text: string; line: number }
export interface Hunk { lines: DiffLine[] }

/** Line changes with a little of what's around them. Compares only the middle that differs, so big files stay quick. */
export const diffLines = (before: string, after: string, around = 2): Hunk[] => {
  const a = before.split("\n"), b = after.split("\n")
  let head = 0, tail = 0
  while (head < a.length && head < b.length && a[head] === b[head]) head++
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++
  const A = a.slice(head, a.length - tail), B = b.slice(head, b.length - tail), W = B.length + 1, table = new Uint32Array((A.length + 1) * W)
  if (A.length * B.length < 4e6) for (let i = A.length - 1; i >= 0; i--) for (let j = B.length - 1; j >= 0; j--) table[i * W + j] = A[i] === B[j] ? table[(i + 1) * W + j + 1]! + 1 : Math.max(table[(i + 1) * W + j]!, table[i * W + j + 1]!)
  const all: DiffLine[] = a.slice(0, head).map((text, i) => ({ kind: "same", text, line: i + 1 }))
  let i = 0, j = 0
  while (i < A.length || j < B.length) {
    if (i < A.length && j < B.length && A[i] === B[j]) { all.push({ kind: "same", text: B[j]!, line: head + j + 1 }); i++; j++ }
    else if (i < A.length && (j >= B.length || table[(i + 1) * W + j]! >= table[i * W + j + 1]!)) all.push({ kind: "cut", text: A[i]!, line: head + ++i })
    else all.push({ kind: "add", text: B[j]!, line: head + ++j })
  }
  b.slice(b.length - tail).forEach((text, k) => all.push({ kind: "same", text, line: b.length - tail + k + 1 }))
  const keep = new Set(all.flatMap((l, n) => (l.kind === "same" ? [] : Array.from({ length: around * 2 + 1 }, (_, d) => n - around + d)))), hunks: Hunk[] = []
  let open = false
  all.forEach((l, n) => { if (!keep.has(n)) { open = false; return } if (!open) hunks.push({ lines: [] }); open = true; hunks.at(-1)!.lines.push(l) })
  return hunks
}
