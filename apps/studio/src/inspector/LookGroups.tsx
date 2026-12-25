import type { ElementInfo, Token } from "@splay/protocol"

import { Scale } from "../components/Scale"
import { Segmented } from "../components/Segmented"
import { TextField } from "../components/TextField"
import { cx } from "../lib/cx"
import { entry, fontFile, num, stops } from "../lib/styles"
import { commit, preview } from "../state/edit"
import { useStudio, useTokens } from "../state/store"
import { ColourRow } from "./ColourRow"
import { TextAlignGlyph } from "./glyphs"
import { Group, Row } from "./Row"

export function TypeGroup({ info }: { info: ElementInfo }) {
  const tokens = useTokens(), computed = useStudio(s => s.computed), size = entry(info, "fontSize"), set = entry(info, "fontWeight"), font = fontFile(computed.fontFamily), weight = set || !font ? String(set?.value ?? computed.fontWeight ?? "400") : undefined, drawn = parseFloat(String(computed.fontSize))
  return (
    <Group title="Type">
      <ColourRow info={info} prop="color" label="Colour" />
      <Row label="Size" prop="fontSize"><Scale label="Text size" min={10} value={size && num(size)} drawn={Number.isFinite(drawn) ? Math.round(drawn) : undefined} token={size?.token} stops={stops(tokens, "type")} max={56} onTry={v => preview({ fontSize: v })} onPick={v => void commit({ fontSize: v })} /></Row>
      <Row label="Weight" prop="fontWeight">
        <div role="group" aria-label="Weight" className="flex h-8 rounded-md bg-well p-0.5">
          {["400", "500", "600", "700", "800"].map(w => <button key={w} aria-label={`Weight ${w}`} aria-pressed={weight === w} onPointerEnter={() => preview({ fontWeight: w })} onPointerLeave={() => preview({ fontWeight: set?.value ?? null })} onClick={() => void commit({ fontWeight: w })} className={cx("tap flex-1 rounded-sm text-base", weight === w ? "bg-lifted shadow-lift-sm" : "text-ink-3 hover:text-ink")} style={{ fontWeight: w }}>Aa</button>)}
        </div>
      </Row>
      {!weight && font && <p className="pl-[70px] text-xs text-ink-2" data-font>Its weight is in the font, <b className="font-semibold">{font}</b>.</p>}
      <NumberRow info={info} prop="lineHeight" label="Line height" min={0} />
      <NumberRow info={info} prop="letterSpacing" label="Letters" min={-10} step={0.1} />
      <Row label="Align" prop="textAlign"><Segmented label="Text align" value={String(entry(info, "textAlign")?.value ?? computed.textAlign ?? "left").replace("start", "left").replace("end", "right")} onChange={v => void commit({ textAlign: v })} choices={["left", "center", "right"].map(v => ({ value: v, label: v[0]!.toUpperCase() + v.slice(1), icon: <TextAlignGlyph to={v} /> }))} /></Row>
    </Group>
  )
}

function NumberRow({ info, prop, label, min, step = 1 }: { info: ElementInfo; prop: string; label: string; min: number; step?: number }) {
  const e = entry(info, prop), drawn = parseFloat(String(useStudio(s => s.computed[prop])))
  return <Row label={label} prop={prop}><TextField label={label} value={e ? String(e.value) : ""} placeholder={Number.isFinite(drawn) ? String(Math.round(drawn * 10) / 10) : "Automatic"} number={{ min, step, onTry: n => preview({ [prop]: n }) }} onCommit={v => void commit({ [prop]: v === "" ? null : parseFloat(v) })} /></Row>
}

export function SurfaceGroup({ info }: { info: ElementInfo }) {
  const tokens = useTokens(), corners = entry(info, "borderRadius"), edge = entry(info, "borderWidth")
  const setEdge = (v: string) => void commit(v === "0" ? { borderWidth: null, borderColor: null } : { borderWidth: Number(v), ...(!entry(info, "borderColor") && { borderColor: lineToken(tokens) }) })
  return (
    <Group title="Surface">
      <ColourRow info={info} prop="backgroundColor" label="Fill" />
      <Row label="Corners" prop="borderRadius"><Scale label="Corners" value={corners && num(corners)} token={corners?.token} stops={stops(tokens, "radius")} max={40} onTry={v => preview({ borderRadius: v })} onPick={v => void commit({ borderRadius: v })} /></Row>
      <Row label="Edge" prop="borderWidth"><Segmented label="Edge width" words value={String(num(edge))} onChange={setEdge} choices={["0", "1", "2", "3"].map(v => ({ value: v, label: v === "0" ? "None" : v }))} /></Row>
      {num(edge) > 0 && <ColourRow info={info} prop="borderColor" label="Edge colour" />}
    </Group>
  )
}
const lineToken = (tokens: Token[]) => { const t = tokens.find(x => x.group === "color" && /line|border|edge/i.test(x.name)); return t ? { token: t.name } : "#00000022" }

const SHADOWS = [{ name: "None", value: null }, { name: "Close", value: "0 1px 3px rgba(0, 0, 0, 0.14)" }, { name: "Raised", value: "0 8px 20px rgba(0, 0, 0, 0.14)" }, { name: "Floating", value: "0 18px 40px rgba(0, 0, 0, 0.22)" }]
/** The same shadow at the size of a thumbnail, dark enough to tell apart. */
const small = (shadow: string) => shadow.replace(/(\d+)px/g, (_, n: string) => `${Math.round(Number(n) / 3)}px`).replace(/0?\.\d+\)/, "0.4)")

export function EffectsGroup({ info }: { info: ElementInfo }) {
  const all = useTokens(), opacity = entry(info, "opacity"), shadow = entry(info, "boxShadow"), themed = all.filter(t => t.group === "shadow").slice(0, 1)
  const choices = [
    ...SHADOWS.map(s => ({ ...s, give: s.value as string | null | { token: string }, on: s.value === null ? !shadow || shadow.value === "none" : shadow?.value === s.value && !shadow.token })),
    ...themed.map(t => ({ name: "From the theme", value: String(t.value), give: { token: t.name }, on: shadow?.token === t.name })),
  ]
  return (
    <Group title="Effects">
      <Row label="Opacity" prop="opacity"><Scale label="Opacity" value={Math.round((opacity ? num(opacity, 1) : 1) * 100)} stops={[]} max={100} onTry={v => preview({ opacity: Number(v) / 100 })} onPick={v => void commit({ opacity: Number(v) >= 100 ? null : Number(v) / 100 })} /></Row>
      <Row label="Shadow" prop="boxShadow" tall>
        <div role="group" aria-label="Shadow" className="grid auto-cols-fr grid-flow-col gap-1 rounded-md bg-well p-1">
          {choices.map(s => <button key={s.name} aria-pressed={s.on} aria-label={s.name} title={s.name} onPointerEnter={() => preview({ boxShadow: s.value ?? "none" })} onPointerLeave={() => preview({ boxShadow: shadow?.value ?? "none" })} onClick={() => void commit({ boxShadow: s.give })} className={cx("tap grid h-9 place-items-center rounded-sm", s.on ? "bg-lifted shadow-lift-sm" : "hover:bg-well-2")}><span className="size-4 rounded-[4px] bg-white" style={{ boxShadow: s.value ? small(s.value) : "inset 0 0 0 1px oklch(0 0 0 / 0.2)" }} /></button>)}
        </div>
      </Row>
    </Group>
  )
}
