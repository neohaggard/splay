import { useEffect, useRef, type ReactNode } from "react"

import type { Rect } from "@splay/protocol"

import { camera, type View } from "./camera"

interface BesideProps { /** The screen it belongs to. */ at: Rect; /** How far down that screen, in the screen's own points. */ y: number; width: number; label: string; className?: string; onEscape: () => void; children: ReactNode }

const MARGIN = 16, GAP = 16, /** The names above a screen. */ LABELS = 64, SMALLEST = 0.2
const between = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(n, hi))

/**
 * A card next to a screen, level with what it's about, so it never covers the thing it is changing. When there is no room, the
 * canvas moves and zooms out until the whole screen and the card fit, and goes back when the card closes. Someone who moves the
 * canvas meanwhile keeps their own view.
 */
export function Beside({ at, y, width, label, className = "", onEscape, children }: BesideProps) {
  const box = useRef<HTMLDivElement>(null), home = useRef<View>(null), mine = useRef<View>(null)
  const top = Math.min(Math.max(0, y), at.height * 0.55), now = useRef({ at, top })
  now.current = { at, top }
  const settle = useRef(() => {
    const el = box.current, { at, top } = now.current, b = camera.box
    if (!el) return
    const left = camera.inset.left + MARGIN, right = b.width - camera.inset.right - MARGIN, foot = b.height - MARGIN
    const card = { width: el.offsetWidth, height: el.offsetHeight }, moved = !!mine.current && camera.goal !== mine.current
    if (moved || !home.current) home.current = camera.goal
    const from = home.current, x = from.x + at.x * from.z, y = from.y + at.y * from.z
    const wasWhole = x >= left - MARGIN && y >= 0 && x + at.width * from.z <= right + MARGIN && y + at.height * from.z <= b.height
    const fit = Math.min(from.z, (right - left - GAP - card.width) / at.width, (foot - MARGIN - LABELS) / at.height), all = wasWhole && fit >= SMALLEST, z = all ? fit : from.z
    const last = right - card.width - GAP - at.width * z, nextX = x + (at.width * (from.z - z)) / 2, nextY = y + (at.height * (from.z - z)) / 2
    const to = { x: all ? between(nextX, left, last) : Math.min(nextX, last), y: all ? between(nextY, MARGIN + LABELS, foot - at.height * z) : nextY }
    // The card slides up beside its screen before it would run off the bottom
    const cardY = to.y + top * z
    el.style.top = `${between(cardY, MARGIN, Math.max(MARGIN, foot - card.height)) - cardY}px`
    const view = { z, x: to.x - at.x * z, y: to.y - at.y * z }, goal = camera.goal
    if (Math.abs(view.x - goal.x) > 1 || Math.abs(view.y - goal.y) > 1 || Math.abs(view.z - goal.z) > 0.002) camera.fly(view, 300)
    mine.current = camera.goal
  }).current
  useEffect(() => {
    const el = box.current
    if (!el) return
    const watch = new ResizeObserver(settle)
    watch.observe(el)
    return () => {
      watch.disconnect()
      if (home.current && mine.current && home.current !== mine.current && camera.goal === mine.current) camera.fly(home.current, 300)
      home.current = mine.current = null
    }
  }, [settle])
  useEffect(() => { if (mine.current) settle() }, [top, settle])
  return (
    <div className="absolute z-10 size-0" style={{ left: at.x + at.width, top: at.y + top, transform: "scale(calc(1 / var(--z)))" }}>
      <div ref={box} data-solid data-scrolls role="dialog" aria-label={label} className={`afloat absolute top-0 left-4 animate-[rise_170ms_var(--ease-out)] rounded-xl bg-raise shadow-lift ${className}`} style={{ width: Math.min(width, /* Never under a panel */ camera.box.width - camera.inset.left - camera.inset.right - 32) }} onKeyDown={e => { if (e.key === "Escape") { e.stopPropagation(); onEscape() } }}>{children}</div>
    </div>
  )
}
