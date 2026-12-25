import { memo, useEffect, useRef, useState, type KeyboardEvent } from "react"

import type { Screen } from "@splay/protocol"
import { CaretRight, DiamondsFour, Image, Moon, Square, TextT, Warning } from "@phosphor-icons/react"

import { showBoard } from "../canvas/Canvas"
import { isLone, PRESENTATION } from "../canvas/Labels"
import { Fan } from "../components/Fan"
import { alsoCalled } from "../lib/covers"
import { cx } from "../lib/cx"
import { entry } from "../lib/styles"
import { isComponent, flatten, type Layer } from "../state/levels"
import { layerName, useLayerInfo } from "../state/names"
import { selectBoard, selectLayer } from "../state/selection"
import { set, useStudio, type Board } from "../state/store"
import { FlowGlyph } from "../inspector/glyphs"

const NONE: Layer[] = []

/** The app as one tree: its parts, their screens, and what each screen is made of. */
export function ScreensTree({ find }: { find: string }) {
  const project = useStudio(s => s.project), boards = useStudio(s => s.boards), [closed, setClosed] = useState<ReadonlySet<string>>(new Set())
  if (!project) return null
  const flip = (id: string) => setClosed(old => { const next = new Set(old); if (!next.delete(id)) next.add(id); return next })

  /** Arrow keys walk the rows the way any tree does. */
  const walk = (e: KeyboardEvent<HTMLDivElement>) => {
    const rows = [...e.currentTarget.querySelectorAll<HTMLElement>("[data-row]")], at = rows.indexOf(document.activeElement as HTMLElement)
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); e.stopPropagation(); rows[at + (e.key === "ArrowDown" ? 1 : -1)]?.focus() }
    const now = rows[at], open = now?.getAttribute("aria-expanded")
    if ((e.key === "ArrowRight" && open === "false") || (e.key === "ArrowLeft" && open === "true")) { e.preventDefault(); e.stopPropagation(); now?.querySelector<HTMLElement>("[data-toggle]")?.click() }
  }

  const parts = project.sections.map(section => ({ section, own: boards.filter(b => project.screens.find(s => s.id === b.screen)?.section === section.id) }))
  const shown = parts.map(p => ({ ...p, own: find ? p.own.filter(b => matches(b, project.screens.find(s => s.id === b.screen)!, find)) : p.own })).filter(p => p.own.length)
  if (!shown.length) return <p className="px-3.5 py-2 text-sm text-ink-2">No screen or layer called “{find}”.</p>
  return (
    <div role="tree" aria-label="Screens" onKeyDown={walk}>
      {shown.map(({ section, own }) => {
        const open = !closed.has(section.id) || !!find
        if (isLone(section, own, project)) return <div key={section.id} role="group" className="mb-1"><ScreenRow board={own[0]!} screen={project.screens.find(s => s.id === own[0]!.screen)!} hue={section.hue} find={find} lone /></div>
        return (
          <div key={section.id} role="group" className="mb-1">
            <div role="treeitem" data-row tabIndex={0} aria-expanded={open} aria-label={section.name} onKeyDown={e => { if (e.key === "Enter") flip(section.id) }} onClick={() => flip(section.id)} className="mx-1.5 flex h-7 items-center gap-2 rounded-md px-2 hover:bg-well" style={{ color: `var(--fan-ink-${section.hue})` }}>
              <Fan count={own.length} open={open} hue={section.hue} size={17} /><span className="flex-1 truncate text-sm font-bold">{section.name}</span><span data-toggle className="text-xs font-medium text-ink-3">{own.length}</span>
            </div>
            {open && own.map(b => <ScreenRow key={b.id} board={b} screen={project.screens.find(s => s.id === b.screen)!} hue={section.hue} find={find} />)}
          </div>
        )
      })}
    </div>
  )
}

const layerMatches = (layers: Layer[], find: string): boolean => flatten(layers).some(l => l.level.name.toLowerCase().includes(find) || l.level.text?.toLowerCase().includes(find))
const matches = (b: Board, s: Screen, find: string) => s.title.toLowerCase().includes(find) || s.id.toLowerCase().includes(find) || layerMatches(useStudio.getState().layers[b.id] ?? [], find)

