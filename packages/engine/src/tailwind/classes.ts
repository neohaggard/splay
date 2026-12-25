import type { StyleValue } from "@splay/protocol"
import type { TokenDef, TokenTable } from "../read/tokens.ts"
import { parseColor, sameColor, toHex } from "../read/color.ts"
import { tidy, type Namespace, type TailwindTheme, type ThemeStep } from "./theme.ts"

// ---------- Vocabulary ---------- //

/** One style a class sets. `value` is null when it can't be known, such as a line height relative to the text size. */
export interface ClassDecl { prop: string; value: StyleValue; token?: TokenDef }

/** A class taken apart. */
export interface ParsedClass {
  /** The class as written. */
  text: string
  /** Everything before the utility: `dark:`, `active:`, `sm:hover:`. Empty when it always applies. */
  variants: string
  important: boolean
  /** What it sets. Empty for classes the engine doesn't know, which it leaves alone. */
  decls: ClassDecl[]
}

/** Classes that are a single fixed style. The first match is the one written back. */
const FIXED: [string, string, StyleValue][] = [
  ["flex-row", "flexDirection", "row"], ["flex-col", "flexDirection", "column"], ["flex-row-reverse", "flexDirection", "row-reverse"], ["flex-col-reverse", "flexDirection", "column-reverse"],
  ["flex-wrap", "flexWrap", "wrap"], ["flex-nowrap", "flexWrap", "nowrap"], ["flex-wrap-reverse", "flexWrap", "wrap-reverse"],
  ["items-start", "alignItems", "flex-start"], ["items-center", "alignItems", "center"], ["items-end", "alignItems", "flex-end"], ["items-stretch", "alignItems", "stretch"], ["items-baseline", "alignItems", "baseline"],
  ["justify-start", "justifyContent", "flex-start"], ["justify-center", "justifyContent", "center"], ["justify-end", "justifyContent", "flex-end"], ["justify-between", "justifyContent", "space-between"], ["justify-around", "justifyContent", "space-around"], ["justify-evenly", "justifyContent", "space-evenly"],
  ["self-auto", "alignSelf", "auto"], ["self-start", "alignSelf", "flex-start"], ["self-center", "alignSelf", "center"], ["self-end", "alignSelf", "flex-end"], ["self-stretch", "alignSelf", "stretch"], ["self-baseline", "alignSelf", "baseline"],
  ["content-start", "alignContent", "flex-start"], ["content-center", "alignContent", "center"], ["content-end", "alignContent", "flex-end"], ["content-between", "alignContent", "space-between"], ["content-around", "alignContent", "space-around"], ["content-stretch", "alignContent", "stretch"],
  ["absolute", "position", "absolute"], ["relative", "position", "relative"], ["static", "position", "static"],
  ["hidden", "display", "none"], ["flex", "display", "flex"],
  ["overflow-hidden", "overflow", "hidden"], ["overflow-visible", "overflow", "visible"], ["overflow-scroll", "overflow", "scroll"],
  ["text-left", "textAlign", "left"], ["text-center", "textAlign", "center"], ["text-right", "textAlign", "right"], ["text-justify", "textAlign", "justify"], ["text-auto", "textAlign", "auto"],
  ["uppercase", "textTransform", "uppercase"], ["lowercase", "textTransform", "lowercase"], ["capitalize", "textTransform", "capitalize"], ["normal-case", "textTransform", "none"],
  ["italic", "fontStyle", "italic"], ["not-italic", "fontStyle", "normal"],
  ["underline", "textDecorationLine", "underline"], ["line-through", "textDecorationLine", "line-through"], ["no-underline", "textDecorationLine", "none"],
  ["border-solid", "borderStyle", "solid"], ["border-dashed", "borderStyle", "dashed"], ["border-dotted", "borderStyle", "dotted"],
  ["grow", "flexGrow", 1], ["grow-0", "flexGrow", 0], ["flex-grow", "flexGrow", 1], ["flex-grow-0", "flexGrow", 0], ["shrink", "flexShrink", 1], ["shrink-0", "flexShrink", 0], ["flex-shrink", "flexShrink", 1], ["flex-shrink-0", "flexShrink", 0],
  ["aspect-square", "aspectRatio", 1], ["aspect-video", "aspectRatio", tidy(16 / 9)],
  ["object-cover", "objectFit", "cover"], ["object-contain", "objectFit", "contain"], ["object-fill", "objectFit", "fill"],
]
const FIXED_BY_CLASS = new Map(FIXED.map(([name, prop, value]) => [name, { prop, value }]))

