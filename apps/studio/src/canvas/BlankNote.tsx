import { HandTap } from "@phosphor-icons/react"

import type { Screen } from "@splay/protocol"

import { inkOn, parseColour } from "../lib/colour"
import { startFrom, useAllBlank } from "../state/seed"
import { useStudio } from "../state/store"

/** Some screens wait for another one to tell them what to show. An empty white phone wouldn't say that, or how to get there. */
export function BlankNote({ board, screen }: { board: string; screen: Screen }) {
  const from = useStudio(s => { const id = s.project?.links.find(l => l.to === screen.id && l.from !== screen.id && !s.frames[l.from]?.blank)?.from; return s.project?.screens.find(x => x.id === id) })
  const everywhere = !!useAllBlank()
  // It lies on the app, which can be light while Splay is dark
  const scheme = useStudio(s => s.boards.find(b => b.id === board)?.scheme), back = useStudio(s => s.frames[board]?.background), dark = back && parseColour(back)?.[3] ? inkOn(back) === "#fff" : scheme === "dark"
  if (everywhere) return null
  return (
    <div role="note" style={{ color: dark ? "#fff" : "#0a1512" }} className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-7 px-9 text-center" data-blank>
      <p className="text-[26px] leading-[34px] font-medium text-balance opacity-70">{screen.title} shows nothing until {from ? `${from.title} opens it` : "another screen opens it"}.</p>
      {from && <button data-solid onClick={() => startFrom(from.id)} className="tap pointer-events-auto flex items-center gap-3 rounded-[16px] px-6 py-4 text-[24px] leading-[30px] font-semibold hover:opacity-85" style={dark ? { background: "#fff", color: "#0a1512" } : { background: "#0a1512", color: "#fff" }}><HandTap size={28} />Use {from.title}</button>}
    </div>
  )
}
