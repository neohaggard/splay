import type { ElementInfo } from "@splay/protocol"

import { Scale } from "../components/Scale"
import { Segmented } from "../components/Segmented"
import { cx } from "../lib/cx"
import { entry, num, stops } from "../lib/styles"
import { commit, preview } from "../state/edit"
import { useTokens } from "../state/store"
import { FlowGlyph, WrapGlyph } from "./glyphs"
import { Group, Row } from "./Row"

const ENDS = ["flex-start", "center", "flex-end"] as const

/** How the things inside are arranged. */
export function LayoutGroup({ info }: { info: ElementInfo }) {
  const tokens = useTokens(), row = entry(info, "flexDirection")?.value === "row", gap = entry(info, "gap"), along = String(entry(info, "justifyContent")?.value ?? "flex-start"), across = String(entry(info, "alignItems")?.value ?? "stretch"), wraps = entry(info, "flexWrap")?.value === "wrap"
  return (
    <Group title="Layout">
      <Row label="Direction" prop="flexDirection">
        <Segmented label="Direction" words value={row ? "row" : "column"} onChange={v => void commit({ flexDirection: v })} choices={[{ value: "column", label: "Down", icon: <FlowGlyph row={false} /> }, { value: "row", label: "Across", icon: <FlowGlyph row /> }]} />
      </Row>
      <Row label="Align" prop={entry(info, "alignItems") ? "alignItems" : "justifyContent"} tall>
        <div className="flex gap-1.5">
          <AlignPad row={row} along={along} across={across} />
          <div className="flex flex-1 flex-col gap-1">
            <Choice on={along === "space-between"} onClick={() => void commit({ justifyContent: along === "space-between" ? "flex-start" : "space-between" })}>Spread apart</Choice>
            <Choice on={across === "stretch"} onClick={() => void commit({ alignItems: across === "stretch" ? "flex-start" : "stretch" })}>Stretch</Choice>
            <Choice on={wraps} onClick={() => void commit({ flexWrap: wraps ? null : "wrap" })}><WrapGlyph />Wrap</Choice>
          </div>
        </div>
      </Row>
      <Row label="Gap" prop="gap"><Scale label="Gap" value={gap && num(gap)} token={gap?.token} stops={stops(tokens, "space")} max={48} onTry={v => preview({ gap: v })} onPick={v => void commit({ gap: v })} /></Row>
    </Group>
  )
}

function Choice({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button aria-pressed={on} onClick={onClick} className={cx("tap flex h-6 items-center gap-1 rounded-sm px-2 text-left text-xs font-medium", on ? "bg-lifted text-ink shadow-lift-sm" : "bg-well text-ink-3 hover:text-ink")}>{children}</button>
}

const DOWN = { "flex-start": "Top", center: "Middle", "flex-end": "Bottom" }, OVER = { "flex-start": "left", center: "centre", "flex-end": "right" }

/** Nine places the contents can sit. The chosen one draws them there, in the direction they flow. */
function AlignPad({ row, along, across }: { row: boolean; along: string; across: string }) {
  return (
    <div role="group" aria-label="Alignment" className="grid size-20 shrink-0 grid-cols-3 rounded-md bg-well p-1">
      {ENDS.flatMap(y => ENDS.map(x => {
        const main = row ? x : y, cross = row ? y : x, on = (along === main || along === "space-between") && (across === cross || across === "stretch"), only = along === main && across === cross
        return (
          <button key={x + y} aria-pressed={only} aria-label={`${DOWN[y]} ${OVER[x]}`} onClick={() => void commit({ justifyContent: main, alignItems: cross })} className="tap grid place-items-center rounded-[4px] hover:bg-well-2">
            {on ? <span className={cx("flex gap-[2px]", !row && "flex-col", cross === "center" ? "items-center" : cross === "flex-end" ? "items-end" : "items-start")}>{[9, 13, 6].map((n, i) => <span key={i} className={cx("rounded-[1px]", only ? "bg-ink" : "bg-ink-3")} style={row ? { width: 2.5, height: n } : { height: 2.5, width: n }} />)}</span> : <span className="size-[3px] rounded-full bg-line-2" />}
          </button>
        )
      }))}
    </div>
  )
}
