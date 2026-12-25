import { useEffect, useRef, useState, type ReactNode } from "react"

import { cx } from "../lib/cx"

interface TextFieldProps { label: string; value: string; placeholder?: string; prefix?: ReactNode; suffix?: ReactNode; disabled?: boolean; className?: string; /** Change with the arrow keys and by dragging the prefix. */ number?: { min?: number; max?: number; step?: number; onTry: (n: number) => void }; onCommit: (value: string) => void }

/** One value you can type. Enter or leaving keeps it, Escape puts the old one back. */
export function TextField({ label, value, placeholder, prefix, suffix, disabled, className, number, onCommit }: TextFieldProps) {
  const [draft, setDraft] = useState<string | null>(null), dropped = useRef(false)
  useEffect(() => setDraft(null), [value])
  const limit = (n: number) => Math.round(Math.min(number?.max ?? 1e5, Math.max(number?.min ?? -1e5, n)) * 100) / 100
  // A typed number keeps to the same limits as a dragged one, and what isn't a number changes nothing
  const kept = (typed: string) => { const n = parseFloat(typed); return !number || typed.endsWith("%") ? typed : Number.isFinite(n) ? String(limit(n)) : value }
  const keep = () => {
    if (draft !== null && !dropped.current) { const typed = kept(draft.trim()); if (typed !== value) onCommit(typed); else if (number && draft !== value) number.onTry(parseFloat(value) || 0) }
    dropped.current = false
    setDraft(null)
  }
  const nudge = (by: number) => { const n = limit((parseFloat(draft ?? value) || 0) + by * (number?.step ?? 1)); setDraft(String(n)); number?.onTry(n) }

  const scrub = (e: React.PointerEvent<HTMLElement>) => {
    if (!number || disabled) return
    e.preventDefault()
    const el = e.currentTarget, from = parseFloat(value) || 0, x = e.clientX
    let n = from
    el.setPointerCapture(e.pointerId)
    const move = (m: PointerEvent) => { n = limit(from + Math.round((m.clientX - x) / 2) * (number.step ?? 1) * (m.shiftKey ? 10 : 1)); setDraft(String(n)); number.onTry(n) }
    el.addEventListener("pointermove", move)
    el.addEventListener("lostpointercapture", () => { el.removeEventListener("pointermove", move); setDraft(null); if (n !== from) onCommit(String(n)) }, { once: true })
  }

  return (
    <label className={cx("tap flex h-7 min-w-0 items-center gap-1 rounded-md bg-well px-2 focus-within:bg-raise focus-within:shadow-[0_0_0_1.5px_var(--pick)] hover:not-focus-within:bg-well-2", disabled && "opacity-60", className)}>
      {prefix && <span onPointerDown={scrub} className={cx("-ml-0.5 grid h-full min-w-4 place-items-center text-ink-3", number && "cursor-ew-resize")}>{prefix}</span>}
      <input aria-label={label} value={draft ?? value} placeholder={placeholder} disabled={disabled} spellCheck={false} autoComplete="off" size={4} onFocus={e => e.target.select()} onChange={e => { setDraft(e.target.value); const n = parseFloat(e.target.value); if (number && Number.isFinite(n)) number.onTry(limit(n)) }} onBlur={keep}
        onKeyDown={e => {
          if (e.key === "Enter") e.currentTarget.blur()
          if (e.key === "Escape") { e.stopPropagation(); dropped.current = true; if (number && draft !== null) number.onTry(parseFloat(value) || 0); e.currentTarget.blur() }
          if (number && (e.key === "ArrowUp" || e.key === "ArrowDown")) { e.preventDefault(); nudge((e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 10 : 1)) }
        }} className="w-full min-w-[3.2ch] flex-1 bg-transparent text-sm font-semibold outline-none num" />
      {suffix && <span className="narrow shrink truncate text-xs text-ink-3">{suffix}</span>}
    </label>
  )
}
