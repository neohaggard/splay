import { useEffect, useRef, useState } from "react"

import type { Api } from "@splay/protocol"
import { FolderOpen, WarningCircle } from "@phosphor-icons/react"

import { client } from "../client"
import { Button } from "../components/Button"
import { Fan } from "../components/Fan"
import { HowTo, Words } from "../components/HowTo"
import { PathText } from "../components/PathText"
import { Riffle } from "../components/Riffle"
import { CARD_WIDTH, heldAngle, PIVOT, rememberHand } from "../canvas/hand"
import { coverOf, HELD } from "../lib/covers"
import { cx } from "../lib/cx"
import { open } from "../state/project"
import { set, useStudio } from "../state/store"
import { FolderPicker } from "./FolderPicker"

type Recent = Api["projects.recent"]["out"][number]
const when = (at: number) => { const d = Math.floor((Date.now() - at) / 86400e3); return d < 1 ? "Today" : d < 2 ? "Yesterday" : d < 14 ? `${d} days ago` : new Date(at).toLocaleDateString([], { day: "numeric", month: "long" }) }

export function Start() {
  const problem = useStudio(s => s.problem), opening = useStudio(s => !!s.boot), installing = useStudio(s => s.boot?.stage === "installing"), [recent, setRecent] = useState<Recent[] | null>(null), [picking, setPicking] = useState(false), first = recent?.length === 0
  useEffect(() => { client.call("projects.recent", {}).then(setRecent, () => setRecent([])) }, [])

  return (
    <main className="relative flex h-full overflow-hidden bg-desk pt-[var(--titlebar-height)]" aria-busy={opening}>
      <div className="relative z-10 flex w-[min(560px,100%)] shrink-0 flex-col justify-center overflow-y-auto px-[clamp(24px,5vw,76px)] py-10">
        <Fan count={4} open colours size={46} className="mb-7 -ml-1.5" />
        <h1 className="wider text-hero max-w-[10ch] font-bold text-balance max-sm:text-[42px] max-sm:leading-[43px]">See your whole app at once</h1>
        <p className="mt-4 max-w-[40ch] text-lg text-ink-2">Every screen of your Expo app, running side by side. Click anything to change it, and the change goes into your code.</p>
        <div className="mt-7 flex flex-wrap gap-2">
          <Button look="solid" size="lg" disabled={opening} onClick={() => setPicking(true)}><FolderOpen size={17} />Open your app</Button>
          <Button size="lg" className="bg-sheet! hover:bg-raise!" disabled={opening} onClick={() => void open({ sample: true })}>Try the sample</Button>
        </div>
        {installing && <div role="status" className="mt-6 flex items-center gap-3"><Riffle size={30} /><p className="max-w-[40ch] text-base"><b className="block font-bold">Installing the sample’s packages</b><span className="text-ink-2">Only the first time. It can take a minute.</span></p></div>}
        {problem && <div role="alert" className="mt-5 flex gap-2.5 rounded-lg bg-bad-soft p-3.5"><WarningCircle size={18} className="mt-px shrink-0 text-bad" /><div className="min-w-0 flex-1"><p className="text-base font-bold"><Words>{problem.message}</Words></p>{problem.hint && <HowTo className="mt-0.5 text-base text-ink-2" box="mt-2 bg-raise hover:bg-sheet">{problem.hint}</HowTo>}<div className="mt-2.5 flex gap-1.5">{problem.retry && <Button onClick={problem.retry} className="bg-raise!">Try again</Button>}<Button look="quiet" onClick={() => { set({ problem: null }); setPicking(true) }}>Choose another folder</Button></div></div></div>}
        {recent && !first && <section className="mt-10" aria-label="Recent apps"><h2 className="mb-1.5 text-base font-bold">Recent</h2><ul className="-mx-2.5">{recent.map(r => <RecentRow key={r.root} recent={r} disabled={opening} />)}</ul></section>}
        {first && <p className="mt-10 max-w-[42ch] text-base text-ink-2">Splay adds nothing to your project: no package, no config, no extra files. Close it and your app is as it was, plus the changes you made.</p>}
      </div>
      <Hand disabled={opening} />
      <FolderPicker open={picking} onClose={() => setPicking(false)} />
    </main>
  )
}

function RecentRow({ recent, disabled }: { recent: Recent; disabled: boolean }) {
  const [over, setOver] = useState(false), off = disabled || recent.missing
  return (
    <li>
      <button disabled={off} onPointerEnter={() => setOver(true)} onPointerLeave={() => setOver(false)} onFocus={() => setOver(true)} onBlur={() => setOver(false)} onClick={() => void open({ root: recent.root })} className="tap flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left enabled:hover:bg-sheet">
        <Fan count={4} open={over && !off} colours={!recent.missing} size={26} className={cx("[--fan-paper:var(--desk)]", recent.missing && "opacity-50")} />
        <span className="min-w-0 flex-1"><span className="block truncate text-base font-semibold">{recent.name}</span>{recent.missing ? <span className="block truncate text-sm text-ink-2">This folder has moved or been deleted</span> : <PathText path={recent.root} className="text-sm text-ink-2" />}</span>
        <span className="shrink-0 text-sm text-ink-2">{when(recent.at)}</span>
      </button>
    </li>
  )
}

/** The sample as a hand of its own screens. It leans with the pointer, and a click deals these very cards. */
function Hand({ disabled }: { disabled: boolean }) {
  const [out, setOut] = useState(false), [over, setOver] = useState<number | null>(null), box = useRef<HTMLButtonElement>(null), pivot = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const t = setTimeout(() => setOut(true), 90), keep = () => { const r = pivot.current?.getBoundingClientRect(); if (r?.width === 0 && box.current?.offsetWidth) rememberHand({ x: r.left, y: r.top }) }
    keep()
    addEventListener("resize", keep)
    return () => { clearTimeout(t); removeEventListener("resize", keep) }
  }, [])
  const lean = (e: React.PointerEvent) => { const r = box.current!.getBoundingClientRect(); box.current!.style.setProperty("--lean", `${((e.clientX - r.left) / r.width - 0.5) * 7}deg`) }
  return (
    <button ref={box} disabled={disabled} aria-label="Open the sample app" onClick={() => void open({ sample: true })} onPointerMove={lean} onPointerLeave={() => { box.current?.style.setProperty("--lean", "0deg"); setOver(null) }} className="relative min-w-0 flex-1 outline-offset-[-12px] max-md:hidden">
      <span ref={pivot} className="absolute top-[calc(50%+400px)] left-1/2 block size-0 max-lg:top-[calc(50%+290px)] max-lg:scale-72" style={{ rotate: disabled ? "0deg" : "var(--lean, 0deg)", transition: "rotate 500ms var(--ease-out)" }}>
        {HELD.map((id, i) => (
          <span key={id} onPointerEnter={() => setOver(i)} className="absolute block overflow-hidden rounded-[30px] shadow-card" style={{ width: CARD_WIDTH, aspectRatio: "402 / 874", left: -CARD_WIDTH / 2, top: -CARD_WIDTH * (874 / 402) * PIVOT, zIndex: HELD.length - i, transformOrigin: `50% ${PIVOT * 100}%`, transform: `rotate(${out ? heldAngle(i, HELD.length) : heldAngle(i, HELD.length) * 0.12}deg) translateY(${over === i && !disabled ? -26 : 0}px)`, transition: "transform 720ms var(--ease-deal)" }}>
            <img src={coverOf(id)} alt="" draggable={false} className="size-full object-cover" />
          </span>
        ))}
      </span>
    </button>
  )
}
