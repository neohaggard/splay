import type { ElementInfo, StyleEntry, StyleValue, Token } from "@splay/protocol"

export type Side = "Top" | "Right" | "Bottom" | "Left"
export const SIDES: Side[] = ["Top", "Right", "Bottom", "Left"]
const AXIS: Record<Side, "Vertical" | "Horizontal"> = { Top: "Vertical", Bottom: "Vertical", Left: "Horizontal", Right: "Horizontal" }

export const entry = (info: ElementInfo | null, prop: string): StyleEntry | undefined => info?.styles.find(s => s.prop === prop)
/** Which controls make sense. An app's own `<Text variant="title">` is words, and a card that takes a style is a box. */
export const roleOf = (info: ElementInfo): "text" | "box" | "picture" | "closed" =>
  info.text || info.kind === "text" ? "text" : info.kind === "container" ? "box" : info.kind === "component" ? (info.styles.length ? "box" : "closed") : "picture"
export const num = (e?: StyleEntry, fallback = 0): number => { const n = typeof e?.value === "number" ? e.value : parseFloat(String(e?.value ?? "")); return Number.isFinite(n) ? n : fallback }

/** The declaration that decides one side, in the order React Native reads them. */
export const sideEntry = (info: ElementInfo | null, kind: "padding" | "margin", side: Side) => entry(info, `${kind}${side}`) ?? entry(info, `${kind}${AXIS[side]}`) ?? entry(info, kind)
/** What to write a side as: the declaration that has it, or the widest one that wouldn't touch a side that's already set. */
export const sidePropFor = (info: ElementInfo | null, kind: "padding" | "margin", side: Side): string => {
  const set = (s: Side) => sideEntry(info, kind, s), declared = set(side)
  if (declared) return declared.prop
  if (!SIDES.some(set)) return kind
  return SIDES.some(s => AXIS[s] === AXIS[side] && set(s)) ? `${kind}${side}` : `${kind}${AXIS[side]}`
}
/** Which sides move together when that declaration changes. */
export const sidesOf = (kind: "padding" | "margin", prop: string): Side[] => SIDES.filter(s => prop === kind || prop === `${kind}${s}` || prop === `${kind}${AXIS[s]}`)

/** A type token that isn't a font size: line heights and letter spacing sit in the same family. */
const notASize = (t: Token) => t.group === "type" && /(lineHeight|letterSpacing|weight)$/i.test(t.name)
/** The theme's steps for a kind of value, smallest first, one for each size. */
export const stops = (tokens: Token[], group: Token["group"]) =>
  tokens.filter(t => t.group === group && typeof t.value === "number" && !notASize(t)).sort((a, b) => Number(a.value) - Number(b.value) || b.uses - a.uses).filter((t, i, all) => t.value !== all[i - 1]?.value)
export const nearest = (tokens: Token[], value: number, within: number) => {
  const best = tokens.map(t => ({ t, d: Math.abs(Number(t.value) - value) })).sort((a, b) => a.d - b.d)[0]
  return best && best.d <= within ? best.t : undefined
}

/** What a theme value is on a light or a dark screen. */
export const valueOn = (t: Token, scheme: "light" | "dark"): StyleValue => (scheme === "dark" ? t.dark : undefined) ?? t.value

/** A token without its family: `colors.accent` is accent, `scenes.dawn.sky` is sky. */
export const lastPart = (name: string) => name.split(".").pop()!
/** What people call a token: `space.lg` is lg, and `typography.caption.fontSize` is caption. */
export const shortToken = (name: string) => { const parts = name.split("."), last = parts.at(-1)!; return parts.length > 2 && /^(font(Size|Family|Weight)|lineHeight|letterSpacing)$/.test(last) ? parts.at(-2)! : last }
const familyOf = (name: string) => name.split(".").slice(0, -1).join(" ").replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/^./, c => c.toUpperCase())
/** What people call the object that holds a whole group. `Colors` under the heading Colours says nothing new. */
const GROUP_ITSELF: Record<Token["group"], RegExp> = { color: /^(colou?rs?|palette)$/i, space: /^(spac(e|es|ing))$/i, radius: /^(radi(us|i)|corners?|rounded)$/i, type: /^(typo(graphy)?|types?|texts?|fonts?)$/i, shadow: /^(shadows?|elevation)$/i, other: /^$/ }
/** Tokens by the object they sit in: the one that is the group itself first and without a heading, then the most used. One family needs none either. */
export const byFamily = (tokens: Token[]): [string, Token[]][] => {
  const families = new Map<string, Token[]>()
  for (const t of tokens) { const own = familyOf(t.name), family = GROUP_ITSELF[t.group].test(own) ? "" : own; families.set(family, [...(families.get(family) ?? []), t]) }
  if (families.size === 1) return [["", tokens]]
  const uses = (own: Token[]) => own.reduce((n, t) => n + t.uses, 0)
  return [...families].sort((a, b) => Number(!b[0]) - Number(!a[0]) || uses(b[1]) - uses(a[1]))
}
export const round = (n: number, step = 1) => Math.round(n / step) * step

/** A font as people say it: HankenGrotesk-Bold is Hanken Grotesk Bold, and Inter_600SemiBold is Inter Semi Bold. */
export const readable = (font: string) => font.replace(/[-_](400)?(Regular|Book|Normal)$/i, "").replace(/[-_](\d{3})(?=[A-Z])/, " ").replace(/[-_]/g, " ").replace(/([a-z0-9])([A-Z])/g, "$1 $2")

/**
 * The font an app brought itself, as people say it. An Expo app loads one file for each weight, so boldness comes with
 * the file and `fontWeight` says nothing about it. A phone's own font has every weight.
 */
export const fontFile = (family: unknown) => { const first = String(family ?? "").split(",")[0]!.trim().replace(/^["']|["']$/g, ""); return !first || /^(-apple-system|BlinkMacSystemFont|system-ui|system|ui-[\w-]+|sans-serif|serif|monospace|Helvetica( Neue)?|Arial|Roboto|Segoe UI|San Francisco|SF Pro.*|Times.*|Georgia|Courier.*|Menlo)$/i.test(first) ? undefined : readable(first) }
