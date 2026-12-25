import { useCallback, useEffect, useRef, useState } from "react"

import type { Api } from "@splay/protocol"
import { ArrowsClockwise, CaretUpDown, DeviceMobile, SplitHorizontal, SquareSplitHorizontal, CircleHalf, WarningCircle, X } from "@phosphor-icons/react"

import { client } from "../client"
import { AppFrame } from "../components/AppFrame"
import { Button, IconButton } from "../components/Button"
import { HowTo } from "../components/HowTo"
import { Menu, MenuItem } from "../components/Menu"
import { Riffle } from "../components/Riffle"
import { Segmented } from "../components/Segmented"
import { deviceOf } from "../state/devices"
import { set, useStudio } from "../state/store"

type Native = Api["native.status"]["out"]
type View = "slide" | "beside" | "difference"

/** The web preview against the real simulator. Splay draws screens on the web, so it shows you where that differs. */
export function Compare() {
  const board = useStudio(s => s.boards.find(b => b.id === s.comparing)), screen = useStudio(s => s.project?.screens.find(x => x.id === board?.screen)), url = useStudio(s => s.boot?.previewUrl)
  const [native, setNative] = useState<Native | null>(null), [udid, setUdid] = useState<string>(), [shot, setShot] = useState<{ image: string; at: number } | null>(null), [problem, setProblem] = useState<{ message: string; hint?: string }>(), [view, setView] = useState<View>("slide"), [split, setSplit] = useState(0.5)

  const capture = useCallback(async (id?: string) => {
    if (!screen) return
    setShot(null); setProblem(undefined)
    try { setShot(await client.call("native.capture", { screen: screen.id, udid: id })) } catch (e) { setProblem(e as { message: string; hint?: string }) }
  }, [screen])
  useEffect(() => {
    if (!screen) return
    client.call("native.status", {}).then(n => { setNative(n); const first = n.devices.find(d => d.booted && !d.reason) ?? n.devices.find(d => !d.reason); setUdid(first?.udid); if (n.available) void capture(first?.udid) }, e => setProblem(e as Error))
  }, [screen, capture])
  if (!board || !screen || !url) return null

  const device = deviceOf(board.device), height = `min(calc(100vh - var(--above)), ${device.height}px)`, ratio = device.width / device.height, chosen = native?.devices.find(d => d.udid === udid)
  const web = <AppFrame src={client.frameUrl(url, `compare-${board.id}`, board.path)} title={`${screen.title} on the web`} tabIndex={-1} className="pointer-events-none absolute top-0 left-0 border-0" style={{ width: device.width, height: device.height, transformOrigin: "0 0", scale: `calc(${height} / ${device.height}px)` }} />
  const real = shot && <img src={shot.image} alt={`${screen.title} in the simulator`} className="absolute inset-0 size-full object-cover" />
  const sheet = "relative shrink-0 overflow-hidden rounded-[36px] bg-raise shadow-card"

  return (
    <div role="dialog" aria-label={`${screen.title}, web and iOS`} className="absolute inset-0 z-40 flex animate-[appear_160ms] flex-col bg-desk [--above:176px] max-md:[--above:250px]">
      <header className="flex h-14 shrink-0 items-center gap-3 px-4 max-md:h-auto max-md:flex-wrap max-md:py-2">
        <h2 className="text-xl font-bold tracking-tight">{screen.title}, web and iOS</h2>
        <div className="ml-auto flex items-center gap-2 max-md:ml-0 max-md:w-full max-md:flex-wrap">
          <Segmented label="How to compare" words value={view} onChange={setView} choices={[{ value: "slide", label: "Slide", icon: <SplitHorizontal size={14} /> }, { value: "beside", label: "Side by side", icon: <SquareSplitHorizontal size={14} /> }, { value: "difference", label: "Difference", icon: <CircleHalf size={14} /> }]} />
          {native?.available && <Menu align="end" trigger={<button className="tap flex h-7 items-center gap-2 rounded-md bg-sheet px-2.5 text-sm font-semibold whitespace-nowrap hover:bg-raise"><DeviceMobile size={15} />{chosen?.name ?? "Choose a simulator"}<CaretUpDown size={12} className="text-ink-3" /></button>}>{native.devices.map(d => <MenuItem key={d.udid} icon={<DeviceMobile size={15} />} checked={d.udid === udid} disabled={!!d.reason} note={d.reason ?? (d.booted ? "Running" : undefined)} onClick={() => { setUdid(d.udid); void capture(d.udid) }}>{d.name}</MenuItem>)}</Menu>}
          <IconButton label="Take a new picture" disabled={!native?.available} onClick={() => void capture(udid)}><ArrowsClockwise size={15} /></IconButton>
          <IconButton label="Close" keys="esc" onClick={() => set({ comparing: undefined })}><X size={16} /></IconButton>
        </div>
      </header>
      <div className="flex min-h-0 flex-1 items-center justify-center gap-10 px-4 pb-6">
        {(native && !native.available) || problem ? (
          <>
            <div className={`${sheet} max-md:hidden`} style={{ height, aspectRatio: ratio }}>{web}</div>
            <Missing reason={problem?.message ?? native?.reason} hint={problem?.hint} again={native?.available ? () => void capture(udid) : undefined} />
          </>
        )
          : view === "beside" ? <><Named name="Web preview"><div className={sheet} style={{ height, aspectRatio: ratio }}>{web}</div></Named><Named name={chosen?.name ?? "Simulator"}><div className={sheet} style={{ height, aspectRatio: ratio }}>{real ?? <Waiting />}</div></Named></>
          : (
            <div className="flex flex-col items-center gap-3">
              <div className={sheet} style={{ height, aspectRatio: ratio }}>
                {web}
                {!shot && <div className="absolute inset-0 bg-raise/85"><Waiting /></div>}
                {shot && (view === "difference" ? <div className="absolute inset-0 mix-blend-difference">{real}</div> : <Slider split={split} onSplit={setSplit}>{real}</Slider>)}
              </div>
              <p className="text-sm text-ink-2">{view === "difference" ? "Black is the same. Anything lit differs." : "Web on the left, simulator on the right."}</p>
            </div>
          )}
      </div>
    </div>
  )
}