/** Prefixes that take a length from the spacing scale, and what they set. Earlier ones are preferred when writing. */
const LENGTHS: [string, string[]][] = [
  ["p", ["padding"]], ["px", ["paddingHorizontal"]], ["py", ["paddingVertical"]], ["pt", ["paddingTop"]], ["pr", ["paddingRight"]], ["pb", ["paddingBottom"]], ["pl", ["paddingLeft"]], ["ps", ["paddingStart"]], ["pe", ["paddingEnd"]],
  ["m", ["margin"]], ["mx", ["marginHorizontal"]], ["my", ["marginVertical"]], ["mt", ["marginTop"]], ["mr", ["marginRight"]], ["mb", ["marginBottom"]], ["ml", ["marginLeft"]], ["ms", ["marginStart"]], ["me", ["marginEnd"]],
  ["gap", ["gap"]], ["gap-x", ["columnGap"]], ["gap-y", ["rowGap"]],
  ["w", ["width"]], ["h", ["height"]], ["min-w", ["minWidth"]], ["min-h", ["minHeight"]], ["max-w", ["maxWidth"]], ["max-h", ["maxHeight"]], ["basis", ["flexBasis"]], ["size", ["width", "height"]],
  ["top", ["top"]], ["right", ["right"]], ["bottom", ["bottom"]], ["left", ["left"]], ["start", ["start"]], ["end", ["end"]],
  ["inset", ["top", "right", "bottom", "left"]], ["inset-x", ["left", "right"]], ["inset-y", ["top", "bottom"]],
]
const LENGTH_BY_PREFIX = new Map(LENGTHS)

/** Corners each `rounded-*` prefix sets. */
const CORNERS: [string, string[]][] = [
  ["rounded", ["borderRadius"]],
  ["rounded-t", ["borderTopLeftRadius", "borderTopRightRadius"]], ["rounded-b", ["borderBottomLeftRadius", "borderBottomRightRadius"]], ["rounded-l", ["borderTopLeftRadius", "borderBottomLeftRadius"]], ["rounded-r", ["borderTopRightRadius", "borderBottomRightRadius"]],
  ["rounded-tl", ["borderTopLeftRadius"]], ["rounded-tr", ["borderTopRightRadius"]], ["rounded-bl", ["borderBottomLeftRadius"]], ["rounded-br", ["borderBottomRightRadius"]],
]

/** Edges each `border-*` prefix sets, without the `Width` or `Color` ending. */
const EDGES: [string, string[]][] = [
  ["border", ["border"]], ["border-t", ["borderTop"]], ["border-r", ["borderRight"]], ["border-b", ["borderBottom"]], ["border-l", ["borderLeft"]], ["border-s", ["borderStart"]], ["border-e", ["borderEnd"]],
  ["border-x", ["borderLeft", "borderRight"]], ["border-y", ["borderTop", "borderBottom"]],
]

/** Percentages written as fractions. */
const FRACTIONS: [string, number][] = [["1/2", 50], ["1/3", 33.333333], ["2/3", 66.666667], ["1/4", 25], ["3/4", 75], ["1/5", 20], ["2/5", 40], ["3/5", 60], ["4/5", 80]]

// ---------- Classes ---------- //

/** Reads and writes Tailwind classes against the project's own scales. */
export class TailwindClasses {
  readonly theme: TailwindTheme
  private readonly tokens: TokenTable
  private readonly parsed = new Map<string, ParsedClass>()

  /** Works with one version of the theme; build a new one when the theme changes. */
  constructor(theme: TailwindTheme, tokens: TokenTable) {
    this.theme = theme
    this.tokens = tokens
  }

  // ---------- Reading ---------- //

  /** Takes one class apart. */
  parse(text: string): ParsedClass {
    const known = this.parsed.get(text)
    if (known) return known

    // Split off variants at colons that aren't inside brackets
    let depth = 0
    let cut = 0
    for (let i = 0; i < text.length; i++) {
      if (text[i] === "[" || text[i] === "(") depth++
      else if (text[i] === "]" || text[i] === ")") depth--
      else if (text[i] === ":" && depth === 0) cut = i + 1
    }
    let body = text.slice(cut)
    const important = body.startsWith("!") || body.endsWith("!")
    body = body.replace(/^!|!$/g, "")
    const result: ParsedClass = { text, variants: text.slice(0, cut), important, decls: this.decls(body) }
    this.parsed.set(text, result)
    return result
  }

