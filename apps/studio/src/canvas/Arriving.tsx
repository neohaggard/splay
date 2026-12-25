import { useEffect, useState } from "react"

import { Riffle } from "../components/Riffle"

const LONG_MS = 5000
/** By now even a slow machine has shown a screen or two, so the browser is keeping them out. */
const NEVER_MS = 45_000

/** Says what the wait after the deal is for, and how far along it is. The sheets themselves show which are done. */
export function Arriving({ shown, of }: { shown: number; of: number }) {
  const [long, setLong] = useState(false), [never, setNever] = useState(false), waiting = shown < of, none = shown === 0
  useEffect(() => { if (!waiting) return setLong(false); const t = setTimeout(() => setLong(true), LONG_MS); return () => clearTimeout(t) }, [waiting])
  useEffect(() => { if (!none) return setNever(false); const t = setTimeout(() => setNever(true), NEVER_MS); return () => clearTimeout(t) }, [none])
  if (!waiting) return null
  if (never) return <div role="alert" className="max-w-[520px] rounded-lg bg-sheet px-3.5 py-2.5 text-sm shadow-lift" data-arriving><b className="font-bold">No screen has opened yet.</b> An extension or this browser may be blocking them. If it stays like this, open this address in Chrome.</div>
  return (
    <div className="flex animate-[rise_220ms_var(--ease-out)_300ms_backwards] items-center gap-2.5 rounded-lg bg-sheet py-2 pr-3.5 pl-2.5 text-sm shadow-lift" data-arriving>
      <Riffle size={20} className="[--fan-paper:var(--sheet)]" />
      <span role="status">Starting every screen{long && <span className="text-ink-2">. The first time takes the longest</span>}</span>
      <span className="num font-bold">{shown} of {of}</span>
    </div>
  )
}
