import type { StyleValue, Token } from "@splay/protocol"
import { startOf, unwrap, type Node } from "../source/ast.ts"
import type { Workspace } from "../source/workspace.ts"
import { CONFIG_KEYS, type Namespace, type TailwindTheme, type ThemeStep } from "../tailwind/theme.ts"
import { parseColor } from "./color.ts"
import type { Evaluator, Value } from "./evaluator.ts"

/** Where one half (light or dark) of a token is written. */
export interface TokenSite {
  file: string
  start: number
  end: number
  /** `hsl` marks CSS variables that hold bare `H S% L%` parts. */
  form: "js" | "css" | "hsl"
}

/** How code reaches a token: an export and the properties under it. */
export interface TokenAccess { file: string; name: string; path: string[]; themed: boolean }

/** A design token with everything needed to use, count and change it. */
export interface TokenDef {
  name: string
  group: Token["group"]
  value: StyleValue
  dark?: StyleValue
  file: string
  light: TokenSite
  darkSite?: TokenSite
  /** Ways to reach it from JavaScript. Empty for tokens that only exist in CSS. */
  access: TokenAccess[]
  /** Tailwind families it is a step of, e.g. `{ namespace: "color", key: "ink" }`. */
  classes: { namespace: Namespace; key: string }[]
}

/** File names that suggest design values live inside. */
const THEME_FILE = /(^|\/)[^/]*(theme|token|colou?r|palette|typograph|spacing|metric|radi|design|style|constant|brand|shadow|font|size|layout)[^/]*(\/|\.[cm]?[jt]sx?$)/i
/** Export names that say so directly. */
const THEME_NAME = /colou?rs?|palette|theme|tokens?|spac(e|ing)|radi(us|i)|typo|^type$|fonts?|text|shadow|elevation|gutter|sizes?|inks?|scenes?|layout|dimension/i
/** Names that hold numbers which aren't design values. */
const NOT_DESIGN = /spring|motion|duration|anim|easing|delay|timing|scale$|z-?index|threshold|haptic|breakpoint|gradient|opacity$|limit/i

/** What the families of a Tailwind config are for. */
const CONFIG_GROUPS: Record<Namespace, Token["group"]> = { color: "color", spacing: "space", radius: "radius", text: "type", "font-weight": "type", font: "type", tracking: "type", leading: "type", shadow: "shadow", container: "other" }

/**
 * Every design token of the project: theme objects in code, CSS variables, and Tailwind steps,
 * joined where they are the same thing.
 */
export class TokenTable {
  readonly tokens: TokenDef[] = []
  private readonly byName = new Map<string, TokenDef>()
  /** Tokens by the source position of their value or of the property holding it. */
  private readonly byPlace = new Map<string, TokenDef>()
  private readonly byVariable = new Map<string, TokenDef>()
  private readonly byStep = new Map<string, TokenDef>()

  /** Reads them all. */
  constructor(workspace: Workspace, evaluator: Evaluator, tailwind: TailwindTheme | null) {
    this.fromCode(workspace, evaluator)
    if (tailwind) {
      this.fromCss(tailwind)
      this.fromConfig(tailwind)
      this.linkTailwind(tailwind)
    }
    this.tokens.sort((a, b) => a.file.localeCompare(b.file) || a.light.start - b.light.start)
  }

  /** The token with this name. */
  named(name: string): TokenDef | undefined {
    return this.byName.get(name)
  }

  /** The token a value was read from, if it came from one unchanged. */
  of(value: Value | undefined): TokenDef | undefined {
    if (!value) return undefined
    if (value.slot) {
      const slotted = this.byPlace.get(placeKey(value.slot.file.file, value.slot.node))
      if (slotted) return slotted
    }
    return value.kind === "scalar" && value.at ? this.byPlace.get(placeKey(value.at.file.file, value.at.node)) : undefined
  }

