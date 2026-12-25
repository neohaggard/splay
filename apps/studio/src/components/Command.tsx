import { useState } from "react"

import { Check, Copy } from "@phosphor-icons/react"

/** Something to run in a terminal. One press copies it. */
export function Command({ children, className = "" }: { children: string; className?: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button aria-label={`Copy ${children}`} onClick={() => { void navigator.clipboard.writeText(children); setCopied(true) }} className={`tap flex h-9 w-full items-center justify-between gap-3 rounded-md bg-well px-3 hover:bg-well-2 ${className}`}>
      <span className="code truncate">{children}</span>{copied ? <Check size={15} className="shrink-0 text-good" /> : <Copy size={15} className="shrink-0 text-ink-2" />}
    </button>
  )
}
