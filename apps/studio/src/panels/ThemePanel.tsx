import { useEffect, useState } from "react"

import type { Token } from "@splay/protocol"
import { LockSimple, Moon, Sun, TextAa } from "@phosphor-icons/react"

import { Fan } from "../components/Fan"
import { Segmented } from "../components/Segmented"
import { TextField } from "../components/TextField"
import { TokenColour } from "../components/TokenColour"
import { byFamily, lastPart, readable, shortToken, valueOn } from "../lib/styles"
import { lightUp } from "../state/drawn"
import { commitToken, previewToken } from "../state/edit"
import { useScheme, useTokens } from "../state/store"

const GROUPS: { id: Token["group"]; name: string }[] = [{ id: "color", name: "Colours" }, { id: "space", name: "Spacing" }, { id: "radius", name: "Corners" }, { id: "type", name: "Type" }, { id: "shadow", name: "Shadows" }, { id: "other", name: "Other" }]

/** The app's own design system. Changing one thing here changes every place that uses it. */
export function ThemePanel({ find }: { find: string }) {
  const tokens = useTokens(), dark = tokens.some(t => t.dark !== undefined), scheme = useScheme(), [mode, setMode] = useState<"light" | "dark">(scheme)
  // Shows what the screens show, until someone wants to see the other
  useEffect(() => setMode(scheme), [scheme])
  const shown = tokens.filter(t => t.name.toLowerCase().includes(find))
  if (!tokens.length) return <p className="px-3.5 py-2 text-sm text-ink-2">This app has no theme file that Splay can read, so colours and sizes are written where they’re used.</p>
  if (!shown.length) return <p className="px-3.5 py-2 text-sm text-ink-2">Nothing in the theme is called “{find}”.</p>
  return GROUPS.map(g => {
    const own = shown.filter(t => t.group === g.id)
    if (!own.length) return null
    return (
      <section key={g.id} aria-label={g.name} className="mb-4 px-2.5">
        <div className="mb-1 flex h-7 items-center justify-between px-1"><h3 className="text-sm font-bold">{g.name}</h3>{g.id === "color" && dark && <Segmented label="Which theme" value={mode} onChange={setMode} choices={[{ value: "light", label: "Light colours", icon: <Sun size={13} /> }, { value: "dark", label: "Dark colours", icon: <Moon size={13} /> }]} />}</div>
        {g.id === "color" || g.id === "type" ? byFamily(own).map(([family, all]) => <div key={family} role="group" aria-label={family || g.name} className="mb-2">{family && <h4 className="px-1 pt-1 pb-0.5 text-xs text-ink-2">{family}</h4>}{all.map(t => (g.id === "color" ? <Colour key={t.name} token={t} mode={mode} /> : <Size key={t.name} token={t} />))}</div>) : own.map(t => <Size key={t.name} token={t} />)}
      </section>
    )
  })
}

const Uses = ({ token }: { token: Token }) => <span className="flex shrink-0 items-center gap-1 text-xs text-ink-3" title={`In your code ${token.uses === 1 ? "once" : `${token.uses} times`}`}><Fan count={token.uses} open size={14} />{token.uses}</span>

function Colour({ token, mode }: { token: Token; mode: "light" | "dark" }) {
  const value = String(valueOn(token, mode))
  return <TokenColour token={token} mode={mode}><button data-token={token.name} disabled={!token.editable} onPointerEnter={() => void lightUp(token)} onPointerLeave={() => void lightUp(null)} className="tap flex h-10 w-full items-center gap-2.5 rounded-md px-1 text-left hover:bg-well data-[popup-open]:bg-well"><span className="h-7 w-10 shrink-0 rounded-md shadow-[inset_0_0_0_1px_var(--edge)]" style={{ background: value }} /><span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{shortToken(token.name)}</span><span className="narrow block text-xs leading-[13px] text-ink-3">{value}</span></span><Uses token={token} /></button></TokenColour>
}

/** What a text style is made of, in the inspector's words. */
const TYPE: Record<string, string> = { fontFamily: "Font", fontSize: "Size", fontWeight: "Weight", lineHeight: "Line height", letterSpacing: "Letters" }

function Size({ token }: { token: Token }) {
  const n = typeof token.value === "number" ? token.value : undefined, words = typeof token.value === "string" && token.group === "type" ? token.value : undefined
  return (
    <div data-token={token.name} onPointerEnter={() => void lightUp(token)} onPointerLeave={() => void lightUp(null)} className="flex h-9 items-center gap-2.5 rounded-md px-1 hover:bg-well">
      <span className="grid h-7 w-10 shrink-0 place-items-center overflow-hidden rounded-md text-ink-2"><Picture group={token.group} n={n ?? 0} /></span>
      <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{TYPE[lastPart(token.name)] ?? shortToken(token.name)}</span>{words && <span className="narrow block truncate text-xs leading-[13px] text-ink-3">{readable(words)}</span>}</span>
      <Uses token={token} />
      {n !== undefined && token.editable ? <TextField label={token.name} value={String(n)} className="w-12" number={{ onTry: v => void previewToken(token, v) }} onCommit={v => { const x = parseFloat(v); if (Number.isFinite(x)) void commitToken(token.name, x, "light") }} /> : !words && <LockSimple size={13} className="text-ink-3" aria-label="Can't be edited here" />}
    </div>
  )
}

/** What the number looks like, at its real size when that fits. */
function Picture({ group, n }: { group: Token["group"]; n: number }) {
  if (group === "space") return <span className="flex items-center"><span className="h-4 w-[3px] rounded-full bg-ink-2" /><span className="h-2 bg-pick-soft" style={{ width: Math.min(n, 32) }} /><span className="h-4 w-[3px] rounded-full bg-ink-2" /></span>
  if (group === "radius") return <span className="size-6 translate-1 border-t-[1.75px] border-l-[1.75px] border-current" style={{ borderTopLeftRadius: Math.min(n, 24) }} />
  if (group === "type") return n < 6 ? <TextAa size={15} className="text-ink-3" /> : <span className="leading-none font-bold text-ink" style={{ fontSize: Math.min(n, 26) }}>Aa</span>
  return <span className="size-5 rounded-[5px] bg-white" style={{ boxShadow: "0 3px 8px oklch(0 0 0 / 0.3)" }} />
}
