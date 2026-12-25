import { useEffect, useRef } from "react"

import { Keys } from "../components/Keys"
import { cx } from "../lib/cx"
import { useStudio } from "../state/store"
import { Beside } from "./Beside"
import type { Layout } from "./layout"

/** Asked the first time a shared style is about to change, where it is changing. Hovering an answer shows it on the canvas. */
export function ScopeCard({ layout }: { layout: Layout }) {
  const question = useStudio(s => s.question), at = useStudio(s => s.active && layout.places[s.active]), level = useStudio(s => s.selection[0]), first = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!question) return
    const one = (e: KeyboardEvent) => { if (e.key === "1") { e.preventDefault(); question.answer("one") } }
    addEventListener("keydown", one)
    return () => removeEventListener("keydown", one)
  }, [question])
  useEffect(() => { if (question) first.current?.focus({ preventScroll: true }) }, [question])
  if (!question || !at || !level) return null

  return (
    <Beside at={at} y={level.rect.y} width={316} label="Which ones should change?" className="p-2" onEscape={() => question.answer(null)}>
        <div className="px-2 pt-1.5 pb-2.5 text-base font-semibold">{question.title}</div>
        <div className="grid grid-cols-2 gap-1.5">
          <Answer ref={first} title={question.count ? `All ${question.count}` : "Everywhere"} note="Changes it where it’s set" keys="enter" all onHover={() => question.hover("shared")} onClick={() => question.answer("shared")} />
          <Answer title="Just this one" note="Adds an exception here" keys="1" onHover={() => question.hover("one")} onClick={() => question.answer("one")} />
        </div>
    </Beside>
  )
}

function Answer({ ref, title, note, keys, all, onHover, onClick }: { ref?: React.Ref<HTMLButtonElement>; title: string; note: string; keys: string; all?: boolean; onHover: () => void; onClick: () => void }) {
  return (
    <button ref={ref} onPointerEnter={onHover} onFocus={onHover} onClick={onClick} className="group tap flex flex-col items-start rounded-lg bg-well p-2.5 text-left hover:bg-pick-soft focus-visible:bg-pick-soft">
      <svg viewBox="0 0 100 52" className="mb-2 h-[52px] w-full" aria-hidden>
        {[-26, -13, 0, 13, 26].map((a, i) => <rect key={a} x="38" y="6" width="24" height="36" rx="4" style={{ transformOrigin: "50px 74px", transform: `rotate(${a}deg)` }} strokeWidth="1.3" className={cx("stroke-ink", all || i === 2 ? "fill-pick" : "fill-raise")} fillOpacity={all ? 0.35 + i * 0.16 : 1} />)}
      </svg>
      <span className="flex w-full items-baseline justify-between text-sm font-bold">{title}<Keys keys={keys} /></span>
      <span className="text-xs text-ink-2">{note}</span>
    </button>
  )
}
