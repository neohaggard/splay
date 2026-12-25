import { useEffect, useState } from "react"

import type { ElementInfo, PropEntry } from "@splay/protocol"
import { CaretUpDown, LockSimple, Plus } from "@phosphor-icons/react"

import { Words } from "../components/HowTo"
import { Menu, MenuItem } from "../components/Menu"
import { Segmented } from "../components/Segmented"
import { TextField } from "../components/TextField"
import { cx } from "../lib/cx"
import { commitProp, commitText, tryText } from "../state/edit"
import { useStudio } from "../state/store"
import { From } from "./From"
import { Group } from "./Row"

export function ContentGroup({ info }: { info: ElementInfo }) {
  const level = useStudio(s => s.selection[0]), [draft, setDraft] = useState(info.text?.value ?? "")
  // Only when the words themselves are others, so news about the file doesn't wipe what is being typed.
  useEffect(() => setDraft(info.text?.value ?? ""), [info.ref.file, info.ref.index, info.text?.value])
  if (!info.text) return null
  const say = (value: string | null) => level && tryText(level, info, value)
  return (
    <Group title="Words">
      {info.text.editable
        ? <textarea aria-label="Words" value={draft} rows={1} onChange={e => { setDraft(e.target.value); say(e.target.value) }} onBlur={() => { say(null); commitText(draft) }} onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); e.currentTarget.blur() } if (e.key === "Escape") { e.stopPropagation(); setDraft(info.text!.value); say(null) } }} className="tap field-sizing-content block w-full resize-none rounded-md bg-well px-2.5 py-1.5 text-base font-medium outline-none hover:not-focus:bg-well-2 focus:bg-raise focus:shadow-[0_0_0_1.5px_var(--pick)]" />
        : <div className="rounded-md bg-well px-2.5 py-2"><div className="text-base font-medium">{level?.text}</div><div className="mt-1.5 flex gap-1.5 text-xs text-ink-2"><LockSimple size={13} className="mt-0.5 shrink-0" /><span><Words>{info.text.reason ?? ""}</Words></span></div>{info.text.value !== level?.text && <div className="code mt-1 text-ink-2">{info.text.value}</div>}</div>}
      {info.text.from && <From origin={info.text.from} />}
    </Group>
  )
}

const FEW = 3
/** What is passed to a component here, then what it could take as well. */
export function PropsGroup({ info }: { info: ElementInfo }) {
  const [all, setAll] = useState(false), given = info.props.filter(p => !p.unset), more = info.props.filter(p => p.unset), few = more.length <= FEW
  useEffect(() => setAll(false), [info.ref.file, info.ref.index])
  if (!info.props.length) return <Group title="Options"><p className="text-sm text-ink-2">Nothing is passed to it here.</p></Group>
  return (
    <Group title="Options">
      {[...given, ...(few || all ? more : [])].map(p => <Prop key={p.name} prop={p} />)}
      {!few && !all && <button onClick={() => setAll(true)} className="tap -mx-1.5 flex h-7 items-center gap-1.5 rounded-md px-1.5 text-left text-sm font-medium text-ink-2 hover:bg-well hover:text-ink"><Plus size={12} weight="bold" />{more.length} more it can take</button>}
    </Group>
  )
}

function Prop({ prop }: { prop: PropEntry }) {
  const isNumber = typeof prop.value === "number" || prop.unset === "number"
  return (
    <div className="grid grid-cols-[64px_1fr] items-center gap-x-1.5">
      <span className={cx("truncate text-sm", prop.unset && "text-ink-3")} title={prop.name}>{prop.name}</span>
      {!prop.editable ? <div className="flex h-7 min-w-0 items-center gap-1.5 rounded-md bg-well px-2" title="This is worked out in the code."><LockSimple size={12} className="shrink-0 text-ink-3" /><span className="code truncate text-ink-2">{prop.raw}</span></div>
        : typeof prop.value === "boolean" || prop.unset === "switch" ? <Segmented label={prop.name} words value={prop.unset ? undefined : String(prop.value)} onChange={v => commitProp(prop.name, v === "true")} choices={[{ value: "true", label: "Yes" }, { value: "false", label: "No" }]} />
        : prop.choices ? <Choices prop={prop} choices={prop.choices} />
        : <TextField label={prop.name} value={String(prop.value ?? "")} placeholder={prop.unset && "Not set"} onCommit={v => { if (!prop.unset || v !== "") commitProp(prop.name, isNumber ? Number(v) : v) }} {...(isNumber && { number: { onTry: () => {} } })} />}
    </div>
  )
}

/** A prop that only takes a few words offers them, so there is nothing to misspell. */
function Choices({ prop, choices }: { prop: PropEntry; choices: string[] }) {
  return (
    <Menu align="end" trigger={<button aria-label={`${prop.name}, ${prop.unset ? "not set" : prop.value}`} className="tap flex h-7 min-w-0 items-center justify-between gap-1.5 rounded-md bg-well px-2 text-sm font-semibold hover:bg-well-2"><span className={cx("truncate", prop.unset && "font-medium text-ink-3")}>{prop.unset ? "Not set" : String(prop.value)}</span><CaretUpDown size={12} className="shrink-0 text-ink-3" /></button>}>
      {choices.map(c => <MenuItem key={c} icon={null} checked={c === prop.value} onClick={() => { if (c !== prop.value) commitProp(prop.name, c) }}>{c}</MenuItem>)}
    </Menu>
  )
}
