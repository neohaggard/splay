import { useEffect, useRef, useState, type CSSProperties } from "react"

import type { Rect, Screen } from "@splay/protocol"
import { ArrowClockwise, WarningCircle } from "@phosphor-icons/react"

import { client } from "../client"
import { AppFrame } from "../components/AppFrame"
import { coverOf } from "../lib/covers"
import { frames } from "../state/frames"
import { deviceOf } from "../state/devices"
import { markLoading } from "../state/project"
import { get, useStudio, type Board } from "../state/store"
import { BlankNote } from "./BlankNote"

export interface HandPose { x: number; y: number; angle: number; scale: number }

interface ScreenCardProps {
  board: Board
  screen: Screen
  hue: number
  place: Rect
  /** Where the sheet sits while it is still in the hand. */
  hand?: HandPose
  order: number
  /** Its page may load now. */
  live: boolean
  /** Its turn to be shown has come, this long from now. */
  turn?: number
}

/** A sheet is only itself over the screen it slides up from. */
const coveredBy = (screen: Screen) => {
  const { project } = get(), from = screen.presentation === "sheet" && project?.links.find(l => l.to === screen.id && l.from !== screen.id)?.from
  return from ? project?.screens.find(s => s.id === from)?.path : undefined
}

/** One screen: a face-down sheet in its section's colour that turns over when the real, running page is there. */
export function ScreenCard({ board, screen, hue, place, hand, order, live, turn }: ScreenCardProps) {
  const url = useStudio(s => s.boot?.previewUrl), frame = useStudio(s => s.frames[board.id]), using = useStudio(s => s.mode === "use" && s.active === board.id), waits = useStudio(s => !!s.build)
  const iframe = useRef<HTMLIFrameElement>(null), [first] = useState(() => ({ path: board.path, over: coveredBy(screen) }))
  const device = deviceOf(board.device), cover = useStudio(s => (s.project?.isSample && !board.extra && board.scheme === "light" && board.device === "iphone" ? coverOf(screen.id) : undefined)), up = !hand && turn !== undefined && (frame?.status === "ready" || frame?.status === "error")

  useEffect(() => {
    if (!live || !url || !iframe.current) return
    markLoading(board.id)
    frames.open(board.id).attach(iframe.current, iframe.current.src)
    return () => frames.close(board.id)
  }, [live, url, board.id])

  const style: Record<string, string | number> = { left: place.x, top: place.y, width: place.width, height: place.height, "--r": `${device.radius}px`, "--hue": `var(--fan-${hue})`, "--flip-delay": `${turn ?? 0}ms`, "--deal-delay": hand ? "0ms" : `${order * 42}ms` }
  // A sheet stays above the ones under it until it has turned over, so the front card leaves the hand from the top.
  if (!up) style.zIndex = 200 - order
  if (hand) Object.assign(style, { "--hx": `${hand.x}px`, "--hy": `${hand.y}px`, "--ha": `${hand.angle}deg`, "--hs": hand.scale, zIndex: 200 - order })

  return (
    <div className="board" data-board={board.id} data-hand={hand && ""} data-up={up ? "" : undefined} data-cover={cover && ""} style={style as CSSProperties}>
      <div className="sheet-back" aria-hidden>
        {cover && <img src={cover} alt="" className="absolute inset-0 z-1 size-full" />}
        <div className="absolute left-[34px] top-[44px] right-6">
          <div className="wider text-[62px] leading-[60px] font-bold">{screen.title}</div>
        </div>
        {!hand && frame?.status === "loading" && <div className="absolute bottom-[42px] left-[36px] text-[22px] font-semibold opacity-75">Loading</div>}
      </div>
      <div className="sheet-face">
        {live && url && (
          <AppFrame ref={iframe} src={client.frameUrl(url, board.id, first.path, { over: first.over })} title={`${screen.title}, live`} tabIndex={using ? 0 : -1} className="absolute inset-0 size-full border-0" style={{ pointerEvents: using ? "auto" : "none", clipPath: "inset(0 round var(--r))" }} />
        )}
        {frame?.status === "ready" && frame.blank && !using && !waits && <BlankNote board={board.id} screen={screen} />}
        {frame?.status === "error" && <FrameProblem board={board.id} message={frame.error ?? "This screen stopped."} />}
      </div>
      {using && <div aria-hidden className="pointer-events-none absolute" style={{ inset: "calc(-4 * var(--u))", borderRadius: "calc(var(--r) + 4 * var(--u))", border: "calc(3 * var(--u)) solid var(--hue)" }} />}
    </div>
  )
}

function FrameProblem({ board, message }: { board: string; message: string }) {
  const [title, where] = message.split("\n"), waits = useStudio(s => !!s.build)
  return (
    <div className="absolute inset-0 flex flex-col justify-center gap-4 bg-raise p-10 text-[22px] leading-[30px]" data-solid>
      <WarningCircle size={44} className="text-bad" />
      <div className="wide text-[28px] leading-[34px] font-semibold">{waits ? "Waiting for the code to compile" : "This screen stopped"}</div>
      {!waits && <div className="text-ink-2 [overflow-wrap:anywhere]">{title}</div>}
      {!waits && where && <div className="code text-[18px]! text-ink-2 [overflow-wrap:anywhere]">{where}</div>}
      {!waits && <button onClick={() => frames.reload(board)} className="mt-2 flex items-center gap-2 self-start rounded-[14px] bg-ink px-5 py-3 font-semibold text-sheet"><ArrowClockwise size={24} />Load it again</button>}
    </div>
  )
}
