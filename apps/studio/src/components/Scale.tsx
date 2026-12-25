import { useRef, useState } from "react"

import type { Token } from "@splay/protocol"

import { cx } from "../lib/cx"
import { shortToken } from "../lib/styles"
import { TextField } from "./TextField"

export type ScaleValue = number | { token: string }
interface ScaleProps { label: string; value?: number; /** What it measures when the code doesn’t say. */ drawn?: number; token?: string; stops: Token[]; min?: number; /** Used past the last stop, or when the theme has none. */ max: number; disabled?: boolean; onTry: (v: ScaleValue) => void; onPick: (v: ScaleValue) => void }

/**
 * A size you slide along the theme's own steps. The steps sit evenly apart whatever their numbers are, so the ones the app
 * already uses are the easiest to hit; the space between them is still there with ⌘ held.
 */
export function Scale({ label, value, drawn, token, stops, min = 0, max, disabled, onTry, onPick }: ScaleProps) {
  const track = useRef<HTMLDivElement>(null), [live, setLive] = useState<{ n: number; token?: string } | null>(null)
  const marks = [min, ...stops.map(s => Number(s.value)).filter(n => n > min)], ends = marks.length > 1 ? marks : [min, max], last = ends.length - 1
  const place = (n: number) => { if (n >= ends[last]!) return 1; const i = Math.max(0, ends.findIndex((m, j) => n >= m && n < (ends[j + 1] ?? Infinity))); return (i + (n - ends[i]!) / (ends[i + 1]! - ends[i]!)) / last }
  const valueAt = (p: number) => { const x = Math.min(last - 1e-6, Math.max(0, p * last)), i = Math.floor(x); return Math.round(ends[i]! + (ends[i + 1]! - ends[i]!) * (x - i)) }
  const now = live?.n ?? value, from = now ?? drawn ?? min, on = live ? live.token : token, name = stops.find(s => s.name === on)
  const at = (e: React.PointerEvent) => {
    const r = track.current!.getBoundingClientRect(), p = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), i = Math.round(p * last), stop = stops.find(s => Number(s.value) === ends[i])
    return e.metaKey || e.ctrlKey || !stops.length ? { n: valueAt(p) } : { n: ends[i]!, token: stop?.name }
  }
  const out = (v: { n: number; token?: string }): ScaleValue => (v.token ? { token: v.token } : v.n)
  const step = (by: number) => { const i = ends.findLastIndex(m => m <= (now ?? min)), n = Math.min(last, Math.max(0, by < 0 && ends[i] !== now ? i : i + by)); onPick(out({ n: ends[n]!, token: stops.find(s => Number(s.value) === ends[n])?.name })) }

  return (
    <div className={cx("flex items-center gap-2.5", disabled && "pointer-events-none opacity-60")}>
      <div ref={track} role="slider" tabIndex={disabled ? -1 : 0} aria-label={label} aria-valuemin={min} aria-valuemax={ends[last]} aria-valuenow={now ?? min} aria-valuetext={name ? `${now}, ${shortToken(name.name)}` : String(now ?? "not set")} className="group relative h-7 flex-1 touch-none rounded-sm outline-offset-2"
        onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); const v = at(e); setLive(v); onTry(out(v)) }} onPointerMove={e => { if (!live) return; const v = at(e); if (v.n !== live.n) { setLive(v); onTry(out(v)) } }} onPointerUp={() => { if (live) { onPick(out(live)); setLive(null) } }}
        onKeyDown={e => { const by = e.key === "ArrowRight" || e.key === "ArrowUp" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowDown" ? -1 : 0; if (!by) return; e.preventDefault(); e.stopPropagation(); if (e.shiftKey) onPick(Math.max(min, from + by)); else step(by) }}>
        <span className="absolute inset-x-0 top-1/2 h-px bg-line-2" />
        {ends.map((m, i) => <span key={m} className={cx("absolute top-1/2 h-[7px] w-px -translate-1/2 transition-[height,background-color] duration-150 group-hover:h-[11px]", now !== undefined && m <= now ? "bg-ink" : "bg-line-2")} style={{ left: `${(i / last) * 100}%` }} />)}
        {now === undefined && drawn !== undefined && <span className="absolute top-1/2 h-4 w-[7px] -translate-1/2 rounded-[2.5px] bg-sheet shadow-[0_0_0_1.5px_var(--line-2)]" style={{ left: `${place(drawn) * 100}%` }} />}
        {now !== undefined && <><span className="absolute top-1/2 left-0 h-[2.5px] -translate-y-1/2 rounded-full bg-ink" style={{ width: `${place(now) * 100}%` }} /><span className={cx("absolute top-1/2 h-4 w-[7px] -translate-1/2 rounded-[2.5px] bg-raise shadow-[0_0_0_1.5px_var(--ink)] transition-[left,height] duration-100 group-active:h-5", !on && now !== min && stops.length > 0 && "rotate-[8deg]")} style={{ left: `${place(now) * 100}%` }} /></>}
      </div>
      <TextField label={label} value={now === undefined ? "" : String(now)} placeholder={drawn === undefined ? "–" : String(drawn)} suffix={name && shortToken(name.name)} disabled={disabled} className="w-[72px]" number={{ min, onTry: n => onTry(n) }} onCommit={v => { const n = parseFloat(v); if (Number.isFinite(n)) onPick(out({ n, token: stops.find(s => Number(s.value) === n)?.name })) }} />
    </div>
  )
}
