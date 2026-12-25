import type { ComponentProps, ReactNode } from "react"

import { cx } from "../lib/cx"
import { Tip } from "./Tip"

interface ButtonProps extends ComponentProps<"button"> { look?: "solid" | "plain" | "quiet"; size?: "md" | "lg" }

const LOOKS = {
  solid: "bg-ink text-sheet hover:bg-ink-2",
  plain: "bg-well text-ink hover:bg-well-2",
  quiet: "text-ink-2 hover:bg-well hover:text-ink",
}

export function Button({ look = "plain", size = "md", className, ...rest }: ButtonProps) {
  return <button type="button" {...rest} className={cx("tap inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md font-semibold whitespace-nowrap active:translate-y-px disabled:pointer-events-none disabled:opacity-45", size === "lg" ? "h-10 px-4 text-base" : "h-7 px-2.5 text-sm", LOOKS[look], className)} />
}

interface IconButtonProps extends ComponentProps<"button"> { label: string; keys?: string; on?: boolean; side?: "top" | "bottom" | "left" | "right"; children: ReactNode }

export function IconButton({ label, keys, on, side, className, children, ...rest }: IconButtonProps) {
  return (
    <Tip label={label} keys={keys} side={side}>
      <button type="button" aria-label={label} aria-pressed={on} {...rest} className={cx("tap grid size-7 shrink-0 place-items-center rounded-md active:translate-y-px disabled:pointer-events-none disabled:opacity-35", on ? "bg-well-2 text-ink" : "text-ink-2 hover:bg-well hover:text-ink", className)}>{children}</button>
    </Tip>
  )
}
