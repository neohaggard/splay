import { useMemo } from "react"

import type { ElementInfo } from "@splay/protocol"
import { Plus } from "@phosphor-icons/react"

import { ColourPanel, type ColourValue } from "../components/ColourPanel"
import { Popover } from "../components/Popover"
import { toHex } from "../lib/colour"
import { entry, shortToken, valueOn } from "../lib/styles"
import { commit, endPreview, preview } from "../state/edit"
import { useSchemeHere, useStudio, useTokens } from "../state/store"
import { Row } from "./Row"

export function ColourRow({ info, prop, label }: { info: ElementInfo; prop: string; label: string }) {
  const all = useTokens(), tokens = useMemo(() => all.filter(t => t.group === "color"), [all]), scheme = useSchemeHere(), e = entry(info, prop), own = tokens.find(t => t.name === e?.token), value = e ? String((own ? valueOn(own, scheme) : e.value) ?? "#000000") : undefined, seen = useStudio(s => s.computed[prop]), drawn = !e && prop === "color" && seen ? toHex(String(seen)) : undefined, give = (v: ColourValue) => ({ [prop]: v })
  return (
    <Row label={label} prop={prop}>
      <Popover title={label} onOpenChange={open => { if (!open) endPreview() }} trigger={
        <button data-colour={prop} aria-label={`${label}, ${e?.token ?? value ?? "not set"}`} className="tap flex h-7 w-full items-center gap-2 rounded-md bg-well pr-2 pl-1 text-left hover:bg-well-2 data-[popup-open]:bg-raise data-[popup-open]:shadow-[0_0_0_1.5px_var(--pick)]">
          {value ? <><span className="h-5 w-7 shrink-0 rounded-[4px] shadow-[inset_0_0_0_1px_var(--edge)]" style={{ background: value }} /><span className="truncate text-sm font-semibold">{e?.token ? shortToken(e.token) : value}</span>{e?.token && <span className="narrow ml-auto text-xs text-ink-3">{value}</span>}</> : drawn ? <><span className="h-5 w-7 shrink-0 rounded-[4px] shadow-[inset_0_0_0_1px_var(--edge)]" style={{ background: drawn }} /><span className="text-sm text-ink-3">{drawn}</span></> : <><Plus size={13} className="ml-1 text-ink-3" /><span className="text-sm text-ink-3">Add</span></>}
        </button>
      }>
        <ColourPanel value={value ?? drawn ?? "#FFFFFF"} token={e?.token} tokens={tokens} scheme={scheme} onTry={v => preview(give(v))} onPick={v => void commit(give(v))} />
      </Popover>
    </Row>
  )
}
