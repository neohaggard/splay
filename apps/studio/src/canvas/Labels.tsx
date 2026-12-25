import { useMemo, useSyncExternalStore, type ReactNode } from "react"

import type { Project, Screen } from "@splay/protocol"
import { ArrowsSplit, ArrowUUpLeft, DeviceMobile, Moon } from "@phosphor-icons/react"

import { Fan } from "../components/Fan"
import { alsoCalled } from "../lib/covers"
import { cx } from "../lib/cx"
import { goHome } from "../state/project"
import { useWall } from "../state/seed"
import { selectBoard } from "../state/selection"
import type { Board } from "../state/store"
import { useStudio } from "../state/store"
import { camera } from "./camera"
import { showBoard } from "./Canvas"
import type { Layout } from "./layout"

export const PRESENTATION: Record<Screen["presentation"], { name: string; icon: (size: number) => ReactNode }> = {
  tab: { name: "Tab", icon: s => <Glyph size={s}><rect x="3.5" y="1.5" width="9" height="13" rx="2" /><path d="M3.5 11h9M6.5 12.8h.01M9.5 12.8h.01" /></Glyph> },
  stack: { name: "Pushed on top", icon: s => <Glyph size={s}><rect x="3.5" y="1.5" width="9" height="13" rx="2" /></Glyph> },
  modal: { name: "Modal", icon: s => <Glyph size={s}><rect x="5.5" y="3.5" width="8" height="11" rx="1.8" /><path d="M2.5 11V3.3a1.8 1.8 0 011.8-1.8H10" /></Glyph> },
  sheet: { name: "Sheet", icon: s => <Glyph size={s}><rect x="3.5" y="1.5" width="9" height="13" rx="2" strokeOpacity="0.45" /><path d="M3.5 8.5a1.5 1.5 0 011.5-1.5h6a1.5 1.5 0 011.5 1.5v4a2 2 0 01-2 2h-5a2 2 0 01-2-2zM7 9.3h2" /></Glyph> },
}

/** How a screen arrives, drawn as the sheet it is: with a tab bar, alone, over another, or halfway up. */
const Glyph = ({ size, children }: { size: number; children: ReactNode }) => <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{children}</svg>

/** A part with a single screen of the same name is just that screen; naming both would say it twice. */
export const isLone = (part: { name: string }, own: Board[], project: Project) => own.length === 1 && project.screens.find(s => s.id === own[0]!.screen)?.title === part.name

/** The part of the app these screens belong to, in its own colour. */
export function SectionLabels({ layout, boards, project }: { layout: Layout; boards: Board[]; project: Project }) {
  const small = useSmall(boards, project, layout), ownOf = (id: string) => boards.filter(b => project.screens.find(x => x.id === b.screen)?.section === id)
  return layout.sections.filter(s => !isLone(s, ownOf(s.id), project)).map(s => (
    <div key={s.id} className="steady absolute" style={{ left: s.rect.x, top: s.rect.y, height: 0 }}>
      <div className={cx("absolute left-0 flex", small ? "bottom-[33px]" : "bottom-[30px]")} data-part={s.id} style={{ color: `var(--fan-ink-${s.hue})` }}>
        <span className="flex items-center gap-1.5 whitespace-nowrap">
        <Fan count={ownOf(s.id).length} open size={18} hue={s.hue} className="[--fan-paper:var(--desk)]" />
        <span className="wide text-lg font-bold">{s.name}</span></span>
      </div>
    </div>
  ))
}

/** An icon, its gap, and about what a letter takes. */
const ICON = 18, LETTER = 6.4
/** From far away a screen is narrower than its name. All labels change together, when the longest no longer fits. */
const useSmall = (boards: Board[], project: Project, layout: Pick<Layout, "places">) => {
  const least = useMemo(() => Math.max(...boards.map(b => { const s = project.screens.find(x => x.id === b.screen), name = b.extra ? Object.values(b.params ?? {}).join(", ") : s ? s.title + (alsoCalled(s, project) ? ` ${s.id}` : "") : ""; return (ICON + name.length * LETTER) / ((layout.places[b.id]?.width ?? 402) + 60) })), [boards, project, layout])
  return useSyncExternalStore(camera.subscribe, () => camera.view.z < least)
}

