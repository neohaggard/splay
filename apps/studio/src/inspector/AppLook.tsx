import { useMemo } from "react"

import type { Token } from "@splay/protocol"

import { TextField } from "../components/TextField"
import { Name } from "../components/Name"
import { TokenColour } from "../components/TokenColour"
import { inkOn, isVivid } from "../lib/colour"
import { byFamily, readable, shortToken, valueOn } from "../lib/styles"
import { lightUp } from "../state/drawn"
import { commitToken, previewToken } from "../state/edit"
import { useScheme, useTokens } from "../state/store"
import { Group } from "./Row"

const MOST = 12, VIVID = 8

/** The colours an app really uses, one of each: those with character first, greys after, each as wide as its share and always wide enough for its name. Click one to change it everywhere. */
export function Palette() {
  const tokens = useTokens(), scheme = useScheme(), used = useMemo(() => {
    const look = (t: Token) => String(valueOn(t, scheme)), depth = (t: Token) => t.name.split(".").length, seen = new Set<string>()
    const each = tokens.filter(t => t.group === "color" && t.editable).sort((a, b) => b.uses - a.uses || depth(a) - depth(b)).filter(t => { const v = look(t).toLowerCase(); return !seen.has(v) && !!seen.add(v) })
    const vivid = each.filter(t => isVivid(look(t))).slice(0, VIVID)
    return [...vivid, ...each.filter(t => !isVivid(look(t)) && t.uses > 0).slice(0, MOST - vivid.length)]
  }, [tokens, scheme]), names = used.map(t => shortToken(t.name)), called = (t: Token) => (names.filter(n => n === shortToken(t.name)).length > 1 ? t.name.split(".").slice(-2).join(" ") : shortToken(t.name))
  if (used.length < 3) return null
  return (
    <Group title="Its colours">
      <div className="flex flex-wrap overflow-hidden rounded-lg shadow-[0_0_0_1px_var(--line)]" data-palette>
        {used.map(t => { const value = String(valueOn(t, scheme)); return (
          <TokenColour key={t.name} token={t} mode={scheme} side="left">
            <button aria-label={`${t.name}, in your code ${t.uses === 1 ? "once" : `${t.uses} times`}`} onPointerEnter={() => void lightUp(t)} onPointerLeave={() => void lightUp(null)} className="relative flex min-h-[52px] basis-[21%] flex-col justify-between p-1.5 pt-1 text-left outline-offset-[-3px] hover:z-1 data-[popup-open]:z-1" style={{ background: value, color: inkOn(value), flexGrow: Math.sqrt(t.uses) + 1.4 }}>
              <span className="num h-4 text-xs">{t.uses || ""}</span><span className="narrow text-xs leading-[13px] font-semibold"><Name>{called(t)}</Name></span>
            </button>
          </TokenColour>
        ) })}
      </div>
    </Group>
  )
}

const styleOf = (family: string, own: Token[]) => { const at = (key: string) => own.find(t => t.name.endsWith(`.${key}`)); return { name: family.split(" ").slice(1).join(" ") || family, size: at("fontSize"), font: at("fontFamily") } }

/** The app's named text styles, largest first, at their real sizes. */
export function TypeScale() {
  const tokens = useTokens()
  const styles = useMemo(() => byFamily(tokens.filter(t => t.group === "type")).map(([family, own]) => styleOf(family, own)).filter(s => typeof s.size?.value === "number").sort((a, b) => Number(b.size!.value) - Number(a.size!.value)), [tokens])
  if (styles.length < 2) return null
  return (
    <Group title="Its type">
      <div className="-mx-1.5 flex flex-col">
        {styles.map(({ name, size, font }) => (
          <div key={name} onPointerEnter={() => void lightUp(size!)} onPointerLeave={() => void lightUp(null)} className="flex h-8 items-center gap-2.5 rounded-md px-1.5 hover:bg-well">
            <span className="flex w-2 shrink-0 items-center" aria-hidden><span className="block w-[3px] rounded-full bg-ink" style={{ height: Math.min(26, Number(size!.value) / 2) }} /></span>
            <span className="min-w-0 flex-1 truncate text-sm font-semibold">{name}{font && <span className="narrow ml-1.5 font-medium text-ink-3">{readable(String(font.value))}</span>}</span>
            <TextField label={`${name} size`} value={String(size!.value)} className="w-12" number={{ min: 1, onTry: v => void previewToken(size!, v) }} onCommit={v => { const n = parseFloat(v); if (Number.isFinite(n)) void commitToken(size!.name, n, "light") }} />
          </div>
        ))}
      </div>
    </Group>
  )
}
