import { useState } from "react"

import type { Project, Screen } from "@splay/protocol"
import { ArrowRight, CaretUpDown, DeviceMobile, DeviceTablet, Moon, Plus, Sun, X } from "@phosphor-icons/react"

import { PRESENTATION } from "../canvas/Labels"
import { showBoard } from "../canvas/Canvas"
import { Button, IconButton } from "../components/Button"
import { Fan } from "../components/Fan"
import { Menu, MenuItem } from "../components/Menu"
import { Segmented } from "../components/Segmented"
import { TextField } from "../components/TextField"
import { deviceOf, DEVICES } from "../state/devices"
import { addState, removeState, setDevice, setParams, setScheme } from "../state/project"
import { selectBoard } from "../state/selection"
import { set, useStudio, type Board } from "../state/store"
import { Palette, TypeScale } from "./AppLook"
import { Group } from "./Row"

/** Nothing selected: the screen's own settings, or the whole app's when you're looking at all of it. */
export function ScreenPanel() {
  const project = useStudio(s => s.project), board = useStudio(s => s.boards.find(b => b.id === s.active)), screen = project?.screens.find(s => s.id === board?.screen)
  if (!project) return null
  return <div className="h-full overflow-y-auto" data-scrolls>{board && screen ? <OneScreen project={project} screen={screen} board={board} /> : <WholeApp project={project} />}</div>
}

function OneScreen({ project, screen, board }: { project: Project; screen: Screen; board: Board }) {
  const frame = useStudio(s => s.frames[board.id]), boards = useStudio(s => s.boards), states = boards.filter(b => b.screen === screen.id), device = deviceOf(board.device), section = project.sections.find(s => s.id === screen.section), out = project.links.filter(l => l.from === screen.id), back = project.links.filter(l => l.to === screen.id)
  return (
    <>
      <header className="px-3.5 pt-3 pb-3.5">
        <h2 className="truncate text-xl font-bold tracking-tight">{screen.title}</h2>
        <p className="mt-1 flex items-center gap-1.5 text-sm text-ink-2" title={screen.id}><span style={{ color: `var(--fan-ink-${section?.hue ?? -1})` }}>{PRESENTATION[screen.presentation].icon(14)}</span>{PRESENTATION[screen.presentation].name} in {section?.name}</p>
      </header>
      <Group title="Look at it as">
        <Line label="Device">
          <Menu align="end" trigger={<button className="tap flex h-7 w-full items-center gap-2 rounded-md bg-well px-2 text-sm font-semibold hover:bg-well-2"><DeviceMobile size={15} className="text-ink-2" /><span className="flex-1 truncate text-left">{device.name}</span><CaretUpDown size={12} className="text-ink-3" /></button>}>
            {DEVICES.map(d => <MenuItem key={d.id} icon={d.id === "ipad" ? <DeviceTablet size={15} /> : <DeviceMobile size={15} />} checked={d.id === device.id} note={`${d.width} × ${d.height}`} onClick={() => setDevice([board.id], d.id)}>{d.name}</MenuItem>)}
          </Menu>
        </Line>
        <Line label="Theme">{frame?.lockedScheme ? <p className="text-sm text-ink-2">Always {frame.lockedScheme}, set in app.json</p> : <Segmented label="App theme" words value={board.scheme} onChange={v => setScheme([board.id], v)} choices={[{ value: "light", label: "Light", icon: <Sun size={14} /> }, { value: "dark", label: "Dark", icon: <Moon size={14} /> }]} />}</Line>
      </Group>
      {screen.params.length > 0 && <States screen={screen} board={board} states={states} />}
      <Group title="Check it against iOS">
        {frame?.nativeOnly?.length ? <ul className="flex flex-col gap-1.5 text-sm">{frame.nativeOnly.map(p => <li key={p.name}><b className="font-semibold">{p.name}</b> <span className="text-ink-2">{p.reason}</span></li>)}</ul> : <p className="text-sm text-ink-2">This is the web version. The simulator shows the native one.</p>}
        <Button onClick={() => set({ comparing: board.id })}>Compare with the simulator</Button>
      </Group>
      {(out.length > 0 || back.length > 0) && <Group title="Where it leads">
        <div className="-mx-1.5 flex flex-col">
          {out.map(l => <Way key={`o${l.to}`} project={project} id={l.to} />)}
          {back.map(l => <Way key={`b${l.from}`} project={project} id={l.from} back />)}
        </div>
      </Group>}
    </>
  )
}

const Line = ({ label, children }: { label: string; children: React.ReactNode }) => <div className="grid grid-cols-[64px_1fr] items-center gap-x-1.5"><span className="truncate text-sm">{label}</span>{children}</div>

