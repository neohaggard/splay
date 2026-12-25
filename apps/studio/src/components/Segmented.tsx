import type { ReactNode } from "react"

import { Toggle } from "@base-ui/react/toggle"
import { ToggleGroup } from "@base-ui/react/toggle-group"

import { cx } from "../lib/cx"
import { Tip } from "./Tip"

export interface Choice<T extends string> { value: T; label: string; icon?: ReactNode; keys?: string }

interface SegmentedProps<T extends string> { label: string; value?: T; choices: Choice<T>[]; onChange: (value: T) => void; onHover?: (value: T | null) => void; /** Show words, not only icons. */ words?: boolean; className?: string }

/** A few choices side by side. The one that's on is a sheet lifted out of the well. */
export function Segmented<T extends string>({ label, value, choices, onChange, onHover, words, className }: SegmentedProps<T>) {
  return (
    <ToggleGroup aria-label={label} value={value ? [value] : []} onValueChange={v => { const next = v.at(-1) as T | undefined; if (next && next !== value) onChange(next) }} className={cx("flex h-7 items-stretch rounded-md bg-well p-0.5", className)}>
      {choices.map(c => {
        const button = (
          <Toggle key={c.value} value={c.value} aria-label={c.label} onPointerEnter={() => onHover?.(c.value)} onPointerLeave={() => onHover?.(null)}
            className={cx("tap flex min-w-6 items-center justify-center gap-1.5 rounded-sm text-sm font-semibold whitespace-nowrap text-ink-3 hover:text-ink data-[pressed]:bg-lifted data-[pressed]:text-ink data-[pressed]:shadow-lift-sm", words ? "flex-auto px-2.5" : "flex-1 px-1.5")}>{c.icon}{words && c.label}</Toggle>
        )
        return words ? button : <Tip key={c.value} label={c.label} keys={c.keys}>{button}</Tip>
      })}
    </ToggleGroup>
  )
}
