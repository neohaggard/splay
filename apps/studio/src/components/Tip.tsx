import type { ReactElement, ReactNode } from "react"

import { Tooltip } from "@base-ui/react/tooltip"

import { Keys } from "./Keys"

/** Names a control on hover, with its shortcut. */
export function Tip({ label, keys, side = "bottom", children }: { label: ReactNode; keys?: string; side?: "top" | "bottom" | "left" | "right"; children: ReactElement }) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger render={children} />
      <Tooltip.Portal>
        <Tooltip.Positioner side={side} sideOffset={7} className="z-[60]">
          <Tooltip.Popup className="pop flex max-w-64 items-center gap-2 rounded-md bg-ink px-2 py-1 text-xs font-medium text-sheet shadow-lift-sm">{label}{keys && <Keys keys={keys} onDark />}</Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  )
}