interface BoardLabelsProps { boards: Board[]; project: Project; layout: Layout; active?: string; hueOf: (screen: string) => number }

export function BoardLabels({ boards, project, layout, active, hueOf }: BoardLabelsProps) {
  const wall = useWall(), small = useSmall(boards, project, layout)
  return boards.map(b => { const screen = project.screens.find(s => s.id === b.screen); return screen && <BoardLabel key={b.id} lone={project.sections.some(s => s.id === screen.section && isLone(s, boards.filter(x => project.screens.find(y => y.id === x.screen)?.section === s.id), project))} small={small} walled={!!wall?.boards.includes(b.id)} twin={!b.extra && alsoCalled(screen, project)} board={b} screen={screen} place={layout.places[b.id]!} on={active === b.id} hue={hueOf(b.screen)} /> })
}

function BoardLabel({ lone, small, walled, twin, board, screen, place, on, hue }: { /** A part of its own, so its name has to carry the colour when there is no icon. */ lone: boolean; small: boolean; walled: boolean; twin: boolean; board: Board; screen: Screen; place: { x: number; y: number; width: number }; on: boolean; hue: number }) {
  const nativeOnly = useStudio(s => s.frames[board.id]?.nativeOnly), path = useStudio(s => s.frames[board.id]?.path), away = path && path !== board.path && !walled
  const param = Object.values(board.params ?? {}).join(", "), name = board.extra ? param : screen.title
  // From far away the name is all that fits, on as many lines as it needs: a cut name is no name
  if (small) return (
    <div className="steady absolute" style={{ left: place.x, top: place.y, height: 0 }}>
      <button data-solid data-board-label={board.id} title={away ? `${name}, now at ${path}` : name} lang="en" onClick={() => selectBoard(board.id)} onDoubleClick={() => showBoard(board.id)} style={{ width: `calc(${place.width + 68}px * var(--z))`, color: lone && !on ? `var(--fan-ink-${hue})` : undefined }}
        className={cx("tap absolute bottom-[5px] left-0 text-left text-[10px] leading-[11px] [font-stretch:75%] hyphens-auto [overflow-wrap:anywhere]", on ? "font-bold text-pick-ink" : "font-medium text-ink-2 hover:text-ink")}>{name}{twin && <span className="text-ink-3"> {screen.id}</span>}</button>
    </div>
  )
  return (
    <div className="steady absolute" style={{ left: place.x, top: place.y, height: 0 }}>
      <div className="absolute bottom-[7px] left-0 flex items-center gap-1" style={{ maxWidth: `calc(${place.width + 60}px * var(--z))` }}>
      <button data-solid data-board-label={board.id} onClick={() => selectBoard(board.id)} onDoubleClick={() => showBoard(board.id)}
        className={cx("tap flex h-5 min-w-0 items-center gap-1 rounded-sm text-sm whitespace-nowrap", on ? "font-bold text-pick-ink" : "font-medium text-ink-2 hover:text-ink")}>
        <span className="shrink-0" style={{ color: on ? undefined : `var(--fan-ink-${hue})` }}>{board.extra ? <ArrowsSplit size={13} /> : PRESENTATION[screen.presentation].icon(13)}</span>
        <span className={cx("truncate", away && "min-w-0 shrink-0 max-w-full")}>{name}{twin && <span className="narrow font-medium text-ink-3"> {screen.id}</span>}</span>{away && <span className="truncate font-medium text-ink-3">now at {path}</span>}
        {!!nativeOnly?.length && <span title={nativeOnly.map(p => `${p.name}: ${p.reason}`).join("\n")} aria-label={`${nativeOnly.length} parts only show on a phone`}><DeviceMobile size={13} className="shrink-0 opacity-80" /></span>}
        {board.scheme === "dark" && <Moon size={12} className="shrink-0 opacity-70" />}
      </button>
      {away && <button data-solid title="Back to its own screen" aria-label={`Back to ${screen.title}`} onClick={() => goHome(board.id)} className="tap grid size-5 shrink-0 place-items-center rounded-sm text-ink-2 hover:text-ink"><ArrowUUpLeft size={13} /></button>}
      </div>
    </div>
  )
}
