import { useEffect, useRef, useState, useSyncExternalStore } from "react"

import { ArrowClockwise, ArrowCounterClockwise, CaretDown, CornersOut, CursorClick, Desktop, FolderOpen, GitBranch, GitDiff, HandTap, Image, Keyboard, MagnifyingGlass, MagnifyingGlassMinus, MagnifyingGlassPlus, Moon, Plus, Sidebar, SidebarSimple, SignOut, Square, SquaresFour, Sun, TextT, Rectangle, UserMinus } from "@phosphor-icons/react"

import { showBoard, showSelection } from "../canvas/Canvas"
import { camera } from "../canvas/camera"
import { IconButton } from "../components/Button"
import { Fan } from "../components/Fan"
import { Keys } from "../components/Keys"
import { Menu, MenuItem, MenuLabel, MenuRule } from "../components/Menu"
import { PathText } from "../components/PathText"
import { Segmented } from "../components/Segmented"
import { cx } from "../lib/cx"
import { insert, redo, undo } from "../state/edit"
import { close } from "../state/project"
import { startFresh } from "../state/seed"
import { setMode } from "../state/shortcuts"
import { set, useStudio } from "../state/store"
import { setTheme } from "../state/theme"

const barButton = "tap flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-sm font-semibold hover:bg-well data-[popup-open]:bg-well"
const filled = "bg-well hover:bg-well-2 data-[popup-open]:bg-well-2"

export function TopBar() {
  const { project, mode, canUndo, canRedo, leftOpen, rightOpen } = useStudio()
  if (!project) return null
  return (
    <header className="relative z-30 flex h-11 shrink-0 items-center gap-1 border-b border-line bg-sheet pr-2 pl-[calc(8px+var(--titlebar-x))]">
      <ProjectMenu />
      <IconButton label={leftOpen ? "Hide screens" : "Show screens"} on={leftOpen} onClick={() => set({ leftOpen: !leftOpen, ...(innerWidth < 900 && { rightOpen: false }) })} className="min-[900px]:hidden"><Sidebar size={16} /></IconButton>
      <Menu trigger={<button className={cx(barButton, filled, "ml-1.5 max-sm:hidden")}><Plus size={14} weight="bold" />Insert</button>}>
        <MenuItem icon={<Square size={15} />} onClick={() => void insert("view")}>Box</MenuItem>
        <MenuItem icon={<TextT size={15} />} onClick={() => void insert("text")}>Text</MenuItem>
        <MenuItem icon={<Image size={15} />} onClick={() => void insert("image")}>Picture</MenuItem>
        <MenuItem icon={<Rectangle size={15} />} onClick={() => void insert("button")}>Button</MenuItem>
      </Menu>

      <div className="absolute left-1/2 -translate-x-1/2 max-sm:static max-sm:mx-auto max-sm:translate-0">
        <Segmented label="Mode" words value={mode} onChange={setMode} choices={[{ value: "design", label: "Design", icon: <CursorClick size={14} /> }, { value: "use", label: "Use", icon: <HandTap size={14} /> }]} />
      </div>

      <div className="ml-auto flex items-center gap-0.5 max-sm:ml-0">
        <IconButton label="Undo" keys="mod+z" disabled={!canUndo} onClick={() => void undo()}><ArrowCounterClockwise size={15} /></IconButton>
        <IconButton label="Redo" keys="mod+shift+z" disabled={!canRedo} onClick={() => void redo()} className="max-sm:hidden"><ArrowClockwise size={15} /></IconButton>
        <ChangesButton />
        <button onClick={() => set({ commandOpen: true })} className={cx(barButton, filled, "w-32 text-ink-2 max-md:hidden")}><MagnifyingGlass size={14} /><span className="flex-1 text-left font-medium">Find</span><Keys keys="mod+k" /></button>
        <ZoomMenu />
        <IconButton label={rightOpen ? "Hide settings" : "Show settings"} on={rightOpen} onClick={() => set({ rightOpen: !rightOpen, ...(innerWidth < 900 && { leftOpen: false }) })} className="min-[900px]:hidden"><SidebarSimple size={16} className="-scale-x-100" /></IconButton>
      </div>
    </header>
  )
}