function Way({ project, id, back }: { project: Project; id: string; back?: boolean }) {
  const screen = project.screens.find(s => s.id === id), hue = project.sections.find(s => s.id === screen?.section)?.hue ?? -1
  return screen && <button onClick={() => { selectBoard(id); showBoard(id) }} className="tap flex h-7 items-center gap-2 rounded-md px-1.5 text-left text-sm font-medium hover:bg-well"><ArrowRight size={13} style={{ color: `var(--fan-ink-${hue})`, rotate: back ? "180deg" : undefined }} /><span className="flex-1 truncate">{screen.title}</span><span className="text-xs text-ink-3">{back ? "opens this" : "opens from here"}</span></button>
}

/** One route, several states: a calm beach beside a rough one. */
function States({ screen, board, states }: { screen: Screen; board: Board; states: Board[] }) {
  const values = (b: Board) => b.params ?? Object.fromEntries(screen.params.map(p => [p.name, p.example])), [adding, setAdding] = useState(false)
  return (
    <Group title="States" action={<IconButton label="Show another state beside it" className="size-6" onClick={() => setAdding(true)}><Plus size={14} /></IconButton>}>
      {screen.params.map(p => <Line key={p.name} label={p.name}><TextField label={`Example ${p.name}`} value={values(board)[p.name] ?? ""} suffix={p.guessed && !board.params ? "guessed" : undefined} onCommit={v => { if (v) void setParams(board.id, { ...values(board), [p.name]: v }) }} /></Line>)}
      {adding && <Line label="Beside it"><TextField label="Another example" value="" placeholder={`Another ${screen.params.at(-1)!.name}`} onCommit={v => { setAdding(false); if (v) addState(screen.id, { ...values(board), [screen.params.at(-1)!.name]: v }) }} /></Line>}
      {states.length > 1 && <div className="-mx-1.5 flex flex-col">{states.map(b => (
        <div key={b.id} className={`flex h-7 items-center gap-2 rounded-md px-1.5 ${b.id === board.id ? "bg-pick-soft" : "hover:bg-well"}`}>
          <button className="flex min-w-0 flex-1 items-center gap-2 text-left text-sm font-medium" onClick={() => selectBoard(b.id)}><Fan count={b.extra ? 1 : states.length} open size={15} /><span className="truncate">{Object.values(values(b)).join(", ")}</span></button>
          {b.extra && <IconButton label="Take it off the canvas" className="size-5" onClick={() => removeState(b.id)}><X size={11} /></IconButton>}
        </div>
      ))}</div>}
    </Group>
  )
}

function WholeApp({ project }: { project: Project }) {
  const locked = useStudio(s => Object.values(s.frames).find(f => f.lockedScheme)?.lockedScheme), boards = useStudio(s => s.boards), ids = boards.map(b => b.id), scheme = boards.every(b => b.scheme === "dark") ? "dark" : boards.every(b => b.scheme === "light") ? "light" : undefined, device = boards.every(b => b.device === boards[0]?.device) ? boards[0]?.device : undefined
  return (
    <>
      <header className="px-3.5 pt-3 pb-3.5"><h2 className="text-xl font-bold tracking-tight">{project.name}</h2><p className="mt-1 text-sm text-ink-2">{project.screens.length} screens in {project.sections.length} {project.sections.length === 1 ? "part" : "parts"}{project.expoVersion && `, Expo ${project.expoVersion.split(".")[0]}`}</p></header>
      <Group title="Every screen">
        <Line label="Theme">{locked ? <p className="text-sm text-ink-2">Always {locked}, set in app.json</p> : <Segmented label="App theme for every screen" words value={scheme} onChange={v => setScheme(ids, v)} choices={[{ value: "light", label: "Light", icon: <Sun size={14} /> }, { value: "dark", label: "Dark", icon: <Moon size={14} /> }]} />}</Line>
        <Line label="Device">
          <Menu align="end" trigger={<button className="tap flex h-7 w-full items-center gap-2 rounded-md bg-well px-2 text-sm font-semibold hover:bg-well-2"><DeviceMobile size={15} className="text-ink-2" /><span className="flex-1 truncate text-left">{device ? deviceOf(device).name : "Mixed"}</span><CaretUpDown size={12} className="text-ink-3" /></button>}>
            {DEVICES.map(d => <MenuItem key={d.id} icon={d.id === "ipad" ? <DeviceTablet size={15} /> : <DeviceMobile size={15} />} checked={d.id === device} note={`${d.width} × ${d.height}`} onClick={() => setDevice(ids, d.id)}>{d.name}</MenuItem>)}
          </Menu>
        </Line>
      </Group>
      <Palette />
      <TypeScale />
      <p className="border-t border-line px-3.5 py-3 text-sm text-ink-2">Click anything on a screen to change it. <button onClick={() => set({ helpOpen: true })} className="font-semibold text-ink underline decoration-line-2 underline-offset-2 hover:decoration-ink">Every shortcut</button></p>
    </>
  )
}