  /** What a utility sets. */
  private decls(body: string): ClassDecl[] {
    const fixed = FIXED_BY_CLASS.get(body)
    if (fixed) return [{ ...fixed }]
    const negative = body.startsWith("-")
    const name = negative ? body.slice(1) : body
    const bracket = /^(.+?)-\[(.+)\]$/.exec(name)
    const prefix = bracket ? (bracket[1] as string) : name
    const arbitrary = bracket ? (bracket[2] as string).replaceAll("_", " ") : null

    // Lengths, longest prefix first: `min-h-11` before `min`
    for (const [head, key] of splits(prefix, arbitrary !== null)) {
      const props = LENGTH_BY_PREFIX.get(head)
      if (!props) continue
      const step = arbitrary !== null ? this.arbitraryLength(arbitrary) : this.lengthStep(head, key)
      if (!step) continue
      const value = negative && typeof step.value === "number" ? -step.value : negative && typeof step.value === "string" ? `-${step.value}` : step.value
      const token = negative ? undefined : step.token
      return props.map((prop) => ({ prop, value, ...(token ? { token } : {}) }))
    }
    if (negative && !/^(tracking|z)-/.test(name)) return []

    return this.text(name, prefix, arbitrary) ?? this.box(name, prefix, arbitrary) ?? this.numbers(name, prefix, arbitrary, negative) ?? []
  }

