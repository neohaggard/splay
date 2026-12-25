import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"

import { Dialog } from "@base-ui/react/dialog"
import { ArrowClockwise, ArrowCounterClockwise, CursorClick, DeviceMobile, FolderOpen, GitDiff, HandTap, Keyboard, MagnifyingGlass, Moon, Palette, Sidebar, SquaresFour, Sun, TextT } from "@phosphor-icons/react"

import { showBoard, showSelection } from "../canvas/Canvas"
import { PRESENTATION } from "../canvas/Labels"
import { Keys } from "../components/Keys"
import { cx } from "../lib/cx"
import { shortToken, valueOn } from "../lib/styles"
import { redo, undo } from "../state/edit"
import { flatten } from "../state/levels"
import { close, setScheme } from "../state/project"
import { selectBoard, selectLayer } from "../state/selection"
import { setMode, togglePanels } from "../state/shortcuts"
import { get, schemeOf, set, useStudio } from "../state/store"
import { setTheme } from "../state/theme"

interface Entry { id: string; group: string; label: string; note?: string; keys?: string; icon: ReactNode; words?: string; run: () => void }

const everything = (): Entry[] => {
  const { project, boards, layers, comparing, active, canUndo, canRedo } = get(), scheme = boards.every(b => schemeOf(b.id) === "dark") ? "dark" : "light"
  if (!project) return []
  const hue = (section: string) => project.sections.find(s => s.id === section)?.hue ?? -1, ids = boards.map(b => b.id)
  return [
    ...project.screens.map(s => ({ id: `s${s.id}`, group: "Screens", label: s.title, note: s.id, icon: <span style={{ color: `var(--fan-ink-${hue(s.section)})` }}>{PRESENTATION[s.presentation].icon(16)}</span>, run: () => { selectBoard(s.id); showBoard(s.id) } })),
    { id: "all", group: "Do", label: "See every screen", keys: "shift+1", icon: <SquaresFour size={16} />, words: "zoom fit overview", run: () => showBoard() },
    { id: "changes", group: "Do", label: "See what changed", keys: "c", icon: <GitDiff size={16} />, words: "diff history review", run: () => set({ changesOpen: true }) },
    ...(canUndo ? [{ id: "undo", group: "Do", label: "Undo", keys: "mod+z", icon: <ArrowCounterClockwise size={16} />, run: () => void undo() }] : []),
    ...(canRedo ? [{ id: "redo", group: "Do", label: "Redo", keys: "mod+shift+z", icon: <ArrowClockwise size={16} />, run: () => void redo() }] : []),
    { id: "use", group: "Do", label: "Use the app", keys: "p", icon: <HandTap size={16} />, words: "play preview interact", run: () => setMode("use") },
    { id: "design", group: "Do", label: "Design the app", keys: "v", icon: <CursorClick size={16} />, words: "edit select", run: () => setMode("design") },
    { id: "compare", group: "Do", label: "Compare with the iOS simulator", icon: <DeviceMobile size={16} />, words: "native iphone", run: () => set({ comparing: comparing ?? active ?? ids[0] }) },
    { id: "dark", group: "Do", label: "Show every screen in dark", icon: <Moon size={16} />, words: "theme mode", run: () => setScheme(ids, "dark") },
    { id: "light", group: "Do", label: "Show every screen in light", icon: <Sun size={16} />, words: "theme mode", run: () => setScheme(ids, "light") },
    { id: "panels", group: "Do", label: "Hide or show the panels", keys: "mod+\\", icon: <Sidebar size={16} />, run: togglePanels },
    { id: "keys", group: "Do", label: "Shortcuts", keys: "?", icon: <Keyboard size={16} />, words: "help keyboard", run: () => set({ helpOpen: true }) },
    { id: "splaydark", group: "Do", label: "Make Splay dark", icon: <Moon size={16} />, words: "theme", run: () => setTheme("dark") },
    { id: "splaylight", group: "Do", label: "Make Splay light", icon: <Sun size={16} />, words: "theme", run: () => setTheme("light") },
    { id: "open", group: "Do", label: "Open another app", icon: <FolderOpen size={16} />, words: "project folder close", run: () => void close() },
    ...project.tokens.filter(t => t.group === "color").map(t => ({ id: `t${t.name}`, group: "Theme", label: shortToken(t.name), note: `${valueOn(t, scheme)}, in your code ${t.uses === 1 ? "once" : `${t.uses} times`}`, icon: <span className="block size-4 rounded-[4px] shadow-[inset_0_0_0_1px_var(--edge)]" style={{ background: String(valueOn(t, scheme)) }} />, words: "colour color token", run: () => { set({ left: "theme", leftOpen: true }); requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-token="${t.name}"]`)?.click()) } })),
    ...boards.flatMap(b => flatten(layers[b.id] ?? []).filter(l => l.level.text).map(l => ({ id: `l${b.id}${l.level.key}`, group: "Words on screen", label: l.level.text!, note: project.screens.find(s => s.id === b.screen)?.title, icon: <TextT size={16} />, run: () => { selectLayer(b.id, l.level.key); setTimeout(showSelection, 30) } }))),
    { id: "palette", group: "Do", label: "Change the theme", icon: <Palette size={16} />, words: "colours tokens", run: () => set({ left: "theme", leftOpen: true }) },
  ]
}

/** Better matches first: the start of the name, then the start of a word, then anywhere. */
const score = (e: Entry, q: string) => { const l = e.label.toLowerCase(), all = `${l} ${e.note?.toLowerCase() ?? ""} ${e.words ?? ""}`; return l.startsWith(q) ? 3 : l.includes(` ${q}`) ? 2 : q.split(/\s+/).every(w => all.includes(w)) ? 1 : 0 }
const ORDER = ["Screens", "Do", "Theme", "Words on screen"], EACH: Record<string, number> = { Screens: 6, Do: 6, Theme: 5, "Words on screen": 5 }

/** Finds any screen, colour, words or action. */
export function CommandMenu() {
  const open = useStudio(s => s.commandOpen)
  return (
    <Dialog.Root open={open} onOpenChange={commandOpen => set({ commandOpen })}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-ink/20 transition-opacity duration-150 data-[ending-style]:opacity-0 data-[starting-style]:opacity-0 dark:bg-desk/60" />
        <Dialog.Popup aria-label="Find anything" className="afloat pop fixed top-[14vh] left-1/2 z-50 w-[580px] max-w-[calc(100vw-24px)] -translate-x-1/2 overflow-hidden rounded-xl bg-raise shadow-lift outline-none"><Search /></Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

function Search() {
  const [query, setQuery] = useState(""), [at, setAt] = useState(0), all = useMemo(everything, []), list = useRef<HTMLDivElement>(null), q = query.trim().toLowerCase()
  const found = useMemo(() => {
    const hits = q ? all.map(e => ({ e, s: score(e, q) })).filter(x => x.s).sort((a, b) => b.s - a.s).map(x => x.e) : all.filter(e => e.group === "Screens" || e.group === "Do")
    return ORDER.map(name => ({ name, items: hits.filter(e => e.group === name).slice(0, q ? EACH[name] : name === "Screens" ? 5 : 7) })).filter(g => g.items.length)
  }, [q, all])
  const flat = found.flatMap(g => g.items), run = (e?: Entry) => { if (!e) return; set({ commandOpen: false }); setTimeout(e.run, 20) }
  useEffect(() => setAt(0), [q])
  useEffect(() => { list.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" }) }, [at])

  return (
    <div onKeyDown={e => { if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setAt(i => (i + (e.key === "ArrowDown" ? 1 : -1) + flat.length) % Math.max(1, flat.length)) } if (e.key === "Enter") { e.preventDefault(); run(flat[at]) } }}>
      <label className="flex h-13 items-center gap-3 border-b border-line px-4"><MagnifyingGlass size={18} className="text-ink-3" /><input autoFocus role="combobox" aria-expanded aria-controls="found" aria-activedescendant={flat[at]?.id} value={query} onChange={e => setQuery(e.target.value)} placeholder="Find a screen, a colour or some words" className="min-w-0 flex-1 bg-transparent text-lg font-medium outline-none" /></label>
      <div ref={list} id="found" role="listbox" className="max-h-[52vh] overflow-y-auto p-1.5">
        {found.map(g => (
          <div key={g.name} role="group" aria-label={g.name}>
            <div className="px-2.5 pt-2 pb-1 text-xs text-ink-3">{g.name}</div>
            {g.items.map(e => { const i = flat.indexOf(e); return (
              <div key={e.id} id={e.id} role="option" aria-selected={i === at} onPointerMove={() => setAt(i)} onClick={() => run(e)} className={cx("flex h-9 items-center gap-2.5 rounded-md px-2.5 text-base font-medium", i === at && "bg-well")}>
                <span className="grid w-5 place-items-center text-ink-2">{e.icon}</span><span className="truncate">{e.label}</span>{e.note && <span className="narrow shrink-0 text-sm text-ink-3">{e.note}</span>}{e.keys && <span className="ml-auto"><Keys keys={e.keys} /></span>}
              </div>
            ) })}
          </div>
        ))}
        {!flat.length && <p className="px-2.5 py-5 text-base text-ink-2">Nothing here is called that.</p>}
      </div>
    </div>
  )
}
