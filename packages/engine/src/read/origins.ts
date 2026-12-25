import type * as t from "@babel/types"
import type { Origin, TextInfo, Through } from "@splay/protocol"
import { calleeName, isFunction, keyName, startOf, tagName, walk, type Node } from "../source/ast.ts"
import type { SourceFile } from "../source/source-file.ts"
import type { Workspace } from "../source/workspace.ts"
import { plainValue, type ElementReader } from "./elements.ts"
import type { ElementStyle, StyleDecl, StyleReader } from "./styles.ts"
import { textPieces } from "./text.ts"
import { outerFunction, type Source, type Traced, type Tracer } from "./tracer.ts"

/** An element's text, and where it is written when that isn't between the element's own tags. */
export interface TracedText { info: TextInfo; source?: Source }

/** Live words are cut off at this length, so longer ones are compared by how they begin. */
const LIVE_WORDS = 200

/**
 * Decides where a value is really written, from every place it could be. It answers only when one place is left;
 * otherwise it names the places. Reading and editing both ask here, so what is shown as editable can be edited.
 */
export class Origins {
  private readonly workspace: Workspace
  private readonly elements: ElementReader
  private readonly tracer: Tracer
  /** Screens' titles by file, for saying "Today" rather than "app/(tabs)/index.tsx". Kept up to date by the engine. */
  titles = new Map<string, string>()

  /** Reads through the model's parts. */
  constructor(workspace: Workspace, elements: ElementReader, tracer: Tracer) {
    this.workspace = workspace
    this.elements = elements
    this.tracer = tracer
  }

  // ---------- Text ---------- //

  /** The text of an element, followed to where it is written. Undefined when it shows no text of its own. */
  text(file: SourceFile, element: t.JSXElement, through?: Through): TracedText | undefined {
    const own = this.elements.text(file, element)
    if (own?.editable) return { info: own }
    const traced = this.tracer.words(element, this.tracer.scope(file, element, through))
    if (!traced) return own && { info: own }

    // `{children}` in a View holds elements, not words
    if (!own && !traced.sources.length && this.elements.kind(file, element, tagName(element)) !== "text") return undefined
    if (!own && !through?.text && !traced.sources.length && !traced.lost) return undefined
    const shown = through?.text ?? own?.value ?? ""
    const chosen = this.choose(traced, through?.text)
    // With more beside it, the words are only this value's when nothing else shows
    if (traced.beside && (typeof chosen === "string" || through?.text === undefined || !this.shows(chosen, through.text))) return own && { info: own }
    if (typeof chosen === "string") return { info: { value: shown, editable: false, reason: `${chosen}.` } }
    const fixed = chosen.kind === "value" ? this.entangled(chosen) : null
    const from = this.origin(chosen, file)
    const info = { value: this.wordsOf(chosen), ...(from ? { from } : {}) }
    return fixed ? { info: { ...info, editable: false, reason: `${fixed}.` } } : { info: { ...info, editable: true }, source: chosen }
  }

  /** The one place a text comes from, or why that can't be said. */
  private choose(traced: Traced, shown: string | undefined): Source | string {
    const { sources, lost } = traced
    if (lost) return sources.length ? `${lost}, or from ${this.places(sources)}` : lost
    const [only] = sources
    if (!only) return "Nothing sets this text here"
    if (sources.length === 1) return only
    const matches = shown === undefined ? sources : sources.filter((source) => this.shows(source, shown))
    if (matches.length === 1) return matches[0] as Source
    if (!matches.length) return `The words on screen don't match any of the ${sources.length} places that could set them`
    return `${matches.length} places ${shown === undefined ? "can set this" : "say exactly this"}, so Splay can't tell which one you mean: ${this.places(matches)}`
  }

  /** Whether a place would put these words on screen. */
  private shows(source: Source, shown: string): boolean {
    const plain = (text: string): string => text.replace(/\s+/g, " ").trim()
    const parts = this.partsOf(source)
    const wanted = plain(shown)
    const cut = shown.length >= LIVE_WORDS
    if (parts.length === 1) return cut ? plain(parts[0] as string).startsWith(wanted) : plain(parts[0] as string) === wanted
    const pattern = parts.map((part) => part.replace(/\s+/g, " ").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".*")
    return !cut && new RegExp(`^\\s*${pattern}\\s*$`, "s").test(shown.replace(/\s+/g, " "))
  }

