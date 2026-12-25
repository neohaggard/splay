import type { ReactNode } from "react"

import type { ElementInfo, StyleEntry } from "@splay/protocol"
import { ArrowUUpLeft, Eye, LockSimple } from "@phosphor-icons/react"

import { Fan } from "../components/Fan"
import { Words } from "../components/HowTo"
import { Menu, MenuItem, MenuLabel, MenuRule } from "../components/Menu"
import { From } from "./From"
import { cx } from "../lib/cx"
import { entry } from "../lib/styles"
import { commit, scopeOf, setScope, showPlaces } from "../state/edit"
import { useStudio } from "../state/store"

export function Group({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="border-t border-line px-3.5 pt-3 pb-3.5" aria-label={title}>
      <div className="mb-2 flex h-6 items-center justify-between"><h3 className="text-sm font-bold">{title}</h3>{action}</div>
      <div className="flex flex-col gap-2">{children}</div>
    </section>
  )
}

/** A property: its name, its control, and where its value is written. */
export function Row({ label, prop, children, tall }: { label: string; prop?: string; children: ReactNode; tall?: boolean }) {
  const info = useStudio(s => s.info), e = prop ? entry(info, prop) : undefined
  if (e && !e.editable) return <Locked label={label} entry={e} />
  return (
    <div className={cx("group/row grid grid-cols-[64px_1fr_18px] gap-x-1.5", tall ? "items-start" : "items-center")}>
      <span className={cx("truncate text-sm", tall && "pt-1.5", e ? "text-ink" : "text-ink-3")}>{label}</span>
      <div className="min-w-0">{children}</div>
      <span className={tall ? "pt-1" : ""}>{e && info && <Where info={info} entry={e} />}</span>
    </div>
  )
}

/** Says plainly why there is no control here. */
export function Locked({ label, entry: e }: { label: string; entry: StyleEntry }) {
  return (
    <div className="grid grid-cols-[64px_1fr] gap-x-1.5">
      <span className="pt-1.5 text-sm">{label}</span>
      <div className="min-w-0 rounded-md bg-well px-2 py-1.5" data-locked={e.prop}>
        <div className="flex items-center gap-1.5"><LockSimple size={13} className="shrink-0 text-ink-2" /><span className="code truncate" title={e.raw}>{e.raw}</span></div>
        <p className="mt-1 text-xs text-ink-2"><Words>{e.reason ?? ""}</Words></p>
        {e.from && <From origin={e.from} className="mt-1" />}
      </div>
    </div>
  )
}

/** One sheet: written for this element alone. A fan: written once, used in that many places. */
export function Where({ info, entry: e }: { info: ElementInfo; entry: StyleEntry }) {
  const shared = e.sharedBy > 1, scope = scopeOf(info, e.sheet), name = e.from?.label ?? e.sheet ?? (e.origin === "class" ? "className" : "this element’s own style")
  useStudio(s => s.scopes)
  return (
    <Menu align="end" trigger={
      <button aria-label={shared ? `Shared by ${e.sharedBy} elements, in ${name}` : e.from ? e.from.label : `Written in ${name}`} title={e.from ? e.from.label : shared ? `${name}, used by ${e.sharedBy} elements` : `Written in ${name}`} onPointerEnter={() => shared && void showPlaces(info, e.prop)} onPointerLeave={() => void showPlaces(null)}
        className={cx("tap grid size-[18px] place-items-center rounded-sm data-[popup-open]:text-ink data-[popup-open]:opacity-100", shared ? "text-ink-2 hover:text-ink" : "text-ink-3 opacity-0 group-hover/row:opacity-100 hover:text-ink focus-visible:opacity-100")}><Fan count={shared ? e.sharedBy : 1} open={shared && scope !== "one"} size={15} /></button>
    }>
      <MenuLabel>{shared ? <><b className="font-semibold text-ink">{name}</b> is used by {e.sharedBy} elements</> : e.from ? <From origin={e.from} /> : <>Written in <b className="font-semibold text-ink">{name}</b></>}</MenuLabel>
      <div className="code max-w-60 truncate px-2 pb-1.5 text-ink-2">{e.prop}: {e.raw}</div>
      <MenuRule />
      {shared && e.sheet && <>
        <MenuItem icon={<Fan count={3} open size={15} />} checked={scope === "shared"} onClick={() => setScope(info, e.sheet!, "shared")}>Change all {e.sharedBy} together</MenuItem>
        <MenuItem icon={<Fan count={1} size={15} />} checked={scope === "one"} onClick={() => setScope(info, e.sheet!, "one")}>Change just this one</MenuItem>
        <MenuItem icon={<Eye size={15} />} onClick={() => void showPlaces(info, e.prop)}>Show all {e.sharedBy} on the canvas</MenuItem>
        <MenuRule />
      </>}
      <MenuItem icon={<ArrowUUpLeft size={15} />} onClick={() => void commit({ [e.prop]: null })}>Remove this value</MenuItem>
    </Menu>
  )
}
