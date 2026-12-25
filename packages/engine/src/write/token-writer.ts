import type * as t from "@babel/types"
import { EngineError } from "../errors.ts"
import { parseColor, toHslTriple } from "../read/color.ts"
import type { Value } from "../read/evaluator.ts"
import type { TokenDef, TokenSite } from "../read/tokens.ts"
import { calleeName, isFunction, memberName, startOf, unwrap, walk, type Node } from "../source/ast.ts"
import type { Binding, SourceFile } from "../source/source-file.ts"
import type { Scribe } from "./scribe.ts"
import { SyntaxWriter } from "./syntax.ts"

/** How the project's components usually get at a theme that follows light and dark. */
interface HookUse { names: string; hook: string; source: string; imported: string; path: string[] }

/** Writes design tokens: reading one from code, and changing what one is worth. */
export class TokenWriter {
  private readonly scribe: Scribe

  /** Makes its edits through `scribe`. */
  constructor(scribe: Scribe) {
    this.scribe = scribe
  }

  // ---------- Using a token ---------- //

  /**
   * An expression that reads a token at some place in a file, adding an import when the file doesn't have one yet.
   * `find` locates the place again after the file changed. Null when the token follows light and dark and nothing
   * at that place does.
   */
  expression(file: string, token: TokenDef, find: (source: SourceFile) => Node): string | null {
    const source = this.scribe.model.workspace.require(file)
    const inScope = this.reachable(source, find(source), token)
    if (inScope) return inScope
    if (!token.access.length) throw new EngineError("refused", `\`${token.name}\` lives in ${token.file}, which this code can't read as a value.`, "Use it through a class name instead.")
    if (token.access.every((access) => access.themed)) return null

    // Import it the way the rest of the project does
    const { access, specifier } = this.usualImport(file, token)
    const local = this.scribe.import(file, { source: specifier, imported: access.name, ...(access.name === "default" ? { local: "theme" } : {}) })
    return SyntaxWriter.path(source, [local, ...access.path])
  }

  /**
   * Like `expression`, for a token with a light and a dark value: brings the project's theme hook into the
   * component around the place, then reads the token from it.
   */
  hooked(file: string, token: TokenDef, find: (source: SourceFile) => Node): string {
    const direct = this.expression(file, token, find)
    if (direct) return direct
    const use = this.usualHook(token)
    const refusal = (): never => {
      throw new EngineError("refused", `\`${token.name}\` changes between light and dark, and this component doesn't read the theme yet.`, "Add your theme hook to the component first.")
    }
    if (!use) return refusal()
    const holds = (): t.BlockStatement | null => {
      const source = this.scribe.model.workspace.require(file)
      const component = componentAround(source, find(source))
      return component && isFunction(component) && component.body.type === "BlockStatement" ? component.body : null
    }
    if (!holds()) return refusal()

    // The import, then the first line of the component
    const target = this.scribe.model.workspace.resolver.resolve(use.source, use.imported)
    const local = this.scribe.import(file, { source: target ? this.specifierFor(file, use, target) : use.imported, imported: use.hook })
    const body = holds() as t.BlockStatement
    this.scribe.edit(file, (_, patch, source) => {
      const { eol, indent, semicolons } = source.conventions()
      const first = body.body[0]
      const line = `const ${use.names} = ${local}()${semicolons ? ";" : ""}`
      const outer = source.indentAt(startOf(body))
      if (first) patch.insert(startOf(first), `${line}${eol}${source.indentAt(startOf(first))}`)
      else patch.insert(startOf(body) + 1, `${eol}${outer}${indent}${line}${eol}${outer}`)
    })
    const after = this.scribe.model.workspace.require(file)
    return this.reachable(after, find(after), token) ?? refusal()
  }