const Named = ({ name, children }: { name: string; children: React.ReactNode }) => <figure className="flex flex-col items-center gap-3">{children}<figcaption className="text-sm text-ink-2">{name}</figcaption></figure>
const Waiting = () => <div className="absolute inset-0 grid place-content-center justify-items-center gap-3 text-ink-2"><Riffle size={34} /><span className="text-base font-medium">Opening it in the simulator</span></div>

function Missing({ reason, hint, again }: { reason?: string; hint?: string; again?: () => void }) {
  return (
    <div className="flex w-full max-w-[380px] flex-col items-start gap-3">
      <WarningCircle size={28} className="text-ink-2" />
      <p className="wide text-xl font-bold">Nothing to compare with yet</p>
      {reason && <p className="text-lg text-ink-2">{reason}</p>}
      {hint && <HowTo className="text-lg text-ink-2" box="bg-sheet hover:bg-raise">{hint}</HowTo>}
      {again && <Button size="lg" look="solid" className="mt-1" onClick={again}>Try again</Button>}
    </div>
  )
}

function Slider({ split, onSplit, children }: { split: number; onSplit: (n: number) => void; children: React.ReactNode }) {
  const el = useRef<HTMLDivElement>(null), move = (x: number) => { const r = el.current!.getBoundingClientRect(); onSplit(Math.min(1, Math.max(0, (x - r.left) / r.width))) }
  return (
    <div ref={el} className="absolute inset-0 cursor-ew-resize touch-none" onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); move(e.clientX) }} onPointerMove={e => { if (e.buttons & 1) move(e.clientX) }}>
      <div className="absolute inset-0" style={{ clipPath: `inset(0 0 0 ${split * 100}%)` }}>{children}</div>
      <div role="slider" tabIndex={0} aria-label="How much of each to show" aria-valuenow={Math.round(split * 100)} aria-valuemin={0} aria-valuemax={100} onKeyDown={e => { const by = e.key === "ArrowRight" ? 0.04 : e.key === "ArrowLeft" ? -0.04 : 0; if (by) { e.preventDefault(); onSplit(Math.min(1, Math.max(0, split + by))) } }} className="absolute inset-y-0 w-0 outline-none" style={{ left: `${split * 100}%` }}>
        <span className="absolute inset-y-0 -left-px w-0.5 bg-pick shadow-[0_0_0_1px_oklch(1_0_0/0.75)]" /><span className="absolute top-1/2 -left-[5px] h-12 w-2.5 -translate-y-1/2 rounded-full border-2 border-white bg-pick shadow-lift-sm" />
      </div>
    </div>
  )
}