function ProjectMenu() {
  const project = useStudio(s => s.project)!, theme = useStudio(s => s.theme)
  return (
    <Menu trigger={<button aria-label={`${project.name}, menu`} className={cx(barButton, "min-w-0 pl-1.5")}><Fan count={4} open colours size={20} className="[&_rect]:stroke-ink" /><span className="wide truncate text-base font-bold max-sm:hidden">{project.name}</span><CaretDown size={11} className="text-ink-3" /></button>}>
      <MenuLabel><PathText path={project.root} className="max-w-60" /></MenuLabel>
      {project.git && <div className="flex items-center gap-1.5 px-2 pb-1.5 text-xs text-ink-3"><GitBranch size={12} />{project.git.branch}{project.git.dirty > 0 && `, ${project.git.dirty} changed ${project.git.dirty === 1 ? "file" : "files"}`}</div>}
      <MenuRule />
      <MenuItem icon={<FolderOpen size={15} />} onClick={() => void close()}>Open another app</MenuItem>
      <MenuItem icon={<UserMinus size={15} />} onClick={() => void startFresh()}>Start the app as a new user</MenuItem>
      <MenuItem icon={<Keyboard size={15} />} keys="?" onClick={() => set({ helpOpen: true })}>Shortcuts</MenuItem>
      <MenuRule />
      <MenuLabel>Splay’s own look</MenuLabel>
      <MenuItem icon={<Sun size={15} />} checked={theme === "light"} onClick={() => setTheme("light")}>Light</MenuItem>
      <MenuItem icon={<Moon size={15} />} checked={theme === "dark"} onClick={() => setTheme("dark")}>Dark</MenuItem>
      <MenuItem icon={<Desktop size={15} />} checked={theme === "system"} onClick={() => setTheme("system")}>Same as this Mac</MenuItem>
      <MenuRule />
      <MenuItem icon={<SignOut size={15} />} onClick={() => void close()}>Close {project.name}</MenuItem>
    </Menu>
  )
}

function ChangesButton() {
  const changes = useStudio(s => s.changes), open = useStudio(s => s.changesOpen), n = changes.filter(c => !c.undone).length, last = useRef(n), [bump, setBump] = useState(0)
  useEffect(() => { if (n > last.current) setBump(b => b + 1); last.current = n }, [n])
  return (
    <button data-changes aria-label={n ? `Changes, ${n}` : "Changes"} aria-pressed={open} onClick={() => set({ changesOpen: !open })} className={cx(barButton, filled, "mx-1", open && "bg-well-2")}>
      <span key={bump} className={cx("grid", bump > 0 && "animate-[land_320ms_var(--ease-out)]")}><GitDiff size={16} /></span>
      <span className="max-lg:hidden">Changes</span>{n > 0 && <span className="text-ink-2">{n}</span>}
    </button>
  )
}

function ZoomMenu() {
  const zoom = useSyncExternalStore(camera.subscribe, () => Math.round(camera.view.z * 100))
  return (
    <Menu align="end" trigger={<button aria-label={`Zoom, ${zoom}%`} className={cx(barButton, "num w-14 justify-center text-ink-2 max-sm:hidden")}>{zoom}%</button>}>
      <MenuItem icon={<MagnifyingGlassPlus size={15} />} keys="mod+=" onClick={() => camera.zoomTo(camera.view.z * 1.4)}>Zoom in</MenuItem>
      <MenuItem icon={<MagnifyingGlassMinus size={15} />} keys="mod+-" onClick={() => camera.zoomTo(camera.view.z / 1.4)}>Zoom out</MenuItem>
      <MenuItem icon={<Square size={15} />} keys="mod+0" onClick={() => camera.zoomTo(1)}>Real size</MenuItem>
      <MenuRule />
      <MenuItem icon={<SquaresFour size={15} />} keys="shift+1" onClick={() => showBoard()}>See every screen</MenuItem>
      <MenuItem icon={<CornersOut size={15} />} keys="shift+2" onClick={showSelection}>Zoom to selection</MenuItem>
    </Menu>
  )
}