function ScreenRow({ board, screen, hue, find, lone }: { board: Board; screen: Screen; hue: number; find: string; lone?: boolean }) {
  const twin = useStudio(s => !!s.project && !board.extra && alsoCalled(screen, s.project))
  const active = useStudio(s => s.active === board.id), bare = useStudio(s => s.active === board.id && !s.selection.length), broken = useStudio(s => s.frames[board.id]?.status === "error"), layers = useStudio(s => s.layers[board.id] ?? NONE)
  const [open, setOpen] = useState(false), found = !!find && !screen.title.toLowerCase().includes(find) && layerMatches(layers, find)
  useEffect(() => { if (active && !bare) setOpen(true) }, [active, bare])
  const showing = (open || found) && layers.length > 0
  return (
    <>
      <div role="treeitem" data-row data-screen-row={board.id} tabIndex={0} aria-expanded={showing} aria-selected={bare} aria-label={screen.title} onClick={() => { selectBoard(board.id); setOpen(true) }} onDoubleClick={() => showBoard(board.id)} onKeyDown={e => { if (e.key === "Enter") { selectBoard(board.id); showBoard(board.id) } }}
        className={cx("group mx-1.5 flex h-7 items-center gap-1.5 rounded-md pr-2 pl-1.5", bare ? "bg-pick-soft text-pick-ink" : "hover:bg-well")}>
        {lone && <span className="grid size-4 place-items-center pl-0.5" style={{ color: `var(--fan-ink-${hue})` }}><Fan count={1} hue={hue} size={17} /></span>}
        <button data-toggle tabIndex={-1} aria-label={showing ? "Hide layers" : "Show layers"} onClick={e => { e.stopPropagation(); setOpen(o => !o) }} className={cx("grid size-4 place-items-center text-ink-3 hover:text-ink", lone && "order-last")}><CaretRight size={10} weight="bold" className="transition-transform duration-150" style={{ rotate: showing ? "90deg" : "0deg" }} /></button>
        <span className={lone ? "hidden" : ""} style={{ color: bare ? undefined : `var(--fan-ink-${hue})` }}>{PRESENTATION[screen.presentation].icon(14)}</span>
        <span className={cx("truncate text-sm", active || lone ? "font-bold" : "font-medium", lone && "pl-0.5")} style={{ color: lone && !bare ? `var(--fan-ink-${hue})` : undefined }}>{board.extra ? Object.values(board.params ?? {}).join(", ") : screen.title}</span>{twin && <span className="narrow min-w-0 truncate text-xs text-ink-3">{screen.id}</span>}
        <span className="narrow ml-auto truncate text-xs text-ink-3 opacity-0 group-hover:opacity-100">{screen.id}</span>
        {board.scheme === "dark" && <Moon size={12} className="shrink-0 text-ink-3" />}
        {broken && <Warning size={13} className="shrink-0 text-bad" />}
      </div>
      {showing && <div role="group" className="mb-1">{layers.map(l => <LayerRow key={l.level.key} layer={l} board={board.id} depth={0} find={find} />)}</div>}
    </>
  )
}

const LayerRow = memo(function LayerRow({ layer, board, depth, find }: { layer: Layer; board: string; depth: number; find: string }) {
  const { level, children, times } = layer, info = useLayerInfo(level), chosen = useStudio(s => s.active === board && s.selection.some(l => l.key === level.key || layer.twins.some(t => t.key === l.key))), within = useStudio(s => s.active === board && s.trail.some(l => l.key === level.key) && !s.selection.some(l => l.key === level.key)), over = useStudio(s => s.hover?.board === board && s.hover.level.key === level.key)
  const [open, setOpen] = useState(depth < 2), row = useRef<HTMLDivElement>(null)
  useEffect(() => { if (within) setOpen(true) }, [within])
  useEffect(() => { if (chosen) row.current?.scrollIntoView({ block: "nearest" }) }, [chosen])
  const showing = (open || !!find) && children.length > 0, hit = !find || flatten([layer]).some(l => l.level.name.toLowerCase().includes(find) || l.level.text?.toLowerCase().includes(find))
  if (!hit) return null
  return (
    <>
      <div ref={row} role="treeitem" data-row data-layer={level.key} tabIndex={-1} aria-selected={chosen} aria-expanded={children.length ? showing : undefined} aria-label={layerName(level, info)} style={{ paddingLeft: 20 + Math.min(depth, 5) * 12 + Math.max(depth - 5, 0) * 5 }}
        onClick={e => { e.stopPropagation(); selectLayer(board, level.key, e.shiftKey) }} onKeyDown={e => { if (e.key === "Enter") selectLayer(board, level.key) }} onPointerEnter={() => set({ hover: { board, level } })} onPointerLeave={() => set({ hover: undefined })}
        className={cx("mx-1.5 flex h-[26px] items-center gap-1.5 rounded-md pr-2", chosen ? "bg-pick-soft text-pick-ink" : over ? "bg-well" : "")}>
        <button data-toggle tabIndex={-1} aria-label={showing ? "Fold" : "Unfold"} onClick={e => { e.stopPropagation(); setOpen(o => !o) }} className={cx("grid size-4 shrink-0 place-items-center text-ink-3 hover:text-ink", !children.length && "invisible")}><CaretRight size={9} weight="bold" className="transition-transform duration-150" style={{ rotate: showing ? "90deg" : "0deg" }} /></button>
        <span className={cx("grid w-4 shrink-0 place-items-center", chosen ? "" : "text-ink-3")}>{isComponent(level.name) && !level.text ? <DiamondsFour size={13} /> : level.name === "Text" ? <TextT size={13} /> : /image/i.test(level.name) ? <Image size={13} /> : children.length ? <FlowGlyph row={entry(info ?? null, "flexDirection")?.value === "row"} /> : <Square size={12} />}</span>
        <span className={cx("truncate text-sm", isComponent(level.name) && !level.text && "font-semibold")}>{layerName(level, info)}</span>
        {times > 1 && <span className="ml-auto flex shrink-0 items-center gap-1 text-xs text-ink-3"><Fan count={times} open={showing} size={14} />{times}</span>}
      </div>
      {showing && children.map(c => <LayerRow key={c.level.key} layer={c} board={board} depth={depth + 1} find={find} />)}
    </>
  )
})
