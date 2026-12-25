import { useEffect, useState } from "react"

import type { ElementInfo } from "@splay/protocol"

import { Segmented } from "../components/Segmented"
import { TextField } from "../components/TextField"
import { entry } from "../lib/styles"
import { commit, preview } from "../state/edit"
import { infoOf } from "../state/selection"
import { useStudio } from "../state/store"
import { FillGlyph, FixedGlyph, HugGlyph } from "./glyphs"
import { Group, Row } from "./Row"

type Mode = "fixed" | "fill" | "hug"

/** Width and height, as what they do first and a number second. */
export function SizeGroup({ info }: { info: ElementInfo }) {
  const [parent, setParent] = useState<ElementInfo | null>(null), { file, index, hash } = info.parent ?? {}
  useEffect(() => {
    let on = true
    setParent(null)
    if (info.parent) void infoOf(info.parent).then(p => { if (on) setParent(p) }, () => {})
    return () => { on = false }
  }, [file, index, hash])
  return <Group title="Size"><Axis axis="width" info={info} parent={parent} /><Axis axis="height" info={info} parent={parent} /></Group>
}

function Axis({ axis, info, parent }: { axis: "width" | "height"; info: ElementInfo; parent: ElementInfo | null }) {
  const measured = useStudio(s => Math.round(s.selection[0]?.rect[axis] ?? 0)), across = entry(parent, "alignItems")
  const main = (axis === "width") === (entry(parent, "flexDirection")?.value === "row"), stretched = !across || across.value === "stretch", e = entry(info, axis), self = entry(info, "alignSelf")?.value, tall = axis === "height"
  const mode: Mode = e ? "fixed" : main ? (entry(info, "flex") ? "fill" : "hug") : self === "stretch" || (!self && stretched) ? "fill" : "hug"
  const change = (to: Mode) => void commit(to === "fixed" ? { [axis]: measured } : main ? { [axis]: null, flex: to === "fill" ? 1 : null } : { [axis]: null, alignSelf: to === "fill" ? (stretched ? null : "stretch") : "flex-start" })
  return (
    <Row label={tall ? "Height" : "Width"} prop={axis}>
      <div className="flex gap-1.5">
        <Segmented className="flex-1" label={tall ? "Height behaviour" : "Width behaviour"} value={mode} onChange={change} choices={[{ value: "hug", label: "Fit what’s inside", icon: <HugGlyph tall={tall} /> }, { value: "fill", label: "Fill the space", icon: <FillGlyph tall={tall} /> }, { value: "fixed", label: "Set size", icon: <FixedGlyph tall={tall} /> }]} />
        <TextField label={tall ? "Height" : "Width"} value={String(e?.value ?? measured)} className="w-[62px]" number={{ min: 0, onTry: n => preview({ [axis]: n }) }} onCommit={v => { const n = parseFloat(v); if (Number.isFinite(n)) void commit({ [axis]: v.endsWith("%") ? v : n }) }} />
      </div>
    </Row>
  )
}
