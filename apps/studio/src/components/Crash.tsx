import { Component, type ReactNode } from "react"

import { WarningCircle } from "@phosphor-icons/react"

import { Button } from "./Button"

/** The last resort. Without it a mistake of ours in one corner would leave an empty page. */
export class Crash extends Component<{ children: ReactNode }, { message?: string }> {
  override state: { message?: string } = {}
  static getDerivedStateFromError(error: unknown) { return { message: error instanceof Error ? error.message : String(error) } }

  override render() {
    const { message } = this.state
    if (message === undefined) return this.props.children
    return (
      <main role="alert" className="grid h-full place-content-center justify-items-start gap-3 bg-desk p-6">
        <WarningCircle size={30} className="text-bad" />
        <h1 className="text-xl font-bold">Splay ran into a problem</h1>
        <p className="max-w-[44ch] text-lg text-ink-2">Every change you made is saved in your files. Load the page again to carry on.</p>
        <p className="code max-w-[60ch] text-ink-2 select-text [overflow-wrap:anywhere]">{message}</p>
        <Button look="solid" size="lg" onClick={() => location.reload()}>Load again</Button>
      </main>
    )
  }
}
