import type { Origin } from "@splay/protocol"

import { Words } from "../components/HowTo"
import { goTo } from "../state/selection"

/** Where a value is really written, when that is somewhere other than the element it shows on. */
export function From({ origin, className = "" }: { origin: Origin; className?: string }) {
  const { ref, shared, uses } = origin
  return (
    <p className={`text-xs text-ink-2 ${className}`}>
      <Words>{origin.label}</Words>.{shared && uses !== undefined && uses > 1 && ` Used in ${uses} places.`}
      {ref && <> <button onClick={() => goTo(ref)} className="tap rounded-xs font-semibold text-ink underline decoration-line underline-offset-2 hover:decoration-current">Go to it</button></>}
    </p>
  )
}
