import { useEffect, useRef, useState } from "react"

import type { Rect } from "@splay/protocol"

import { commitText, tryText } from "../state/edit"
import { frames } from "../state/frames"
import type { Level } from "../state/levels"
import { get, set } from "../state/store"

/** Some typefaces have a box far taller than their letters, and a caret that tall runs into the next line. */
const toLetters = (r: Rect, size: number): Rect => { const height = size ? Math.min(r.height, size * 1.12) : r.height; return { ...r, y: r.y + (r.height - height) / 2, height } }

/**
 * Typing on a screen. An unseen field takes the keys while the app itself draws the words, so they wrap and look exactly
 * as they will. The screen says where the caret goes, and it's drawn here.
 */
export function TypeHere({ board, level, value }: { board: string; level: Level; value: string }) {
  const field = useRef<HTMLTextAreaElement>(null), left = useRef(false), [began] = useState(value), [lines, setLines] = useState<Rect[]>([]), [beat, setBeat] = useState(0)
  const say = (text: string | null) => tryText(level, get().info, text)
  const measure = async () => { const f = field.current; if (!f) return; const rects = (await frames.get(board)?.caret(level.key, f.selectionStart, f.selectionEnd)) ?? [], size = parseFloat(String(get().computed.fontSize)); setLines(rects.map(r => toLetters(r, size))); setBeat(b => b + 1) }

  useEffect(() => {
    field.current!.focus({ preventScroll: true })
    field.current!.select()
    void measure()
    const moved = () => { if (document.activeElement === field.current) void measure() }
    document.addEventListener("selectionchange", moved)
    return () => document.removeEventListener("selectionchange", moved)
    // The element being typed into never changes while this is up.
  }, [])

  const leave = (keep: boolean) => {
    if (left.current) return
    left.current = true
    const text = field.current?.value ?? began
    // Kept words stay on screen until the saved file redraws them, so they never jump back for a moment.
    // Compared with the words it began with: they may be newer in the file by now, and then these are the old ones.
    if (keep && text !== began) commitText(text); else say(null)
    set({ editingText: false })
  }
  return (
    <>
      {lines.map((r, i) => <div key={r.width ? i : `caret${beat}`} className={r.width ? "absolute bg-pick/30" : "absolute animate-[blink_1060ms_infinite] bg-pick"} style={{ left: r.x - level.rect.x, top: r.y - level.rect.y, width: r.width || "calc(2 * var(--u))", height: r.height }} />)}
      <textarea ref={field} defaultValue={began} aria-label="Words on the screen" spellCheck={false} rows={1} className="pointer-events-none absolute top-0 left-0 size-px resize-none overflow-hidden opacity-0" onChange={e => { say(e.target.value); void measure() }} onBlur={() => leave(true)}
        onKeyDown={e => { e.stopPropagation(); if (e.key === "Escape") leave(false); if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); leave(true) } }} />
      <div className="steady absolute top-full left-0" style={{ transformOrigin: "0 0" }}><div className="readout mt-[9px]">Enter keeps it, Esc doesn’t</div></div>
    </>
  )
}