  /** The fixed words of a place, split where something computed goes. */
  private partsOf(source: Source): string[] {
    if (source.kind === "template" && source.node.type === "TemplateLiteral") return source.node.quasis.map((quasi) => quasi.value.cooked ?? quasi.value.raw)
    if (source.kind !== "children" || source.node.type !== "JSXElement") return [String(plainValue(source.node)?.value ?? "")]
    const parts = [""]
    for (const piece of textPieces(source.scope.file, source.node) ?? []) {
      if (piece.kind === "hole") parts.push("")
      else parts[parts.length - 1] += piece.value
    }
    return parts
  }

  /** The words of a place, with `{…}` where something computed goes. */
  wordsOf(source: Source): string {
    const { node } = source
    if (source.kind === "template" && node.type === "TemplateLiteral") return this.partsOf(source).map((part, index) => part + (node.expressions[index] ? holeText(source.scope.file, node.expressions[index] as Node) : "")).join("")
    if (source.kind === "children" && node.type === "JSXElement") return this.elements.text(source.scope.file, node)?.value ?? ""
    return this.partsOf(source)[0] ?? ""
  }

  // ---------- Styles ---------- //

  /** An element's styles, with the values that come through props followed to where they are written. */
  styles(reader: StyleReader, file: SourceFile, element: t.JSXElement, through?: Through): ElementStyle {
    const scope = this.tracer.scope(file, element, through)
    const passed = new Set<string>()
    const style = reader.read(file, element, (layer) => {
      // style={style}: what the element that draws this component sets
      const above = layer.passedIn && !layer.when ? this.tracer.passes(layer.place.node, scope) : null
      if (!above) return null
      passed.add(`${layer.reason}.`)
      return this.styles(reader, above.file, above.element, above.through).decls.filter((decl) => above.attributes.includes(decl.layer.attribute)).map((decl) => ({ ...decl, owner: decl.owner ?? above, from: decl.from ?? this.onElement(above.file, above.element, above.element.openingElement, file) }))
    })

    const decls = style.decls.flatMap((decl): StyleDecl[] => {
      if (decl.owner || decl.editable || decl.layer.animated || decl.site.kind !== "property") return [decl]
      const { place } = decl.site
      const at = place.file === file ? scope : { file: place.file, given: scope.given, rows: scope.rows }
      const traced = place.env.size ? null : this.tracer.trace(decl.site.value, at, (node, inside) => Boolean(reader.tokenAt(node, inside)))
      if (!traced) return [decl]
      const { sources, lost } = traced
      if (lost || !sources.length || sources.some((source) => source.kind !== "value")) return [lost && /comes in through/.test(decl.reason ?? "") ? { ...decl, reason: lost } : decl]
      // `inks[spot.ink]` picks among the theme's own colours; changing one here would change it everywhere
      if (sources.some((source) => reader.definesToken(source.node, source.scope.file))) return [decl]
      if (sources.length > 1 && new Set(sources.map((source) => source.when)).size < sources.length) return [{ ...decl, reason: `${sources.length} places can set this: ${this.places(sources)}` }]
      return sources.flatMap((source) => {
        const from = this.origin(source, file)
        const value = reader.valueAt(decl, source.node, source.scope.file)
        const when = [decl.when, source.when].filter(Boolean).join(" && ")
        const { reason: _, ...rest } = decl
        return value ? [{ ...rest, ...value, raw: source.scope.file.raw(source.node), site: { kind: "property" as const, place: { file: source.scope.file, node: source.node, env: new Map() }, value: source.node }, key: `${source.scope.file.file}:${startOf(source.node)}`, source, ...(from ? { from } : {}), ...(when ? { when } : {}) }] : []
      })
    })
    return { ...style, decls, notes: style.notes.filter((note) => !passed.has(note)) }
  }

  // ---------- Where it is ---------- //