  /** The shortest way to say a token with the names visible at a place, or null. */
  reachable(source: SourceFile, at: Node, token: TokenDef): string | null {
    const { evaluator, tokens } = this.scribe.model
    const candidates: string[][] = []
    for (const [name, bound] of visible(source, at)) {
      if (!canHoldTheme(bound)) continue
      const value = evaluator.bound(bound, { file: source, node: at, env: new Map() })
      const path = findToken(value, (inner) => tokens.of(inner) === token, Boolean(token.dark))
      if (path) candidates.push([name, ...path])
    }
    // A theme from a hook that can't be read: copy how a neighbouring token is said here
    if (!candidates.length) walk(source.ast.program, (node) => {
      if (node.type !== "MemberExpression" || node.computed || candidates.length) return
      const known = this.scribe.model.styles.tokenAt(node, source)
      if (!known || known === token || parentName(known.name) !== parentName(token.name)) return
      const root = rootName(node)
      const bound = root && source.lookup(root, at)
      if (bound && bound === source.lookup(root, node) && !tokens.of(evaluator.evaluate(node, source))) candidates.push([source.raw(node.object), token.name.split(".").at(-1) as string])
    })
    const best = candidates.sort((a, b) => a.length - b.length)[0]
    return best ? SyntaxWriter.path(source, best) : null
  }

  /** The import other files use for a token's theme object. */
  private usualImport(file: string, token: TokenDef): { access: TokenDef["access"][number]; specifier: string } {
    const { workspace } = this.scribe.model
    const votes = new Map<string, { access: TokenDef["access"][number]; specifier: string; count: number }>()
    for (const other of workspace.scripts()) {
      const source = workspace.source(other)
      for (const node of source?.imports() ?? []) {
        const target = workspace.resolver.resolve(other, node.source.value)
        if (!target) continue
        for (const item of node.specifiers) {
          const imported = item.type === "ImportDefaultSpecifier" ? "default" : item.type === "ImportSpecifier" ? (item.imported.type === "Identifier" ? item.imported.name : item.imported.value) : null
          if (!imported) continue
          const access = token.access.find((candidate) => !candidate.themed && candidate.name === imported && this.scribe.model.evaluator.exportPlace(target, imported)?.file.file === candidate.file)
          if (!access) continue
          const key = `${imported}\0${target}`
          const vote = votes.get(key) ?? { access, specifier: workspace.resolver.specifier(file, target), count: 0 }
          // An alias reads the same from everywhere; a relative path has to be worked out again
          if (!node.source.value.startsWith(".")) vote.specifier = node.source.value
          vote.count++
          votes.set(key, vote)
        }
      }
    }
    const best = [...votes.values()].sort((a, b) => b.count - a.count)[0]
    if (best) return best
    const access = [...token.access].filter((candidate) => !candidate.themed).sort((a, b) => Number(a.name === "default") - Number(b.name === "default") || a.path.length - b.path.length)[0] as TokenDef["access"][number]
    return { access, specifier: workspace.resolver.specifier(file, access.file) }
  }

  /** The most common `const … = useSomething()` that reaches a token. */
  private usualHook(token: TokenDef): HookUse | null {
    const { workspace, evaluator, tokens } = this.scribe.model
    const votes = new Map<string, HookUse & { count: number }>()
    for (const file of workspace.scripts()) {
      const source = workspace.source(file)
      if (!source?.elements.length) continue
      walk(source.ast.program, (node) => {
        if (node.type !== "VariableDeclarator" || !node.init) return
        const call = unwrap(node.init)
        const hook = calleeName(call)
        if (call.type !== "CallExpression" || !hook || !/^use[A-Z]/.test(hook) || call.arguments.length || call.callee.type !== "Identifier") return
        const bound = source.topLevel().get(hook)
        if (bound?.kind !== "import") return
        const path = findToken(evaluator.evaluate(call, source), (inner) => tokens.of(inner) === token, true)
        // Names this declaration introduces have to be enough to say the token
        if (!path || (node.id.type === "ObjectPattern" && !node.id.properties.some((property) => property.type === "ObjectProperty" && property.key.type === "Identifier" && property.key.name === path[0]))) return
        const names = node.id.type === "ObjectPattern" ? `{ ${path[0]} }` : source.raw(node.id)
        const key = `${names} ${bound.imported}`
        const vote = votes.get(key) ?? { names, hook: bound.imported, source: file, imported: bound.source, path, count: 0 }
        vote.count++
        votes.set(key, vote)
      })
    }
    return [...votes.values()].sort((a, b) => b.count - a.count)[0] ?? null
  }

  /** How to import a hook from another file: its alias, or a fresh relative path. */
  private specifierFor(file: string, use: HookUse, target: string): string {
    return use.imported.startsWith(".") ? this.scribe.model.workspace.resolver.specifier(file, target) : use.imported
  }

  // ---------- Changing a token ---------- //

