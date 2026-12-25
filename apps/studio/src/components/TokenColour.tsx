import { useEffect, useState, type ReactElement } from "react"

import type { Token } from "@splay/protocol"

import { shortToken, valueOn } from "../lib/styles"
import { drawnIn } from "../state/drawn"
import { commitToken, endPreview, previewToken } from "../state/edit"
import { ColourPanel } from "./ColourPanel"
import { Popover } from "./Popover"

/** Says how much of the canvas follows, counted from what is really drawn: the same things that light up. */
function Reach({ token }: { token: Token }) {
  const [on, setOn] = useState<{ lit: number; screens: number; hidden: number }>()
  useEffect(() => { let here = true; void drawnIn(token).then(({ places }) => { if (here) { const lit = places.filter(p => p.inSight); setOn({ lit: lit.length, screens: new Set(lit.map(p => p.board)).size, hidden: places.length - lit.length }) } }); return () => { here = false } }, [token])
  return <p className="min-h-4 text-xs text-ink-2" data-reach>{!on ? "" : on.lit ? `Changes ${on.lit === 1 ? "one place" : `${on.lit} places`} on ${on.screens === 1 ? "one screen" : `${on.screens} screens`}${on.hidden ? `, ${on.hidden} more out of sight` : ""}` : on.hidden ? `Changes ${on.hidden === 1 ? "one place" : `${on.hidden} places`}, out of sight now` : token.uses ? "Not on a screen now" : "Used through your data"}</p>
}

/** Opens a theme colour beside whatever shows it. Every place follows while you choose. */
export function TokenColour({ token, mode: seen = "light", side = "right", children }: { token: Token; mode?: "light" | "dark"; side?: "left" | "right"; children: ReactElement }) {
  // A colour with no dark value of its own is the same one in both
  const mode = token.dark === undefined ? "light" : seen, value = String(valueOn(token, mode))
  return (
    <Popover title={token.name} side={side} trigger={children} onOpenChange={open => { if (!open) endPreview() }}>
      <div className="w-[252px] px-3 pt-3"><b className="wide text-base font-bold">{shortToken(token.name)}</b><Reach token={token} /></div>
      <ColourPanel value={value} onTry={v => { if (typeof v === "string") void previewToken(token, v, mode) }} onPick={v => { if (typeof v === "string") void commitToken(token.name, v, mode) }} />
    </Popover>
  )
}
