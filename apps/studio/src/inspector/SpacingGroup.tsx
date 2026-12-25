import { useEffect, useState, type ReactNode } from "react"

import type { ElementInfo } from "@splay/protocol"
import { LinkBreak, LinkSimple } from "@phosphor-icons/react"

import { IconButton } from "../components/Button"
import { Scale } from "../components/Scale"
import { cx } from "../lib/cx"
import { num, sideEntry, sidePropFor, SIDES, sidesOf, stops, type Side } from "../lib/styles"
import { commit, preview, type Changes } from "../state/edit"
import { useStudio, useTokens } from "../state/store"
import { Group, Locked, Where } from "./Row"

type Kind = "padding" | "margin"
const AT: Record<Side, string> = { Top: "top-0 inset-x-0 h-[23px]", Bottom: "bottom-0 inset-x-0 h-[23px]", Left: "left-0 inset-y-0 w-9", Right: "right-0 inset-y-0 w-9" }

/** The space inside and around, drawn as the box it makes. Sides the code sets together light up and move together. */
export function SpacingGroup({ info }: { info: ElementInfo }) {
  const tokens = useTokens(), computed = useStudio(s => s.computed), [kind, setKind] = useState<Kind>("padding"), [side, setSide] = useState<Side>("Top"), [alone, setAlone] = useState(false)
  useEffect(() => { setAlone(false) }, [info.ref.file, info.ref.index])
  // What the code says when that's a number, otherwise what the screen measures: a safe area, or a component's own padding.
  const shown = (k: Kind, s: Side) => num(sideEntry(info, k, s), Math.round(Number(computed[`${k}${s}`]) || 0))
  const declared = sideEntry(info, kind, side), prop = alone ? `${kind}${side}` : sidePropFor(info, kind, side), linked = sidesOf(kind, prop), value = shown(kind, side), change = (v: Changes[string]): Changes => ({ [prop]: v })
  const choose = (k: Kind, s: Side) => { setAlone(kind === k && side === s && !alone && linked.length > 1); setKind(k); setSide(s) }
  const link = () => {
    if (alone || linked.length > 1) return setAlone(a => !a)
    const single = SIDES.map(s => `${kind}${s}`).filter(p => info.styles.some(x => x.prop === p))
    void commit({ ...Object.fromEntries(single.map(p => [p, null])), [kind]: declared?.token ? { token: declared.token } : value })
  }
  const ring = (k: Kind, children: ReactNode) => (
    <div className={cx("relative rounded-md px-9 py-[23px]", k === "margin" ? "h-[116px] border border-dashed border-line-2" : "h-full bg-well")}>
      {SIDES.map(s => {
        const e = sideEntry(info, k, s), on = kind === k && linked.includes(s)
        return (
          <button key={s} aria-label={`${k} ${s.toLowerCase()}, ${shown(k, s)}`} aria-pressed={on} onClick={() => choose(k, s)} className={cx("absolute grid place-items-center", AT[s])}>
            <span className={cx("tap grid h-[17px] min-w-6 place-items-center rounded-sm px-1 text-xs font-semibold", on ? "bg-pick-soft text-pick-ink" : e ? "text-ink hover:bg-well-2" : "text-ink-3 hover:bg-well-2")}>{shown(k, s)}</span>
          </button>
        )
      })}
      {children}
    </div>
  )
  const name = linked.length === 4 ? "All sides" : linked.length === 2 ? (linked.includes("Top") ? "Top, bottom" : "Left, right") : side
  return (
    <Group title="Spacing" action={<IconButton label={linked.length > 1 ? "Change this side alone" : "Change the sides together"} on={alone} className="size-6" onClick={link}>{linked.length > 1 ? <LinkSimple size={14} /> : <LinkBreak size={14} />}</IconButton>}>
      {ring("margin", ring("padding", <div className="grid h-full place-items-center rounded-sm bg-lifted text-xs text-ink-2 shadow-lift-sm">{kind === "padding" ? "inside" : "around"}</div>))}
      {declared && !declared.editable ? <Locked label={name} entry={declared} /> : <div className="group/row grid grid-cols-[64px_1fr_18px] items-center gap-x-1.5">
        <span className="text-sm">{name}</span>
        <Scale label={`${kind}, ${linked.join(" and ").toLowerCase()}`} value={value} token={declared?.token} stops={stops(tokens, "space")} max={64} onTry={v => preview(change(v))} onPick={v => void commit(change(v))} />
        {declared && <Where info={info} entry={declared} />}
      </div>}
    </Group>
  )
}