  /** Where a value is written, in words. Undefined when it is on the element itself. */
  origin(source: Source, shown: SourceFile): Origin | undefined {
    const { via, scope, node } = source
    const line = (file: SourceFile, at: Node): number => file.position(startOf(at)).line + 1
    if (!via) return undefined
    if (via.kind === "prop") return this.onElement(via.scope.file, via.element, node, shown)
    if (via.kind === "default") {
      // Writing it on the element that left it out changes that one alone
      const uses = via.element && via.scope ? this.uses(via.scope.file, via.element) : undefined
      return { label: `${via.tag ? `${via.tag}'s default` : "The default"} ${words(via.name)}`, file: scope.file.file, line: line(scope.file, node), shared: uses !== 1, ...(uses ? { uses } : {}) }
    }
    const place = scope.file === shown ? "in this file" : scope.file.file
    const uses = via.list ? undefined : this.readers(scope.file, via.name)
    return { label: `In ${via.list ? `the ${words(via.name)} list` : via.name}, ${place}`, file: scope.file.file, line: line(scope.file, node), shared: uses !== 1, ...(uses ? { uses } : {}) }
  }

  /** Something written on an element: "Set where Today uses Button". */
  private onElement(file: SourceFile, element: t.JSXElement, at: Node, shown: SourceFile): Origin {
    const uses = this.uses(file, element)
    const where = this.nameOf(file, element)
    return { label: `Set where ${where ?? (file === shown ? "this file" : file.file)} uses ${tagName(element)}`, file: file.file, line: file.position(startOf(at)).line + 1, ref: { file: file.file, index: file.indexOf(element), hash: file.hash }, shared: uses !== 1, ...(uses ? { uses } : {}) }
  }

  /** How many places on screen an element stands for, as far as the source tells. Undefined for rows of a list. */
  private uses(file: SourceFile, element: t.JSXElement, depth = 0): number | undefined {
    if (this.elements.repeated(file, element)) return undefined
    const component = outerFunction(file, element)
    const above = component ? this.tracer.usesOf(file, component) : []
    if (!above.length || depth > 6) return 1
    let total = 0
    for (const ref of above) {
      const source = this.workspace.source(ref.file)
      const user = source?.elements[ref.index]
      const uses = source && user ? this.uses(source, user.node, depth + 1) : undefined
      if (uses === undefined) return undefined
      total += uses
    }
    return total
  }

  /** How many places read a constant, over the whole project. Undefined when a component that repeats does. */
  private readers(file: SourceFile, name: string): number | undefined {
    let total = 0
    const count = (source: SourceFile, local: string): boolean => {
      for (const reference of source.references(local)) {
        if (source.parent(reference)?.type === "ExportSpecifier" || source.parent(reference)?.type === "VariableDeclarator" && (source.parent(reference) as t.VariableDeclarator).id === reference) continue
        const element = [...source.ancestors(reference)].find((above): above is t.JSXElement => above.type === "JSXElement")
        const uses = element ? this.uses(source, element) : undefined
        if (uses === undefined) return false
        total += uses
      }
      return true
    }
    if (!count(file, name)) return undefined
    for (const { source, bound } of this.importers(file.file)) if ((bound.imported === name || bound.imported === "*") && !count(source, bound.name)) return undefined
    return total || undefined
  }

  /** The files that import a file, and what they call each thing they take. */
  private importers(file: string): { source: SourceFile; bound: { name: string; imported: string } }[] {
    const stem = file.replace(/(\/index)?\.\w+$/, "").split("/").at(-1) ?? ""
    return this.workspace.scripts().flatMap((other) => {
      if (other === file || !this.workspace.text(other)?.includes(stem)) return []
      const source = this.workspace.source(other)
      if (!source) return []
      return [...source.topLevel().values()].flatMap((bound) => (bound.kind === "import" && this.workspace.resolver.resolve(other, bound.source) === file ? [{ source, bound }] : []))
    })
  }

  /** What to call the component around an element: the screen's title, or the component's name. */
  private nameOf(file: SourceFile, element: t.JSXElement): string | null {
    const fn = outerFunction(file, element)
    const holder = fn && file.parent(fn)
    const name = fn && isFunction(fn) && "id" in fn && fn.id ? (fn.id as t.Identifier).name : holder?.type === "VariableDeclarator" && holder.id.type === "Identifier" ? holder.id.name : holder?.type === "CallExpression" && file.parent(holder)?.type === "VariableDeclarator" ? ((file.parent(holder) as t.VariableDeclarator).id as t.Identifier).name : null
    const exported = file.exports().get("default")
    const main = !name || (exported?.kind === "local" ? exported.name === name : exported?.kind === "node" && exported.node === fn)
    return (main ? this.titles.get(file.file) : undefined) ?? name
  }

  /** The first few places, for a sentence. */
  private places(sources: Source[]): string {
    const named = [...new Set(sources.map(({ scope, node }) => `${scope.file.file} line ${scope.file.position(startOf(node)).line + 1}`))]
    return named.slice(0, 2).join(" and ") + (named.length > 2 ? ` and ${named.length - 2} more` : "")
  }

  // ---------- Safety ---------- //

  /** Why a string can't be reworded without breaking code that relies on it. Null when it is only words. */
  entangled(source: Source): string | null {
    const { node, via } = source
    const { file } = source.scope
    if (node.type !== "StringLiteral" && node.type !== "TemplateLiteral") return null
    const value = String(plainValue(node)?.value ?? "")
    if (!value) return null

    // { id: "today" }, <Tab name="today" />
    const holder = file.parent(node)
    const named = holder?.type === "ObjectProperty" ? keyName(holder) : via?.kind === "prop" ? via.name : null
    if (named && /^(id|key|slug|href|url|uri|type|kind|testID)$|Id$/.test(named)) return `“${value}” is also what code knows this by (\`${named}\`), so it can only be changed in code`

    // The same word as a type, a case, a comparison or a key somewhere it can reach
    const near = new Set([file, ...this.importers(file.file).map(({ source: other }) => other)])
    // type Day = (typeof DAYS)[number]: then every copy of the word counts
    const constant = via?.kind === "constant" && [...near].some((other) => other.text.includes(`typeof ${via.name}`))
    for (const name of this.workspace.scripts()) {
      if (!this.workspace.text(name)?.includes(value)) continue
      const other = this.workspace.source(name)
      if (!other) continue
      const found = relies(other, value, node, near.has(other), constant)
      if (found) return `“${value}” is also used by code in ${name} line ${other.position(startOf(found)).line + 1}, so it can only be changed there too`
    }
    return null
  }

  /** Whether the prop a value comes through takes a new one. True when its type can't be read. */
  allows({ via }: Source, value: string | number): boolean {
    if (via?.kind !== "prop" && via?.kind !== "default") return true
    return !via.element || !via.scope || this.elements.takes(via.scope.file, via.element, via.name, value) !== false
  }
}

// ---------- Helpers ---------- //

/** A computed part inside a template, shown the way JSX writes one. */
export function holeText(file: SourceFile, expression: Node): string {
  return `{${file.raw(expression).replace(/\s+/g, " ")}}`
}

/** `SPOT_NAMES` and `spotNames` as words. */
function words(name: string): string {
  return (/^[A-Z\d_]+$/.test(name) ? name.toLowerCase().replaceAll("_", " ") : name.replace(/([a-z\d])([A-Z])/g, "$1 $2").toLowerCase()).trim()
}

/**
 * Something in a file that only works while a string stays the same. Types count everywhere; the rest only in files
 * near the string, since the same word in unrelated code means nothing. `strict` counts any other copy of the string.
 */
function relies(file: SourceFile, value: string, self: Node, near: boolean, strict: boolean): Node | null {
  let found: Node | null = null
  walk(file.ast.program, (node) => {
    if (found) return false
    if (node.type === "ObjectProperty" && near && node.key.type === "Identifier" && !node.computed && node.key.name === value) found = node
    if (node.type !== "StringLiteral" || node === self || node.value !== value) return true
    const above = file.parent(node)
    if (above?.type === "TSLiteralType") found = node
    if (!near) return true
    const compared = above?.type === "BinaryExpression" || above?.type === "SwitchCase" || (above?.type === "ObjectProperty" && above.key === node) || (above?.type === "MemberExpression" && above.computed)
    const passed = above?.type === "CallExpression" && /^(set[A-Z]\w*|use[A-Z]\w*|includes|indexOf|has|get)$/.test(calleeName(above) ?? "")
    if (compared || passed || (strict && above?.type !== "JSXAttribute")) found = node
    return true
  })
  return found
}

/** The attribute a node is the whole value of. */
export function attributeOf(file: SourceFile, node: Node): t.JSXAttribute | null {
  const above = file.parent(node)
  const attr = above?.type === "JSXExpressionContainer" ? file.parent(above) : above
  return attr?.type === "JSXAttribute" ? attr : null
}

