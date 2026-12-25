import { cx } from "../lib/cx"

interface FanProps {
  /** How many things this one thing is. Drawn as sheets, up to five. */
  count: number
  size?: number
  /** Dealt out rather than stacked. */
  open?: boolean
  /** Fan colour of the front sheet; plain ink when left out. */
  hue?: number
  /** Gives every sheet its own fan colour, for the logo. */
  colours?: boolean
  className?: string
}

const MAX = 5

/**
 * Splay's one material: sheets spread from a single point. It always means "one thing, many places", so a count of 1 is
 * a lone sheet and nothing else in the interface may use the shape.
 */
export function Fan({ count, size = 16, open = false, hue, colours = false, className }: FanProps) {
  const n = Math.max(1, Math.min(count, MAX)), step = n === 1 ? 0 : open ? 64 / (n - 1) : 7, middle = (n - 1) / 2
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" className={cx("shrink-0 overflow-visible", className)} aria-hidden>
      {Array.from({ length: n }, (_, i) => {
        const front = i === n - 1, fill = colours ? `var(--fan-${i % 6})` : front && hue !== undefined ? `var(--fan-${hue})` : "var(--fan-paper, var(--sheet))"
        return (
          <rect key={i} x="6" y="3.5" width="8" height="12" rx="1.8" fill={fill} stroke="currentColor" strokeWidth={size < 24 ? 1.25 : 0.9} strokeOpacity={front ? 1 : 0.62}
            style={{ transformOrigin: "10px 18.5px", transform: `rotate(${(i - middle) * step}deg)`, transition: "transform 260ms var(--ease-out), fill 160ms" }} />
        )
      })}
    </svg>
  )
}