  /** Text utilities. */
  private text(name: string, prefix: string, arbitrary: string | null): ClassDecl[] | null {
    if (prefix === "text" && arbitrary !== null) {
      const color = parseColor(arbitrary)
      if (color) return [{ prop: "color", value: arbitrary }]
      return [{ prop: "fontSize", value: this.theme.number(arbitrary) }]
    }
    if (name.startsWith("text-")) {
      const [key = "", modifier] = splitModifier(name.slice(5))
      const size = this.theme.scale("text").get(key)
      if (size) {
        const token = this.tokens.ofStep(size)
        const decls: ClassDecl[] = [{ prop: "fontSize", value: size.value, ...(token ? { token } : {}) }]
        const line = modifier ? this.leading(modifier) : size.with?.lineHeight?.value
        if (size.with?.lineHeight || modifier) decls.push({ prop: "lineHeight", value: line ?? null })
        if (size.with?.letterSpacing) decls.push({ prop: "letterSpacing", value: size.with.letterSpacing.value })
        if (size.with?.fontWeight) decls.push({ prop: "fontWeight", value: size.with.fontWeight.value })
        // A colour with the same name applies too: Tailwind makes both rules
        const color = modifier ? null : this.color(key)
        if (color) decls.push({ prop: "color", ...color })
        return decls
      }
      const color = this.color(name.slice(5))
      return color ? [{ prop: "color", ...color }] : null
    }
    if (prefix === "font") {
      const value = arbitrary ?? null
      if (value) return [/^\d+$/.test(value) ? { prop: "fontWeight", value } : { prop: "fontFamily", value: value.replace(/^['"]|['"]$/g, "") }]
    }
    if (name.startsWith("font-")) {
      const key = name.slice(5)
      const family = this.theme.scale("font").get(key)
      if (family) return [this.stepDecl("fontFamily", family)]
      const weight = this.theme.scale("font-weight").get(key)
      return weight ? [this.stepDecl("fontWeight", weight)] : null
    }
    if (prefix === "leading" || name.startsWith("leading-")) return [{ prop: "lineHeight", value: this.leading(arbitrary !== null ? `[${arbitrary}]` : name.slice(8)) }]
    if (prefix === "tracking" && arbitrary !== null) return [{ prop: "letterSpacing", value: this.theme.number(arbitrary) }]
    const tracking = name.startsWith("tracking-") ? this.theme.scale("tracking").get(name.slice(9)) : undefined
    return tracking ? [this.stepDecl("letterSpacing", tracking)] : null
  }

  /** Backgrounds, borders, corners and shadows. */
  private box(name: string, prefix: string, arbitrary: string | null): ClassDecl[] | null {
    if (name.startsWith("bg-")) {
      const color = arbitrary !== null ? (parseColor(arbitrary) ? { value: arbitrary } : null) : this.color(name.slice(3))
      return color ? [{ prop: "backgroundColor", ...color }] : null
    }
    if (/^rounded($|-)/.test(name)) for (const [head, key] of [[name, ""], ...splits(prefix, arbitrary !== null)] as [string, string][]) {
      const corners = CORNERS.find(([candidate]) => candidate === head)?.[1]
      if (!corners) continue
      const step = arbitrary !== null ? { raw: arbitrary, value: this.theme.number(arbitrary) } : this.theme.scale("radius").get(key) ?? this.theme.scale("radius").get(key === "" ? "DEFAULT" : key)
      if (step) return corners.map((prop) => this.stepDecl(prop, step))
    }
    if (/^border($|-)/.test(name)) for (const [head, key] of [[name, ""], ...splits(prefix, arbitrary !== null)] as [string, string][]) {
      const edges = EDGES.find(([candidate]) => candidate === head)?.[1]
      if (!edges) continue
      if (arbitrary !== null) {
        const width = this.theme.number(arbitrary)
        return edges.map((edge) => (parseColor(arbitrary) ? { prop: `${edge}Color`, value: arbitrary } : { prop: `${edge}Width`, value: width }))
      }
      if (key === "" || /^\d+$/.test(key)) return edges.map((edge) => ({ prop: `${edge}Width`, value: key === "" ? 1 : Number(key) }))
      if (key === "hairline" && !this.theme.scale("color").has(key)) return edges.map((edge) => ({ prop: `${edge}Width`, value: null }))
      const color = this.color(key)
      if (color) return edges.map((edge) => ({ prop: `${edge}Color`, ...color }))
    }
    const shadow = name.startsWith("shadow-") ? this.theme.scale("shadow").get(name.slice(7)) : undefined
    return shadow ? [this.stepDecl("boxShadow", shadow)] : null
  }

  /** Opacity, stacking and flex numbers. */
  private numbers(name: string, prefix: string, arbitrary: string | null, negative: boolean): ClassDecl[] | null {
    const plain = arbitrary ?? /-(\d+(?:\.\d+)?)$/.exec(name)?.[1]
    if (plain === undefined) return null
    const amount = Number(plain)
    if (Number.isNaN(amount)) return arbitrary?.includes("/") && prefix === "aspect" ? [{ prop: "aspectRatio", value: ratio(arbitrary) }] : null
    const head = arbitrary !== null ? prefix : name.slice(0, -plain.length - 1)
    if (head === "opacity") return [{ prop: "opacity", value: arbitrary !== null ? amount : amount / 100 }]
    if (head === "z") return [{ prop: "zIndex", value: negative ? -amount : amount }]
    if (head === "flex") return [{ prop: "flex", value: amount }]
    if (head === "grow") return [{ prop: "flexGrow", value: amount }]
    if (head === "shrink") return [{ prop: "flexShrink", value: amount }]
    if (head === "aspect") return [{ prop: "aspectRatio", value: amount }]
    return null
  }

  /** A line height: a step, a plain number of spacing units, or an arbitrary value. */
  private leading(key: string): StyleValue {
    if (key.startsWith("[")) return this.theme.number(key.slice(1, -1))
    const step = this.theme.scale("leading").get(key)
    if (step) return step.value
    return /^[\d.]+$/.test(key) && this.theme.spacingUnit !== null ? tidy(Number(key) * this.theme.spacingUnit) : null
  }

  /** A colour step, with its opacity when written `ink/50`. */
  private color(key: string): { value: StyleValue; token?: TokenDef } | null {
    const [name = "", modifier] = splitModifier(key)
    const step = this.theme.scale("color").get(name) ?? this.theme.scale("color").get(`${name}-DEFAULT`)
    if (!step) return name === "current" || name === "inherit" ? { value: null } : null
    if (!modifier) {
      const token = this.tokens.ofClass("color", name) ?? this.tokens.ofStep(step)
      return { value: token ? token.value : step.value, ...(token ? { token } : {}) }
    }
    const base = parseColor(step.value)
    const alpha = modifier.startsWith("[") ? Number(modifier.slice(1, -1)) : Number(modifier) / 100
    return { value: base && !Number.isNaN(alpha) ? toHex([base[0], base[1], base[2], alpha]) : null }
  }

  /** The value of `p-4`, `w-1/2`, `h-full`. */
  private lengthStep(prefix: string, key: string): { value: StyleValue; token?: TokenDef } | null {
    const step = this.theme.scale("spacing").get(key)
    if (step) {
      const token = this.tokens.ofClass("spacing", key)
      return { value: step.value, ...(token ? { token } : {}) }
    }
    if (key === "auto") return { value: "auto" }
    if (key === "full") return { value: "100%" }
    if (key === "px") return { value: 1 }
    const fraction = /^(\d+)\/(\d+)$/.exec(key)
    if (fraction) return { value: `${tidy((Number(fraction[1]) / Number(fraction[2])) * 100)}%` }
    if (this.theme.spacingUnit !== null && /^\d+(\.\d+)?$/.test(key)) return { value: tidy(Number(key) * this.theme.spacingUnit) }
    if (prefix.startsWith("max-w") || prefix === "w") {
      const container = this.theme.scale("container").get(key)
      if (container) return { value: container.value }
    }
    return null
  }

  /** The value inside `p-[18px]`. */
  private arbitraryLength(text: string): { value: StyleValue; token?: TokenDef } {
    return { value: this.theme.number(text) }
  }

  /** A declaration straight from a step. */
  private stepDecl(prop: string, step: ThemeStep): ClassDecl {
    const token = this.tokens.ofStep(step)
    return { prop, value: step.value, ...(token ? { token } : {}) }
  }

  // ---------- Writing ---------- //

  /** The class that sets `prop` to `value`: a step of the project's scale when one fits, else an arbitrary value. Null when Tailwind has none. */
  classFor(prop: string, value: string | number): string | null {
    const fixed = FIXED.find(([, name, fixedValue]) => name === prop && fixedValue === value)
    if (fixed) return fixed[0]

    // Lengths
    const length = LENGTHS.find(([, props]) => props.length === 1 && props[0] === prop)
    if (length) {
      const key = this.lengthKey(value, length[0])
      return key === null ? null : key.startsWith("-") ? `-${length[0]}${key}` : `${length[0]}-${key}`
    }

    // Colours
    const colorHead = prop === "color" ? "text" : prop === "backgroundColor" ? "bg" : EDGES.find(([, edges]) => edges.length === 1 && `${edges[0]}Color` === prop)?.[0]
    if (colorHead) {
      if (typeof value !== "string" || !parseColor(value)) return null
      return `${colorHead}-${this.keyOf("color", (step, key) => sameColor(step.value, value) && !(prop === "color" && this.theme.scale("text").has(key))) ?? `[${value.replace(/\s+/g, "")}]`}`
    }

    // Corners and border widths
    const corner = CORNERS.find(([, props]) => props.length === 1 && props[0] === prop)?.[0]
    if (corner) {
      const key = this.keyOf("radius", (step) => step.value === value)
      return key === "" || key === "DEFAULT" ? corner : `${corner}-${key ?? arbitraryOf(value)}`
    }
    const edge = EDGES.find(([, edges]) => edges.length === 1 && `${edges[0]}Width` === prop)?.[0]
    if (edge) return value === 1 ? edge : typeof value === "number" && (this.theme.version === 4 ? Number.isInteger(value) : [0, 2, 4, 8].includes(value)) ? `${edge}-${value}` : `${edge}-${arbitraryOf(value)}`

    switch (prop) {
      case "fontSize":
        return `text-${this.keyOf("text", (step) => step.value === value) ?? arbitraryOf(value)}`
      case "lineHeight": {
        const key = this.keyOf("leading", (step) => step.value === value)
        const unit = this.theme.spacingUnit
        return `leading-${key ?? (unit !== null && typeof value === "number" && Number.isInteger(value / unit) ? String(value / unit) : arbitraryOf(value))}`
      }
      case "letterSpacing":
        return `tracking-${this.keyOf("tracking", (step) => step.value === value) ?? arbitraryOf(value)}`
      case "fontWeight": {
        const weight = value === "normal" ? "400" : value === "bold" ? "700" : String(value)
        return `font-${this.keyOf("font-weight", (step) => step.value === weight) ?? `[${weight}]`}`
      }
      case "fontFamily": {
        const key = this.keyOf("font", (step) => step.value === value)
        return key === null ? `font-['${String(value).replaceAll(" ", "_")}']` : `font-${key}`
      }
      case "opacity": {
        if (typeof value !== "number") return null
        const percent = tidy(value * 100)
        return Number.isInteger(percent) && (this.theme.version === 4 || percent % 5 === 0) ? `opacity-${percent}` : `opacity-[${value}]`
      }
      case "zIndex":
        return typeof value !== "number" ? null : value >= 0 && (this.theme.version === 4 || [0, 10, 20, 30, 40, 50].includes(value)) ? `z-${value}` : `z-[${value}]`
      case "flex":
        return value === 1 ? "flex-1" : `flex-[${value}]`
      case "flexGrow":
        return `grow-[${value}]`
      case "flexShrink":
        return `shrink-[${value}]`
      case "aspectRatio":
        return `aspect-[${value}]`
      default:
        return null
    }
  }

  /** The class that applies a token to a property, or null when the token isn't part of the Tailwind theme. */
  classForToken(prop: string, token: TokenDef): string | null {
    const wanted: Namespace[] = /color$/i.test(prop) ? ["color"] : /radius$/i.test(prop) ? ["radius"] : prop === "fontSize" ? ["text"] : prop === "lineHeight" ? ["leading", "spacing"] : prop === "letterSpacing" ? ["tracking"] : prop === "fontWeight" ? ["font-weight"] : prop === "fontFamily" ? ["font"] : prop === "boxShadow" ? ["shadow"] : ["spacing"]
    const step = token.classes.find((candidate) => wanted.includes(candidate.namespace))
    // `text-body` would set the size called `body` as well
    if (!step || (prop === "color" && this.theme.scale("text").has(step.key))) return null
    const heads: Record<string, string> = { color: "text", backgroundColor: "bg", fontSize: "text", lineHeight: "leading", letterSpacing: "tracking", fontWeight: "font", fontFamily: "font", boxShadow: "shadow" }
    const head = heads[prop]
      ?? LENGTHS.find(([, props]) => props.length === 1 && props[0] === prop)?.[0]
      ?? CORNERS.find(([, props]) => props.length === 1 && props[0] === prop)?.[0]
      ?? EDGES.find(([, edges]) => edges.length === 1 && `${edges[0]}Color` === prop)?.[0]
    return head ? `${head}-${step.key}` : null
  }

  /** The key after `p-`, with a leading `-` for a negative step. Null when the value can't be a length. */
  private lengthKey(value: string | number, prefix: string): string | null {
    if (typeof value === "number") {
      const signed = /^(m|top|right|bottom|left|start|end)/.test(prefix) && !/^m(in|ax)-/.test(prefix)
      if (value < 0 && !signed) return null
      const size = Math.abs(value)
      const unit = this.theme.spacingUnit
      const named = this.keyOf("spacing", (step) => step.value === size)
      const key = named ?? (unit !== null && Number.isInteger((size / unit) * 2) ? String(size / unit) : null)
      return key === null ? arbitraryOf(value) : value < 0 ? `-${key}` : key
    }
    if (value === "auto") return "auto"
    const percent = /^(-?[\d.]+)%$/.exec(value)
    if (!percent) return parseFloat(value) ? arbitraryOf(value) : null
    const amount = Number(percent[1])
    if (/^(p|m|gap)/.test(prefix) && !/^m(in|ax)-/.test(prefix)) return arbitraryOf(value)
    return amount === 100 ? "full" : FRACTIONS.find(([, share]) => Math.abs(share - amount) < 0.01)?.[0] ?? arbitraryOf(value)
  }

  /** The first step of a scale that fits, preferring the project's own over Tailwind's. */
  private keyOf(namespace: Namespace, fits: (step: ThemeStep, key: string) => boolean): string | null {
    let fallback: string | null = null
    for (const [key, step] of this.theme.scale(namespace)) if (fits(step, key)) {
      if (step.origin || step.variable) return key
      fallback ??= key
    }
    return fallback
  }
}

// ---------- Helpers ---------- //

/** Every way to split `min-h-11` into a prefix and a key, longest prefix first. */
function* splits(name: string, whole: boolean): Generator<[string, string]> {
  if (whole) {
    yield [name, ""]
    return
  }
  for (let at = name.lastIndexOf("-"); at > 0; at = name.lastIndexOf("-", at - 1)) yield [name.slice(0, at), name.slice(at + 1)]
}

/** Splits `ink/50` into `ink` and `50`. */
function splitModifier(key: string): [string, string?] {
  const slash = key.lastIndexOf("/")
  return slash === -1 ? [key] : [key.slice(0, slash), key.slice(slash + 1)]
}

/** `[18px]`, `[37%]`. */
function arbitraryOf(value: string | number): string {
  return typeof value === "number" ? `[${value}px]` : `[${value.replace(/\s+/g, "_")}]`
}

/** `16 / 9` as a number. */
function ratio(text: string): number | null {
  const [a, b] = text.split("/").map(Number)
  return a && b ? tidy(a / b) : null
}