  /** Gives a token a new value, in the form its file uses. */
  change(token: TokenDef, value: string | number, mode: "light" | "dark"): void {
    const site = mode === "dark" ? token.darkSite : token.light
    if (!site) throw new EngineError("refused", `\`${token.name}\` has the same value in light and dark.`, "Change its light value, or add a dark one in code.")
    const text = this.scribe.model.workspace.text(site.file) ?? ""
    const written = this.write(site, text.slice(site.start, site.end), value, token)
    const next = text.slice(0, site.start) + written + text.slice(site.end)
    if (site.form === "js") this.scribe.edit(site.file, (_, patch) => void patch.replace(site.start, site.end, written))
    else {
      this.scribe.model.workspace.stage(site.file, next)
      this.scribe.model.changed([site.file])
    }
  }

  /** A value in the notation already used at a site: same unit, same colour form. */
  private write(site: TokenSite, old: string, value: string | number, token: TokenDef): string {
    if (site.form === "js") {
      const source = this.scribe.model.workspace.require(site.file)
      // "16px" and "16" stay strings
      const quoted = /^(["'`])(-?[\d.]+)(px|rem)?\1$/.exec(old.trim())
      if (typeof value === "number" && quoted) return SyntaxWriter.literal(source, quoted[3] === "rem" ? inRem(value) : `${value}${quoted[3] ?? ""}`)
      if (token.group === "color" && !parseColor(value)) throw new EngineError("refused", `“${value}” isn't a colour.`, "Use a hex value such as #FF5B2E.")
      return SyntaxWriter.literal(source, value)
    }
    if (token.group === "color") {
      const color = parseColor(value)
      if (!color) throw new EngineError("refused", `“${value}” isn't a colour.`, "Use a hex value such as #FF5B2E.")
      return site.form === "hsl" ? toHslTriple(color) : String(value)
    }
    if (typeof value === "string") {
      if (/[;{}]/.test(value)) throw new EngineError("refused", "That value can't go in a stylesheet.")
      return value
    }
    const unit = /^-?[\d.]+(px|rem|em)?$/.exec(old.trim())?.[1]
    return unit === "rem" ? inRem(value) : unit ? `${value}${unit}` : token.group === "type" && /weight/.test(token.name) ? String(value) : `${value}px`
  }
}

// ---------- Helpers ---------- //

/** Points as `rem`, 16 to one. */
function inRem(points: number): string {
  return `${Math.round((points / 16) * 10000) / 10000}rem`
}

/** The path to a value inside another, nearest first. Never goes through one half of a theme when the value has two. */
function findToken(value: Value, matches: (value: Value) => boolean, themed: boolean): string[] | null {
  let level: { value: Value; path: string[] }[] = [{ value, path: [] }]
  for (let depth = 0; depth < 5 && level.length; depth++) {
    const next: typeof level = []
    for (const item of level) {
      if (item.value.kind === "scalar" && matches(item.value)) return item.path
      if (item.value.kind === "object") for (const [name, inner] of item.value.entries) if (!themed || !/^(light|dark)/i.test(name)) next.push({ value: inner, path: [...item.path, name] })
    }
    level = next
  }
  return null
}

/** Every name visible at a place, innermost first. */
function visible(source: SourceFile, at: Node): Map<string, Binding> {
  const names = new Map<string, Binding>()
  const wanted = new Set<string>()
  walk(source.ast.program, (node) => {
    if (node.type === "Identifier") wanted.add(node.name)
  })
  for (const name of wanted) {
    const bound = source.lookup(name, at)
    if (bound) names.set(name, bound)
  }
  return names
}

/** True for names that could be a theme: project imports and constants, not arguments or functions. */
function canHoldTheme(bound: Binding): boolean {
  return (bound.kind === "import" && !bound.typeOnly) || (bound.kind === "var" && !bound.reassigned && Boolean(bound.init))
}

/** The function component around a place: the outermost function that isn't a callback. */
export function componentAround(source: SourceFile, at: Node): Node | null {
  let found: Node | null = null
  for (const above of source.ancestors(at)) if (isFunction(above)) found = above
  return found
}

/** `colors.text` → `colors`. */
function parentName(name: string): string {
  return name.split(".").slice(0, -1).join(".")
}

/** The name a member chain starts from. */
function rootName(node: t.MemberExpression): string {
  let at: Node = node
  while (at.type === "MemberExpression" && memberName(at) !== null) at = unwrap(at.object)
  return at.type === "Identifier" ? at.name : ""
}

