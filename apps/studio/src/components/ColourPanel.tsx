import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react"

import type { Token } from "@splay/protocol"
import { Check, Eyedropper } from "@phosphor-icons/react"

import { fromHsv, parseColour, toHsv, type Hsv } from "../lib/colour"
import { byFamily, shortToken, valueOn } from "../lib/styles"
import { IconButton } from "./Button"
import { Name } from "./Name"
import { TextField } from "./TextField"

export type ColourValue = string | { token: string }
interface ColourPanelProps { value: string; token?: string; tokens?: Token[]; /** Which of the theme's two values to show. */ scheme?: "light" | "dark"; onTry: (v: ColourValue) => void; onPick: (v: ColourValue) => void }

/** The theme's colours first, because a colour that has a name can change everywhere later. Then any colour at all. */
export function ColourPanel({ value, token, tokens = [], scheme = "light", onTry, onPick }: ColourPanelProps) {
  const [hsv, setHsv] = useState<Hsv>(() => toHsv(value)), busy = useRef(false)
  useEffect(() => { if (!busy.current) setHsv(toHsv(value)) }, [value])
  const change = (next: Partial<Hsv>, done: boolean) => { const v = { ...hsv, ...next }; busy.current = !done; setHsv(v); (done ? onPick : onTry)(fromHsv(v)) }
  const pure = `hsl(${hsv.h} 100% 50%)`, solid = fromHsv({ ...hsv, a: 1 })
  const dropper = (window as unknown as { EyeDropper?: new () => { open: () => Promise<{ sRGBHex: string }> } }).EyeDropper

  return (
    <div className="w-[252px]">
      {tokens.length > 0 && (
        <div role="listbox" aria-label="Theme colours" className="max-h-[212px] overflow-y-auto border-b border-line px-3 pb-3" onPointerLeave={() => onTry(token ? { token } : value)}>
          {byFamily(tokens).map(([family, own]) => <div key={family} role="group" aria-label={family || "Colours"}>{family && <div className="sticky top-0 z-1 bg-raise pt-2.5 pb-1.5 text-xs font-semibold text-ink-2">{family}</div>}<div className={`grid grid-cols-4 gap-x-1.5 gap-y-2 ${family ? "" : "pt-3"}`}>{own.map(t => (
            <button key={t.name} role="option" aria-selected={t.name === token} title={t.name} onPointerEnter={() => onTry({ token: t.name })} onClick={() => onPick({ token: t.name })} className="group flex min-w-0 flex-col gap-1 outline-none">
              <span className="relative grid h-8 w-full place-items-center rounded-md shadow-[inset_0_0_0_1px_var(--edge)] group-hover:scale-[1.04] group-focus-visible:outline-2 group-focus-visible:outline-pick transition-transform duration-150" style={{ background: String(valueOn(t, scheme)) }}>
                {t.name === token && <span className="grid size-4 place-items-center rounded-full bg-raise shadow-lift-sm"><Check size={10} weight="bold" /></span>}
              </span>
              <span className="narrow text-center text-xs leading-[13px] text-ink-2 [overflow-wrap:anywhere] group-hover:text-ink"><Name>{shortToken(t.name)}</Name></span>
            </button>
          ))}</div></div>)}
        </div>
      )}
      <div className="flex flex-col gap-3 p-3">
        <Pad2D x={hsv.s} y={1 - hsv.v} label="Shade" onMove={(x, y, done) => change({ s: x, v: 1 - y }, done)} className="h-[132px] rounded-md" style={{ background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, transparent), ${pure}` }} knob={solid} />
        <Pad2D x={hsv.h / 360} label="Hue" onMove={(x, _, done) => change({ h: Math.min(359.9, x * 360) }, done)} className="h-3 rounded-full" style={{ background: "linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)" }} knob={pure} />
        <Pad2D x={hsv.a} label="Opacity" onMove={(x, _, done) => change({ a: x }, done)} className="h-3 rounded-full" style={{ background: `linear-gradient(to right, transparent, ${solid}), repeating-conic-gradient(var(--well-2) 0 25%, var(--raise) 0 50%) 0 0 / 8px 8px` }} knob={fromHsv(hsv)} />
        <div className="flex gap-1.5">
          <TextField label="Hex" value={fromHsv(hsv)} onCommit={v => { const css = /^[0-9a-f]{3,8}$/i.test(v) ? `#${v}` : v; if (parseColour(css)) { setHsv(toHsv(css)); onPick(css.startsWith("#") ? css.toUpperCase() : css) } }} className="flex-1" />
          <span className="flex h-7 w-12 items-center justify-center rounded-md bg-well text-sm text-ink-2">{Math.round(hsv.a * 100)}%</span>
          {dropper && <IconButton label="Pick from the screen" onClick={() => void new dropper().open().then(r => onPick(r.sRGBHex.toUpperCase()), () => {})}><Eyedropper size={15} /></IconButton>}
        </div>
      </div>
    </div>
  )
}

interface Pad2DProps { x: number; y?: number; label: string; knob: string; className: string; style: React.CSSProperties; onMove: (x: number, y: number, done: boolean) => void }

/** A track or a field you drag a point across, by pointer or by arrow keys. */
function Pad2D({ x, y, label, knob, className, style, onMove }: Pad2DProps) {
  const el = useRef<HTMLDivElement>(null)
  const at = (e: { clientX: number; clientY: number }) => { const r = el.current!.getBoundingClientRect(), c = (n: number) => Math.min(1, Math.max(0, n)); return [c((e.clientX - r.left) / r.width), c((e.clientY - r.top) / r.height)] as const }
  const down = (e: ReactPointerEvent) => { e.currentTarget.setPointerCapture(e.pointerId); onMove(...at(e), false) }
  const key = (e: KeyboardEvent) => { const by = e.shiftKey ? 0.1 : 0.01, dx = e.key === "ArrowRight" ? by : e.key === "ArrowLeft" ? -by : 0, dy = e.key === "ArrowDown" ? by : e.key === "ArrowUp" ? -by : 0; if (dx || dy) { e.preventDefault(); e.stopPropagation(); onMove(Math.min(1, Math.max(0, x + (y === undefined ? dx - dy : dx))), Math.min(1, Math.max(0, (y ?? 0) + dy)), true) } }
  return (
    <div ref={el} role="slider" tabIndex={0} aria-label={label} aria-valuenow={Math.round(x * 100)} aria-valuemin={0} aria-valuemax={100} onKeyDown={key} onPointerDown={down} onPointerMove={e => { if (e.buttons & 1) onMove(...at(e), false) }} onPointerUp={e => onMove(...at(e), true)} className={`relative touch-none shadow-[inset_0_0_0_1px_var(--edge)] ${className}`} style={style}>
      <span className="pointer-events-none absolute size-4 -translate-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_oklch(0_0_0/0.35),0_1px_3px_oklch(0_0_0/0.4)]" style={{ left: `clamp(8px, ${x * 100}%, calc(100% - 8px))`, top: y === undefined ? "50%" : `${y * 100}%`, background: knob }} />
    </div>
  )
}