  /** The token behind a Tailwind step. */
  ofStep(step: ThemeStep | undefined): TokenDef | undefined {
    if (!step) return undefined
    return step.variable ? this.byVariable.get(step.variable) : this.of(step.origin)
  }

  /** The token whose class is `prefix-key` in a family. */
  ofClass(namespace: Namespace, key: string): TokenDef | undefined {
    return this.byStep.get(`${namespace}\0${key}`)
  }

  /**
   * A token matched by the end of its name, for themes handed out by a hook whose result can't be read:
   * `const { colors } = useTheme()` gives `colors.text`. Only a single match counts.
   */
  endingWith(path: string[]): TokenDef | undefined {
    const tail = path.join(".")
    const matches = this.tokens.filter((token) => token.name === tail || token.name.endsWith(`.${tail}`))
    return matches.length === 1 ? matches[0] : undefined
  }

  // ---------- Theme objects ---------- //

  /** Finds exported theme objects and constants. */
  private fromCode(workspace: Workspace, evaluator: Evaluator): void {
    const files = workspace.scripts().filter((file) => THEME_FILE.test(file) || /(^|\/)(theme|tokens|styles|constants)\//.test(file))
    const leaves: { file: string; root: string; path: string[]; value: Value }[] = []
    for (const file of files) {
      const source = workspace.source(file)
      if (!source) continue
      for (const name of source.exports().keys()) {
        if (name.startsWith("*") || NOT_DESIGN.test(name)) continue
        // Re-exports are found where they are defined
        const entry = source.exports().get(name)
        if (entry?.kind === "from") continue
        const value = evaluator.exported(file, name)
        const themed = THEME_NAME.test(name) || name === "default"
        const collected: { path: string[]; value: Value }[] = []
        collect(value, [], collected)
        if (!themed && !(collected.length >= 3 && collected.every(({ value: leaf }) => leaf.kind === "scalar" && parseColor(leaf.value)))) continue
        for (const leaf of collected) leaves.push({ file, root: name === "default" ? "" : name, path: leaf.path, value: leaf.value })
      }
    }

    // `colors.light.text` and `colors.dark.text` are one token with two values
    const halves = new Map<string, { light?: (typeof leaves)[number]; dark?: (typeof leaves)[number]; plain?: (typeof leaves)[number] }>()
    for (const leaf of leaves) {
      const full = leaf.root ? [leaf.root, ...leaf.path] : leaf.path
      const { mode, path } = splitMode(full)
      const key = `${leaf.file}\0${path.join(".")}`
      const slot = halves.get(key) ?? {}
      slot[mode] ??= leaf
      halves.set(key, slot)
    }
    for (const [key, { light, dark, plain }] of halves) {
      const name = key.slice(key.indexOf("\0") + 1)
      // Without a partner, `light` is just part of a name: `fonts.light`
      if (plain) this.add(name, plain)
      if (light && dark) this.add(name, light, dark)
      else for (const only of [light, dark]) if (only) this.add([...(only.root ? [only.root] : []), ...only.path].join("."), only)
    }
  }

  /** Records one token, or another way to reach a known one. */
  private add(name: string, light: { file: string; root: string; path: string[]; value: Value }, dark?: { value: Value }): void {
    const { value } = light
    if (value.kind !== "scalar" || (typeof value.value !== "string" && typeof value.value !== "number")) return
    const site = siteOf(value)
    if (!site) return
    const group = groupOf(name.split("."), value.value)
    if (!group || !name) return
    const access: TokenAccess = { file: light.file, name: light.root || "default", path: light.path, themed: Boolean(dark) }
    const known = this.byPlace.get(site.key)
    if (known) {
      known.access.push(access)
      // The shorter name is the one people say: `colors.ink`, not `theme.colors.ink`
      if (name.split(".").length < known.name.split(".").length && !this.byName.has(name)) {
        this.byName.delete(known.name)
        known.name = name
        this.byName.set(name, known)
      }
      return
    }
    const token: TokenDef = { name: this.byName.has(name) ? `${name} (${light.file})` : name, group, value: value.value, file: site.site.file, light: site.site, access: [access], classes: [] }
    this.byName.set(token.name, token)
    this.byPlace.set(site.key, token)
    if (site.literalKey) this.byPlace.set(site.literalKey, token)
    this.tokens.push(token)

    // The dark half
    const other = dark ? siteOf(dark.value) : null
    if (other && dark?.value.kind === "scalar") {
      token.dark = dark.value.value as StyleValue
      token.darkSite = other.site
      this.byPlace.set(other.key, token)
      if (other.literalKey) this.byPlace.set(other.literalKey, token)
    }
  }

  // ---------- Stylesheets ---------- //

  /** Adds CSS variables that hold design values. */
  private fromCss(tailwind: TailwindTheme): void {
    const pointed = new Map<string, string>()
    for (const { variables } of tailwind.sheets) for (const variable of variables) {
      const target = tailwind.pointsAt(variable.name)
      if (target !== variable.name) pointed.set(variable.name, target)
    }
    // Light values first, so the second value found is always the dark one
    const all = tailwind.sheets.flatMap(({ file, variables }) => variables.map((variable) => ({ file, variable }))).sort((a, b) => Number(a.variable.dark) - Number(b.variable.dark))
    for (const { file, variable } of all) {
      if (pointed.has(variable.name) || /^(tw-|animate-|ease-|breakpoint-|container-|default-|\*)/.test(variable.name) || variable.value === "initial") continue
      const bare = /^[\d.]+(deg)?\s+[\d.]+%\s+[\d.]+%$/.test(variable.value)
      const raw = bare ? `hsl(${variable.value})` : tailwind.resolve(variable.value)
      const length = tailwind.number(variable.value)
      const value: StyleValue = parseColor(raw) ? raw : length ?? raw
      const site: TokenSite = { file, start: variable.start, end: variable.end, form: bare ? "hsl" : "css" }
      const known = this.byVariable.get(variable.name)
      if (known) {
        if (variable.dark && known.dark === undefined) Object.assign(known, { dark: value, darkSite: site })
        continue
      }
      const name = variable.name.replace(/^(color|text|radius|shadow|spacing|font-weight|font|tracking|leading)-/, "$1.")
      const group = groupOf(name.split("."), value)
      if (!group || variable.dark) continue
      const token: TokenDef = { name: this.byName.has(name) ? `--${variable.name}` : name, group, value, file, light: site, access: [], classes: [] }
      this.byName.set(token.name, token)
      this.byVariable.set(variable.name, token)
      this.tokens.push(token)
    }
    // `--color-background: var(--background)` is the same token as `--background`
    for (const [from, to] of pointed) {
      const token = this.byVariable.get(to)
      if (token) this.byVariable.set(from, token)
    }
  }

  /** Adds values written straight into a Tailwind config, named like the theme they are in: `colors.brand-soft`. */
  private fromConfig(tailwind: TailwindTheme): void {
    for (const namespace of Object.keys(CONFIG_KEYS) as Namespace[]) for (const [key, step] of tailwind.scale(namespace)) {
      if (!step.origin || step.value === null || this.of(step.origin) || String(step.raw).includes("var(")) continue
      const site = siteOf(step.origin)
      const name = `${CONFIG_KEYS[namespace]}.${key || "DEFAULT"}`
      if (!site || this.byName.has(name)) continue
      const token: TokenDef = { name, group: CONFIG_GROUPS[namespace], value: step.value, file: site.site.file, light: site.site, access: [], classes: [] }
      this.byName.set(name, token)
      this.byPlace.set(site.key, token)
      if (site.literalKey) this.byPlace.set(site.literalKey, token)
      this.tokens.push(token)
    }
  }

  /** Notes which classes each token can be written as. */
  private linkTailwind(tailwind: TailwindTheme): void {
    for (const namespace of ["color", "spacing", "radius", "text", "font-weight", "font", "tracking", "leading", "shadow", "container"] as const) {
      for (const [key, step] of tailwind.scale(namespace)) {
        const pointed = /^(?:hsl|rgb|oklch)?\(?\s*var\(\s*--([\w-]+)/.exec(String(step.raw))?.[1]
        const token = this.ofStep(step) ?? (pointed ? this.byVariable.get(tailwind.pointsAt(pointed)) : undefined)
        if (!token) continue
        token.classes.push({ namespace, key })
        this.byStep.set(`${namespace}\0${key}`, token)
      }
    }
  }
}

// ---------- Helpers ---------- //

/** A key for a source position. */
function placeKey(file: string, node: Node): string {
  return `${file}:${startOf(node)}`
}

/** Where a value is written: its property when it has one, else the literal itself. */
function siteOf(value: Value): { key: string; literalKey?: string; site: TokenSite } | null {
  if (value.slot?.node.type === "ObjectProperty") {
    const { file, node } = value.slot
    const written = unwrap(node.value)
    const literal = value.at && value.at.node === written ? placeKey(file.file, written) : undefined
    return { key: placeKey(file.file, node), ...(literal ? { literalKey: literal } : {}), site: { file: file.file, start: startOf(node.value), end: node.value.end as number, form: "js" } }
  }
  if (!value.at) return null
  const { file, node } = value.at
  return { key: placeKey(file.file, node), site: { file: file.file, start: startOf(node), end: node.end as number, form: "js" } }
}

/** Every plain value inside an object, with its path. Text sizes written as `[16, 22, …]` count once, by their size. */
function collect(value: Value, path: string[], out: { path: string[]; value: Value }[]): void {
  if (path.length > 5) return
  if (value.kind === "scalar") out.push({ path, value })
  else if (value.kind === "object") for (const [name, inner] of value.entries) { if (!NOT_DESIGN.test(name)) collect(inner, [...path, name], out) }
  else if (value.kind === "array" && /type|font|text/i.test(path[0] ?? "")) {
    const size = value.items[0]
    if (size?.kind === "scalar" && typeof size.value === "number") out.push({ path, value: size })
  }
}

/** Takes `light` or `dark` out of a path: `lightTheme.colors.text` → light, `theme.colors.text`. */
function splitMode(path: string[]): { mode: "light" | "dark" | "plain"; path: string[] } {
  for (const [index, part] of path.entries()) {
    const match = /^(light|dark)(?=$|[A-Z_])|(?:_|(?<=[a-z]))(light|dark)$/i.exec(part)
    if (!match) continue
    // Only whole theme halves count, not single colours such as `textLight`
    if (index === path.length - 1) continue
    const rest = part.replace(match[0], "").replace(/^_/, "")
    const named = rest ? rest[0]!.toLowerCase() + rest.slice(1) : ""
    return { mode: match[0].toLowerCase().includes("dark") ? "dark" : "light", path: [...path.slice(0, index), ...(named ? [named] : []), ...path.slice(index + 1)] }
  }
  return { mode: "plain", path }
}

/** What a token is for, judged by its name and value. Null when it doesn't look like a design value. */
function groupOf(path: string[], value: unknown): Token["group"] | null {
  const words = path.join(".")
  if (parseColor(value)) return "color"
  if (/shadow|elevation/i.test(words)) return "shadow"
  if (/radi(us|i)|corner|rounded/i.test(words)) return "radius"
  if (/font|typo|(^|\.)(type|text)\b|line-?height|letter-?spacing|leading|tracking/i.test(words)) return "type"
  if (/spac(e|ing)|\bgap|gutter|inset|padding|margin/i.test(words)) return "space"
  return typeof value === "number" && /size|dimension|layout|height|width/i.test(words) ? "other" : null
}
