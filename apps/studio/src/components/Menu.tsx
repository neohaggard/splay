import type { ReactElement, ReactNode } from "react"

import { Menu as Base } from "@base-ui/react/menu"
import { Check } from "@phosphor-icons/react"

import { cx } from "../lib/cx"
import { Keys } from "./Keys"

export const popupClass = "afloat pop max-h-[var(--available-height)] min-w-48 overflow-y-auto rounded-lg bg-raise p-1 text-ink shadow-lift outline-none"
export const itemClass = "flex h-7 w-full cursor-default items-center gap-2 rounded-md px-2 text-sm font-medium outline-none select-none data-[disabled]:opacity-45 data-[highlighted]:bg-well"

export function Menu({ trigger, children, side = "bottom", align = "start" }: { trigger: ReactElement; children: ReactNode; side?: "top" | "bottom" | "left" | "right"; align?: "start" | "center" | "end" }) {
  return (
    <Base.Root>
      <Base.Trigger render={trigger} />
      <Base.Portal><Base.Positioner side={side} align={align} sideOffset={5} className="z-50"><Base.Popup className={popupClass}>{children}</Base.Popup></Base.Positioner></Base.Portal>
    </Base.Root>
  )
}

interface ItemProps { icon: ReactNode; keys?: string; checked?: boolean; danger?: boolean; disabled?: boolean; note?: ReactNode; onClick: () => void; children: ReactNode }

export function MenuItem({ icon, keys, checked, danger, note, children, ...rest }: ItemProps) {
  return (
    <Base.Item {...rest} className={cx(itemClass, danger && "text-bad")}>
      <span className={cx("grid w-4 place-items-center", !danger && "text-ink-2")}>{icon}</span>
      <span className="flex-1 truncate">{children}</span>
      {note && <span className="text-xs text-ink-3">{note}</span>}
      {checked && <Check size={13} weight="bold" className="text-pick-ink" />}
      {keys && <Keys keys={keys} />}
    </Base.Item>
  )
}

export const MenuRule = () => <Base.Separator className="mx-2 my-1 h-px bg-line" />
export function MenuLabel({ children }: { children: ReactNode }) { return <div className="px-2 pt-1.5 pb-1 text-xs text-ink-3">{children}</div> }
