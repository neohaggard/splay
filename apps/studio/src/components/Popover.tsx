import type { ReactElement, ReactNode } from "react"

import { Popover as Base } from "@base-ui/react/popover"

interface PopoverProps { trigger: ReactElement; title: string; side?: "left" | "right" | "bottom" | "top"; align?: "start" | "center" | "end"; onOpenChange?: (open: boolean) => void; children: ReactNode }

export function Popover({ trigger, title, side = "left", align = "start", onOpenChange, children }: PopoverProps) {
  return (
    <Base.Root onOpenChange={onOpenChange}>
      <Base.Trigger render={trigger} />
      <Base.Portal>
        <Base.Positioner side={side} align={align} sideOffset={10} collisionPadding={10} className="z-50">
          <Base.Popup className="afloat pop rounded-xl bg-raise text-ink shadow-lift outline-none" aria-label={title}>{children}</Base.Popup>
        </Base.Positioner>
      </Base.Portal>
    </Base.Root>
  )
}
