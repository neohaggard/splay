import { existsSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import type { Evaluator, Value } from "../read/evaluator.ts"
import type { Workspace } from "../source/workspace.ts"
import { allDependencies } from "../source/json.ts"
import { readCss, type CssVariable } from "./css.ts"

/** Families of values Tailwind makes classes from. */
export type Namespace = "color" | "spacing" | "radius" | "text" | "font-weight" | "font" | "tracking" | "leading" | "shadow" | "container"

/** One step of a scale, with where it is defined when the project defines it. */
export interface ThemeStep {
  /** As written, e.g. `1rem`, `#fff`, `16`. */
  raw: string | number
  /** The value a phone sees: points for lengths, a string for colours and fonts. Null when it depends on something else. */
  value: string | number | null
  /** The source value, for steps from a JavaScript config. */
  origin?: Value
  /** The CSS variable that sets this step, for CSS themes. */
  variable?: string
  /** What a text size brings along. */
  with?: { lineHeight?: ThemeStep; letterSpacing?: ThemeStep; fontWeight?: ThemeStep }
}

/** Points per `rem`. The web preview and Uniwind use 16. NativeWind defaults to 14 on a phone unless told otherwise. */
const REM = 16

const DEFAULT_SPACING = [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 16, 20, 24, 28, 32, 36, 40, 44, 48, 52, 56, 60, 64, 72, 80, 96]
const DEFAULT_RADIUS: Record<string, string> = { none: "0px", sm: "0.125rem", "": "0.25rem", md: "0.375rem", lg: "0.5rem", xl: "0.75rem", "2xl": "1rem", "3xl": "1.5rem", full: "9999px" }
const DEFAULT_TEXT: Record<string, [string, string]> = { xs: ["0.75rem", "1rem"], sm: ["0.875rem", "1.25rem"], base: ["1rem", "1.5rem"], lg: ["1.125rem", "1.75rem"], xl: ["1.25rem", "1.75rem"], "2xl": ["1.5rem", "2rem"], "3xl": ["1.875rem", "2.25rem"], "4xl": ["2.25rem", "2.5rem"], "5xl": ["3rem", "1"], "6xl": ["3.75rem", "1"], "7xl": ["4.5rem", "1"], "8xl": ["6rem", "1"], "9xl": ["8rem", "1"] }
const DEFAULT_WEIGHT: Record<string, string> = { thin: "100", extralight: "200", light: "300", normal: "400", medium: "500", semibold: "600", bold: "700", extrabold: "800", black: "900" }
const DEFAULT_TRACKING: Record<string, string> = { tighter: "-0.05em", tight: "-0.025em", normal: "0em", wide: "0.025em", wider: "0.05em", widest: "0.1em" }
const DEFAULT_LEADING: Record<string, string> = { none: "1", tight: "1.25", snug: "1.375", normal: "1.5", relaxed: "1.625", loose: "2", 3: "0.75rem", 4: "1rem", 5: "1.25rem", 6: "1.5rem", 7: "1.75rem", 8: "2rem", 9: "2.25rem", 10: "2.5rem" }

/** Where version 3 keeps each family in `theme`. */
export const CONFIG_KEYS: Record<Namespace, string> = { color: "colors", spacing: "spacing", radius: "borderRadius", text: "fontSize", "font-weight": "fontWeight", font: "fontFamily", tracking: "letterSpacing", leading: "lineHeight", shadow: "boxShadow", container: "maxWidth" }

/**
 * The project's Tailwind scales, from its config (version 3) or stylesheet (version 4, Uniwind),
 * on top of Tailwind's own defaults.
 */
export class TailwindTheme {
  readonly version: 3 | 4
  /** The stylesheets that take part, with the variables they set. */
  readonly sheets: { file: string; variables: CssVariable[] }[]
  /** Points one spacing step adds in version 4, where any number is a valid step. */
  readonly spacingUnit: number | null
  private readonly scales = new Map<Namespace, Map<string, ThemeStep>>()
  /** Light values of every variable, for following `var()`. */
  private readonly variables = new Map<string, string>()

  /** Reads the theme, or returns null when the project doesn't use Tailwind. */
  static read(workspace: Workspace, evaluator: Evaluator): TailwindTheme | null {
    const dependencies = allDependencies(workspace.layout.pkg)
    return "nativewind" in dependencies || "uniwind" in dependencies || "tailwindcss" in dependencies ? new TailwindTheme(workspace, evaluator) : null
  }

  /** Collects defaults first, then what the project says. */
  private constructor(workspace: Workspace, evaluator: Evaluator) {
    const config = ["tailwind.config.js", "tailwind.config.ts", "tailwind.config.cjs", "tailwind.config.mjs"].find((file) => workspace.text(file) !== null)
    const parsed = workspace.files().filter((file) => file.endsWith(".css")).map((file) => ({ file, sheet: readCss(workspace.text(file) ?? "") }))
    this.version = parsed.some(({ sheet }) => sheet.imports.some((name) => /^(tailwindcss|uniwind)/.test(name)) || sheet.variables.some((variable) => variable.theme)) ? 4 : 3
    this.sheets = parsed.map(({ file, sheet }) => ({ file, variables: sheet.variables }))

    // Defaults
    const installed = findInstalled(workspace.layout.app)
    this.defaults(installed)

    // CSS variables: version 4 themes, and the values `var()` stands for in version 3 configs
    for (const { variables } of this.sheets) for (const variable of variables) if (!variable.dark && !this.ownVariables.has(variable.name)) {
      this.variables.set(variable.name, variable.value)
      this.ownVariables.add(variable.name)
    }
    if (this.version === 4) for (const name of this.ownVariables) this.addVariable(name, this.variables.get(name) as string, name)
    const unit = this.version === 4 ? this.number(this.variables.get("spacing") ?? "0.25rem") : null
    this.spacingUnit = typeof unit === "number" ? unit : null

    // JavaScript config
    if (config) {
      const value = evaluator.exported(config, "default")
      if (value.kind === "object") this.addConfig(value, evaluator)
    }
  }

  /** Variables the project sets, as opposed to Tailwind's defaults. */
  private readonly ownVariables = new Set<string>()

  /** The steps of one family. */
  scale(namespace: Namespace): Map<string, ThemeStep> {
    let scale = this.scales.get(namespace)
    if (!scale) this.scales.set(namespace, (scale = new Map()))
    return scale
  }

  /** The value behind `var(--x)` chains and light `calc()`, as text. */
  resolve(raw: string, depth = 0): string {
    if (depth > 8 || !raw.includes("var(")) return raw
    return this.resolve(raw.replace(/var\(\s*--([\w-]+)\s*(?:,\s*([^()]*))?\)/g, (whole, name: string, fallback?: string) => this.variables.get(name) ?? fallback ?? whole.replace("var(", "unknown(")), depth + 1)
  }

  /** The variable a value simply points at, following chains: `var(--background)` → `background`. */
  pointsAt(name: string): string {
    const target = /^(?:hsl|rgb|oklch)?\(?\s*var\(\s*--([\w-]+)\s*\)\s*\)?$/.exec(this.variables.get(name) ?? "")?.[1]
    return target && target !== name && this.ownVariables.has(target) ? this.pointsAt(target) : name
  }

  /** A CSS length as the phone sees it: points, a percentage, or null when it depends on the font. */
  number(raw: string | number): number | string | null {
    if (typeof raw === "number") return raw
    const text = this.resolve(raw).trim()
    const sum = /^calc\(\s*([\d.]+)(px|rem)\s*([+-])\s*([\d.]+)(px|rem)\s*\)$/.exec(text)
    if (sum) return tidy(Number(sum[1]) * (sum[2] === "rem" ? REM : 1) + (sum[3] === "-" ? -1 : 1) * Number(sum[4]) * (sum[5] === "rem" ? REM : 1))
    const match = /^(-?[\d.]+)(px|rem|%|em)?$/.exec(text)
    if (!match) return null
    const amount = Number(match[1])
    if (Number.isNaN(amount)) return null
    if (match[2] === "rem") return tidy(amount * REM)
    if (match[2] === "%") return `${amount}%`
    if (match[2] === "em") return amount === 0 ? 0 : null
    return match[2] === "px" || amount === 0 ? amount : null
  }

  // ---------- Building ---------- //

  /** Tailwind's own scales, with colours from the installed copy so they match its version. */
  private defaults(installed: string | null): void {
    const add = (namespace: Namespace, steps: Record<string, string>): void => {
      for (const [key, raw] of Object.entries(steps)) this.scale(namespace).set(key, this.step(namespace, raw))
    }
    for (const step of DEFAULT_SPACING) this.scale("spacing").set(String(step), { raw: `${step / 4}rem`, value: step * 4 })
    this.scale("spacing").set("px", { raw: "1px", value: 1 })
    add("radius", DEFAULT_RADIUS)
    add("font-weight", DEFAULT_WEIGHT)
    add("tracking", DEFAULT_TRACKING)
    add("leading", DEFAULT_LEADING)
    for (const [key, [size, line]] of Object.entries(DEFAULT_TEXT)) this.scale("text").set(key, { ...this.step("text", size), with: { lineHeight: this.step("leading", line) } })
    add("color", { transparent: "transparent", black: "#000000", white: "#ffffff" })
    if (!installed) return

    if (this.version === 4) {
      // Version 4 ships its theme as CSS
      const theme = readText(join(installed, "theme.css"))
      if (!theme) return
      this.scale("radius").clear()
      add("radius", { none: "0px", full: "9999px" })
      for (const variable of readCss(theme).variables) {
        this.variables.set(variable.name, variable.value)
        this.addVariable(variable.name, variable.value)
      }
    } else {
      // Version 3 ships its palette as a plain object in a module
      const palette = readText(join(installed, "lib/public/colors.js")) ?? readText(join(installed, "src/public/colors.js")) ?? ""
      for (const family of palette.matchAll(/(\w+):\s*\{([^{}]*#[^{}]*)\}/g)) for (const shade of (family[2] as string).matchAll(/(\d+):\s*["'](#\w+)["']/g)) this.scale("color").set(`${family[1]}-${shade[1]}`, { raw: shade[2] as string, value: shade[2] as string })
    }
  }

  /** Turns `--color-ink` and friends into steps. */
  private addVariable(name: string, raw: string, variable?: string): void {
    const match = /^(color|spacing|radius|text|font-weight|font|tracking|leading|shadow|container)-(.+)$/.exec(name)
    if (!match) return
    const [, family, key] = match as unknown as [string, Namespace, string]
    if (raw === "initial") {
      this.scale(family).delete(key)
      if (key === "*") this.scale(family).clear()
      return
    }

    // --text-title--line-height belongs to --text-title
    const extra = /^(.+)--(line-height|letter-spacing|font-weight)$/.exec(key)
    if (extra) {
      const owner = this.scale("text").get(extra[1] as string)
      const field = extra[2] === "line-height" ? "lineHeight" : extra[2] === "letter-spacing" ? "letterSpacing" : "fontWeight"
      const ns: Namespace = field === "lineHeight" ? "leading" : field === "letterSpacing" ? "tracking" : "font-weight"
      if (owner) owner.with = { ...owner.with, [field]: { ...this.step(ns, raw), ...(variable ? { variable } : {}) } }
      return
    }
    this.scale(family).set(key, { ...this.step(family, raw), ...(variable ? { variable } : {}) })
  }

  /** Applies `theme` and `theme.extend` of a config, presets first. */
  private addConfig(config: Value & { kind: "object" }, evaluator: Evaluator): void {
    const presets = config.entries.get("presets")
    if (presets?.kind === "array") for (const preset of presets.items) if (preset.kind === "object") this.addConfig(preset, evaluator)
    const theme = config.entries.get("theme")
    if (theme?.kind !== "object") return
    const extend = theme.entries.get("extend")
    for (const namespace of Object.keys(CONFIG_KEYS) as Namespace[]) {
      const key = CONFIG_KEYS[namespace]
      const own = theme.entries.get(key)
      if (own?.kind === "object") {
        // A complete object replaces the defaults; one with unreadable parts only adds to them
        if (own.complete) this.scale(namespace).clear()
        this.addScale(namespace, own)
      }
      const more = extend?.kind === "object" ? extend.entries.get(key) : undefined
      if (more?.kind === "object") this.addScale(namespace, more)
    }
  }

  /** Adds one config object to a scale, joining nested keys: `{ brand: { 500 } }` → `brand-500`. */
  private addScale(namespace: Namespace, object: Value & { kind: "object" }, prefix = ""): void {
    for (const [name, value] of object.entries) {
      const key = name === "DEFAULT" ? prefix : prefix ? `${prefix}-${name}` : name
      if (value.kind === "scalar" && (typeof value.value === "string" || typeof value.value === "number")) this.scale(namespace).set(key, { ...this.step(namespace, value.value), origin: value })
      else if (value.kind === "object" && namespace !== "text") this.addScale(namespace, value, key)
      else if (value.kind === "array" && namespace === "font") {
        const [first] = value.items
        if (first?.kind === "scalar" && typeof first.value === "string") this.scale("font").set(key, { raw: first.value, value: first.value, origin: { ...first, ...(value.slot ? { slot: value.slot } : {}) } })
      } else if (value.kind === "array" && namespace === "text") this.addTextSize(key, value)
    }
  }

  /** A text size with its line height: `["16px", "24px"]` or `["16px", { lineHeight, letterSpacing, fontWeight }]`. */
  private addTextSize(key: string, value: Value & { kind: "array" }): void {
    const [size, rest] = value.items
    if (size?.kind !== "scalar" || (typeof size.value !== "string" && typeof size.value !== "number")) return
    const part = (from: Value | undefined, namespace: Namespace): ThemeStep | undefined => (from?.kind === "scalar" && (typeof from.value === "string" || typeof from.value === "number") ? { ...this.step(namespace, from.value), origin: from } : undefined)
    const companions = rest?.kind === "object"
      ? { lineHeight: part(rest.entries.get("lineHeight"), "leading"), letterSpacing: part(rest.entries.get("letterSpacing"), "tracking"), fontWeight: part(rest.entries.get("fontWeight"), "font-weight") }
      : { lineHeight: part(rest, "leading") }
    this.scale("text").set(key, { ...this.step("text", size.value), origin: size, with: Object.fromEntries(Object.entries(companions).filter(([, step]) => step)) })
  }

  /** Reads one value the way its family is used. */
  private step(namespace: Namespace, raw: string | number): ThemeStep {
    if (namespace === "color") {
      const text = this.resolve(String(raw))
      // Themes that store bare HSL parts wrap them in hsl() where they are used
      return { raw, value: /unknown\(/.test(text) ? null : text }
    }
    if (namespace === "font" || namespace === "shadow") return { raw, value: this.resolve(String(raw)).split(namespace === "font" ? "," : "\0")[0]?.replace(/^["']|["']$/g, "") ?? null }
    if (namespace === "font-weight") return { raw, value: String(raw) }
    return { raw, value: this.number(raw) }
  }
}

/** Rounds away floating point dust. */
export function tidy(value: number): number {
  return Math.round(value * 1000) / 1000
}

/** The installed `tailwindcss` package an app would load. */
function findInstalled(app: string): string | null {
  for (let dir = app; ; dir = dirname(dir)) {
    const candidate = join(dir, "node_modules/tailwindcss")
    if (existsSync(candidate)) return candidate
    if (dir === dirname(dir)) return null
  }
}

/** A file's text, or null. */
function readText(path: string): string | null {
  try {
    return readFileSync(path, "utf8")
  } catch {
    return null
  }
}
