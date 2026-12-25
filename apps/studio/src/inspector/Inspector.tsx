import { useEffect, useState } from "react"

import type { ElementInfo } from "@splay/protocol"
import { Copy, DotsThree, Columns, Rows, Trash } from "@phosphor-icons/react"

import { Button } from "../components/Button"
import { Fan } from "../components/Fan"
import { Menu, MenuItem, MenuRule } from "../components/Menu"
import { Segmented } from "../components/Segmented"
import { parseId } from "../lib/ids"
import { roleOf } from "../lib/styles"
import { duplicate, remove, scopeOf, setScope, sharedBy, showPlaces, wrap } from "../state/edit"
import { layerName } from "../state/names"
import { infoOf, selectChild } from "../state/selection"
import { useStudio } from "../state/store"
import { CodePeek, markInspectorMounted } from "./CodePeek"
import { ContentGroup, PropsGroup } from "./ContentGroups"
import { LayoutGroup } from "./LayoutGroup"
import { EffectsGroup, SurfaceGroup, TypeGroup } from "./LookGroups"
import { ScreenPanel } from "./ScreenPanel"
import { SizeGroup } from "./SizeGroup"
import { SpacingGroup } from "./SpacingGroup"
import { WhenSwitch } from "./WhenSwitch"

/** The right side: everything you can change about what's selected, or about the screen when nothing is. */
export function Inspector() {
  const info = useStudio(s => s.info), count = useStudio(s => s.selection.length)
  if (!count) return <ScreenPanel />
  if (!info) return <div className="p-4 text-sm text-ink-3">Reading the code</div>
  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto" data-scrolls>
        <Heading info={info} count={count} />
        <Editable info={info} many={count > 1} />
      </div>
      {count === 1 && <CodePeek info={info} />}
    </div>
  )
}

/** Which groups make sense for this kind of element, the ones people reach for first at the top. Words and options belong to one element, so they go when several are selected. */
function Editable({ info, many }: { info: ElementInfo; many: boolean }) {
  const role = roleOf(info)
  return (
    <>
      {role === "text" && !many && <ContentGroup info={info} />}
      {info.component && !many && <PropsGroup info={info} />}
      {role === "text" && <TypeGroup info={info} />}
      {role === "box" && <LayoutGroup info={info} />}
      {role !== "closed" && <SpacingGroup info={info} />}
      {(role === "box" || role === "picture") && <><SizeGroup info={info} /><SurfaceGroup info={info} /></>}
      {role !== "closed" && <EffectsGroup info={info} />}
      {info.styleNotes?.map(n => <p key={n} className="border-t border-line px-3.5 py-3 text-xs text-ink-2">{n}</p>)}
    </>
  )
}

function Heading({ info, count }: { info: ElementInfo; count: number }) {
  const level = useStudio(s => s.selection.at(-1)!)
  useEffect(markInspectorMounted, [info.ref.file, info.ref.index])
  return (
    <header className="px-3.5 pt-3 pb-3.5">
      <div className="flex items-start gap-1">
        <h2 className="min-w-0 flex-1 truncate pt-0.5 text-xl font-bold tracking-tight" title={layerName(level, info)}>{count > 1 ? `${count} elements` : layerName(level, info)}</h2>
        {count === 1 && (
          <Menu align="end" trigger={<button aria-label="More" className="tap grid size-7 place-items-center rounded-md text-ink-2 hover:bg-well hover:text-ink data-[popup-open]:bg-well"><DotsThree size={18} weight="bold" /></button>}>
            <MenuItem icon={<Copy size={15} />} keys="mod+d" onClick={duplicate}>Duplicate</MenuItem>
            <MenuItem icon={<Columns size={15} />} onClick={() => wrap("row")}>Wrap in a row</MenuItem>
            <MenuItem icon={<Rows size={15} />} onClick={() => wrap("column")}>Wrap in a column</MenuItem>
            <MenuRule />
            <MenuItem icon={<Trash size={15} />} keys="backspace" danger onClick={remove}>Remove</MenuItem>
          </Menu>
        )}
      </div>
      {count === 1 && <WhenSwitch />}
      {count === 1 ? <Many info={info} /> : <p className="mt-1 text-sm text-ink-2">Changes go to each one by itself.</p>}
    </header>
  )
}

/** When this one thing is really many, says so first, because it decides what an edit will do. */
function Many({ info }: { info: ElementInfo }) {
  const part = usePartOf()
  const shared = sharedBy(info, []), scope = useStudio(s => (shared ? s.scopes[`${info.ref.file}:${shared.sheet}`] : undefined)), entry = info.styles.find(s => s.sheet === shared?.sheet)
  if (info.component && roleOf(info) === "closed") return (
    <Note count={info.component.uses} title={`Component, used in ${info.component.uses} ${info.component.uses === 1 ? "place" : "places"}`} note={info.repeated ? "Drawn from a list, so every row changes together." : "Changes here are for this place. Go inside to change it everywhere."}>
      <Button className="mt-2 w-full" onClick={selectChild}>Go inside</Button>
    </Note>
  )
  if (shared) return (
    <Note count={shared.count} open={scope !== "one"} title={<>{shared.count} elements share <b className="font-bold">{shared.sheet.replace(/^styles\./, "")}</b></>} onHover={on => void showPlaces(on ? info : null, entry?.prop)}>
      <Segmented className="mt-2" label="What to change" words value={scope ?? scopeOf(info, shared.sheet) ?? ("" as "one")} onChange={v => setScope(info, shared.sheet, v)} choices={[{ value: "shared", label: `All ${shared.count}` }, { value: "one", label: "Just this one" }]} />
    </Note>
  )
  if (part) return <Note count={part.uses} title={<>Part of <b className="font-bold">{part.name}</b>, used in {part.uses} places</>} note="How it looks changes in all of them." />
  if (info.repeated) return <Note count={5} title="One line of code, many rows" note="These come from a list, so every row changes together." />
  return null
}

/** The closest component the selection was written in that more than one place uses. A part of a part counts too. */
function usePartOf() {
  const owners = useStudio(s => s.selection[0]?.through?.owners.map(o => o.id).join("\n")), [part, setPart] = useState<ElementInfo["component"]>()
  useEffect(() => {
    let on = true
    setPart(undefined)
    const ids = owners ? owners.split("\n").reverse() : []
    void Promise.all(ids.map(id => infoOf(parseId(id)).catch(() => null))).then(all => { if (on) setPart(all.find(i => (i?.component?.uses ?? 0) > 1)?.component) })
    return () => { on = false }
  }, [owners])
  return part
}

function Note({ count, open = true, title, note, onHover, children }: { count: number; open?: boolean; title: React.ReactNode; note?: string; onHover?: (on: boolean) => void; children?: React.ReactNode }) {
  return (
    <div className="mt-2.5" onPointerEnter={() => onHover?.(true)} onPointerLeave={() => onHover?.(false)}>
      <div className="flex items-center gap-2"><Fan count={count} open={open} size={20} /><div className="text-sm font-medium">{title}</div></div>
      {note && <p className="mt-1 text-xs text-ink-2">{note}</p>}
      {children}
    </div>
  )
}
