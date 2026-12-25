import { parse, type ParserPlugin } from "@babel/parser"
import type * as t from "@babel/types"
import { hashSource } from "@splay/protocol"
import { EngineError } from "../errors.ts"
import { eachChild, endOf, isFunction, keyName, startOf, tagName, walk, type Node } from "./ast.ts"

// ---------- Bindings ---------- //

/** What a name refers to at some point in a file. */
export type Binding =
  | { kind: "import"; name: string; source: string; imported: string; typeOnly: boolean; node: t.ImportDeclaration; specifier: Node }
  /** A variable. `path` is how a destructured name is reached from `init`, e.g. `const { colors } = useTheme()`. */
  | { kind: "var"; name: string; init: Node | null; path: string[]; fallback: Node | null; node: t.VariableDeclarator; reassigned: boolean }
  /** A function parameter, reached through `path` when destructured. */
  | { kind: "param"; name: string; fn: Node; index: number; path: string[]; fallback: Node | null; rest: boolean }
  | { kind: "function"; name: string; node: Node }
  | { kind: "other"; name: string; node: Node }

/** An element of a file's pre-order list of JSX elements. */
export interface JsxNode { index: number; node: t.JSXElement; tag: string }

/** How a file is written. */
export interface FileStyle {
  quote: "'" | '"'
  /** Quote used for JSX attributes, which is often double even when strings are single. */
  jsxQuote: "'" | '"'
  eol: "\n" | "\r\n"
  indent: string
  semicolons: boolean
}

/** Where an exported name comes from. */
export type ExportEntry =
  | { kind: "local"; name: string }
  | { kind: "node"; node: Node }
  | { kind: "from"; source: string; name: string }

// ---------- Source file ---------- //

/**
 * One parsed JavaScript or TypeScript file: its text, tree, scopes and JSX elements.
 * Immutable. An edited file is a new SourceFile.
 */
export class SourceFile {
  /** Path relative to the app root, with forward slashes. */
  readonly file: string
  readonly text: string
  readonly hash: string
  readonly ast: t.File
  /** Every JSX element, in the order `ElementRef.index` counts them. */
  readonly elements: JsxNode[] = []
  private readonly parents = new Map<Node, Node>()
  private readonly scopes = new Map<Node, Map<string, Binding>>()
  private readonly indexes = new Map<Node, number>()
  private lines: number[] | null = null
  private exportTable: Map<string, ExportEntry> | null = null
  private style: FileStyle | null = null

  /** Parses `text`. Throws `unparseable` when it isn't valid code. */
  constructor(file: string, text: string) {
    this.file = file
    this.text = text
    this.hash = hashSource(text)
    this.ast = SourceFile.parse(file, text)
    this.index(this.ast.program, this.ast)
    this.elements.sort((a, b) => startOf(a.node) - startOf(b.node))
    this.elements.forEach((element, index) => {
      element.index = index
      this.indexes.set(element.node, index)
    })
  }

  /** Parses with the syntax the file's extension suggests, then with the other dialect for plain JavaScript. */
  static parse(file: string, text: string): t.File {
    const typed = /\.[cm]?tsx?$/.test(file)
    const jsx: ParserPlugin[] = /\.[cm]?ts$/.test(file) ? [] : ["jsx"]
    const attempts: ParserPlugin[][] = typed ? [["typescript", ...jsx]] : [["flow", ...jsx], ["typescript", ...jsx]]
    let failure: unknown
    for (const plugins of attempts) {
      try {
        return parse(text, { sourceType: "unambiguous", plugins: [...plugins, "decorators-legacy"], attachComment: false, allowReturnOutsideFunction: true })
      } catch (error) {
        failure ??= error
      }
    }
    const reason = (failure instanceof Error ? failure.message : String(failure)).replace(/\s*\((\d+):(\d+)\)$/, (_, line: string, column: string) => ` (line ${line}, column ${Number(column) + 1})`)
    throw new EngineError("unparseable", `${file} has a syntax error, so it can't be read: ${reason}`, "Fix the error in your editor, then try again.")
  }

  // ---------- Positions ---------- //

  /** Zero-based line and column of an offset. */
  position(offset: number): { line: number; column: number } {
    if (!this.lines) {
      this.lines = [0]
      for (let i = this.text.indexOf("\n"); i !== -1; i = this.text.indexOf("\n", i + 1)) this.lines.push(i + 1)
    }
    let low = 0
    let high = this.lines.length - 1
    while (low < high) {
      const middle = (low + high + 1) >> 1
      if ((this.lines[middle] as number) <= offset) low = middle
      else high = middle - 1
    }
    return { line: low, column: offset - (this.lines[low] as number) }
  }

  /** Offset of the start of the line holding `offset`. */
  lineStart(offset: number): number {
    return offset === 0 ? 0 : this.text.lastIndexOf("\n", offset - 1) + 1
  }

  /** Offset just past the line holding `offset`, including its line break. */
  lineEnd(offset: number): number {
    const at = this.text.indexOf("\n", offset)
    return at === -1 ? this.text.length : at + 1
  }

  /** The whitespace that starts the line holding `offset`. */
  indentAt(offset: number): string {
    return /^[ \t]*/.exec(this.text.slice(this.lineStart(offset)))![0]
  }

  /** The source of a node, exactly as written. */
  raw(node: Node): string {
    return this.text.slice(startOf(node), endOf(node))
  }

  // ---------- Tree ---------- //

  /** The node directly above. */
  parent(node: Node): Node | undefined {
    return this.parents.get(node)
  }

  /** Every node above, nearest first. */
  *ancestors(node: Node): Generator<Node> {
    for (let at = this.parents.get(node); at; at = this.parents.get(at)) yield at
  }

  /** The position of an element in the pre-order list, or -1. */
  indexOf(node: Node): number {
    return this.indexes.get(node) ?? -1
  }

  /** The nearest JSX element around a node, not counting itself. */
  enclosingElement(node: Node): t.JSXElement | undefined {
    for (const above of this.ancestors(node)) if (above.type === "JSXElement") return above
    return undefined
  }

  /** The sequence of tags, which tells whether an old element index still points at the same thing. */
  tagSequence(): string {
    return this.elements.map((element) => element.tag).join(" ")
  }

  // ---------- Names ---------- //

  /** What `name` means at `at`. */
  lookup(name: string, at: Node): Binding | undefined {
    for (let node: Node | undefined = at; node; node = this.parents.get(node)) {
      const found = this.scopes.get(node)?.get(name)
      if (found) return found
    }
    return undefined
  }

  /** Names declared at the top of the file. */
  topLevel(): Map<string, Binding> {
    return this.scopes.get(this.ast.program) ?? new Map()
  }

  /** True when a binding was declared at the top of the file. */
  isTopLevel(binding: Binding): boolean {
    return this.topLevel().get(binding.name) === binding
  }

  /** Import statements in order. */
  imports(): t.ImportDeclaration[] {
    return this.ast.program.body.filter((node): node is t.ImportDeclaration => node.type === "ImportDeclaration")
  }

  /** Every place a name is read as a value, a type or a tag (not declared by an import, and not a property name). */
  references(name: string): Node[] {
    const found: Node[] = []
    walk(this.ast.program, (node) => {
      if (node.type === "ImportDeclaration") return false
      if ((node.type === "Identifier" || node.type === "JSXIdentifier") && node.name === name && this.isReference(node)) found.push(node)
      return true
    })
    return found
  }

  /** False for identifiers that are only labels: property keys, member names, attribute names. */
  isReference(node: Node): boolean {
    const above = this.parents.get(node)
    if (!above) return true
    if ((above.type === "MemberExpression" || above.type === "OptionalMemberExpression") && above.property === node) return above.computed
    if ((above.type === "ObjectProperty" || above.type === "ObjectMethod" || above.type === "ClassMethod" || above.type === "ClassProperty") && above.key === node && !above.computed) return above.type === "ObjectProperty" && above.shorthand
    if (above.type === "JSXAttribute" && above.name === node) return false
    if (above.type === "JSXMemberExpression" && above.property === node) return false
    if (above.type === "TSPropertySignature" && above.key === node) return false
    // Lower-case tags are host elements, not names in scope
    if (node.type === "JSXIdentifier" && above.type !== "JSXMemberExpression") return /^[^a-z]/.test(node.name)
    return true
  }

  // ---------- Exports ---------- //

  /** What the file exports, by exported name. Keys starting with `*` are `export * from` statements. */
  exports(): Map<string, ExportEntry> {
    if (this.exportTable) return this.exportTable
    const table = new Map<string, ExportEntry>()
    let stars = 0
    const local = (name: string): ExportEntry => ({ kind: "local", name })
    for (const node of this.ast.program.body) {
      if (node.type === "ExportNamedDeclaration") {
        // export const a = 1, export function b() {}
        if (node.declaration) {
          if (node.declaration.type === "VariableDeclaration") {
            for (const declared of node.declaration.declarations) for (const target of patternTargets(declared.id)) table.set(target.name, local(target.name))
          } else if ("id" in node.declaration && node.declaration.id?.type === "Identifier") table.set(node.declaration.id.name, local(node.declaration.id.name))
        }
        // export { a as b }, export { a } from "./x", export * as ns from "./x"
        for (const specifier of node.specifiers) {
          const exported = specifier.exported.type === "Identifier" ? specifier.exported.name : specifier.exported.value
          if (specifier.type === "ExportSpecifier") table.set(exported, node.source ? { kind: "from", source: node.source.value, name: specifier.local.name } : local(specifier.local.name))
          else if (node.source) table.set(exported, { kind: "from", source: node.source.value, name: "*" })
        }
      } else if (node.type === "ExportAllDeclaration") table.set(`*${stars++}`, { kind: "from", source: node.source.value, name: "*" })
      else if (node.type === "ExportDefaultDeclaration") table.set("default", { kind: "node", node: node.declaration })
      else if (node.type === "ExpressionStatement" && node.expression.type === "AssignmentExpression") {
        // module.exports = {...}, exports.a = ...
        const target = this.raw(node.expression.left)
        if (target === "module.exports") {
          table.set("default", { kind: "node", node: node.expression.right })
          if (node.expression.right.type === "ObjectExpression") for (const property of node.expression.right.properties) {
            const name = keyName(property)
            if (name && property.type === "ObjectProperty") table.set(name, { kind: "node", node: property.value })
          }
        } else if (/^(module\.)?exports\.\w+$/.test(target)) table.set(target.slice(target.lastIndexOf(".") + 1), { kind: "node", node: node.expression.right })
      }
    }
    return (this.exportTable = table)
  }

  // ---------- House style ---------- //

  /** How this file is written, so new code matches it. */
  conventions(): FileStyle {
    if (this.style) return this.style
    const quotes = { js: { '"': 0, "'": 0 }, jsx: { '"': 0, "'": 0 } }
    walk(this.ast.program, (node) => {
      if (node.type !== "StringLiteral") return
      const quote = this.text[startOf(node)]
      if (quote === '"' || quote === "'") quotes[this.parents.get(node)?.type === "JSXAttribute" ? "jsx" : "js"][quote]++
    })

    // The step between an indented line and the less indented line before it
    const steps = new Map<string, number>()
    let previous = ""
    for (const match of this.text.matchAll(/^([ \t]*)[^\s*]/gm)) {
      const indent = match[1] as string
      if (indent.length > previous.length && indent.startsWith(previous)) steps.set(indent.slice(previous.length), (steps.get(indent.slice(previous.length)) ?? 0) + 1)
      previous = indent
    }
    const [unit] = [...steps].sort((a, b) => b[1] - a[1])[0] ?? ["  "]

    const statements = this.ast.program.body.filter((node) => node.type === "ImportDeclaration" || node.type === "VariableDeclaration" || node.type === "ExpressionStatement")
    const semis = statements.filter((node) => this.text[endOf(node) - 1] === ";").length
    return (this.style = {
      quote: quotes.js["'"] > quotes.js['"'] ? "'" : '"',
      jsxQuote: quotes.jsx["'"] > quotes.jsx['"'] ? "'" : '"',
      eol: /\r\n/.test(this.text) ? "\r\n" : "\n",
      indent: unit,
      semicolons: statements.length === 0 || semis * 2 >= statements.length,
    })
  }

  // ---------- Indexing ---------- //

  /** Records parents, scopes and elements in one pass. */
  private index(node: Node, parent: Node): void {
    this.parents.set(node, parent)
    if (node.type === "JSXElement") this.elements.push({ index: 0, node, tag: tagName(node) })
    else this.recordNames(node)
    eachChild(node, (child) => this.index(child, node))
  }

  /** Adds whatever names `node` declares to the scope they belong to. */
  private recordNames(node: Node): void {
    if (node.type === "ImportDeclaration") {
      for (const specifier of node.specifiers) {
        const imported = specifier.type === "ImportDefaultSpecifier" ? "default" : specifier.type === "ImportNamespaceSpecifier" ? "*" : specifier.imported.type === "Identifier" ? specifier.imported.name : specifier.imported.value
        const typeOnly = node.importKind === "type" || (specifier.type === "ImportSpecifier" && specifier.importKind === "type")
        this.bind(this.ast.program, { kind: "import", name: specifier.local.name, source: node.source.value, imported, typeOnly, node, specifier })
      }
    } else if (node.type === "VariableDeclarator") {
      const scope = this.blockOf(node)
      for (const target of patternTargets(node.id)) this.bind(scope, { kind: "var", name: target.name, init: node.init ?? null, path: target.path, fallback: target.fallback, node, reassigned: false })
    } else if (node.type === "FunctionDeclaration" || node.type === "ClassDeclaration") {
      if (node.id) this.bind(this.blockOf(node), node.type === "FunctionDeclaration" ? { kind: "function", name: node.id.name, node } : { kind: "other", name: node.id.name, node })
    } else if (node.type === "TSInterfaceDeclaration" || node.type === "TSTypeAliasDeclaration" || node.type === "TSEnumDeclaration") {
      // A type may share its name with a value; the value wins
      const scope = this.blockOf(node)
      if (node.id.type === "Identifier" && !this.scopes.get(scope)?.has(node.id.name)) this.bind(scope, { kind: "other", name: node.id.name, node })
    } else if (node.type === "AssignmentExpression" && node.left.type === "Identifier") {
      const bound = this.lookup(node.left.name, node)
      if (bound?.kind === "var") bound.reassigned = true
    }
    if (isFunction(node)) node.params.forEach((param, index) => {
      if (param.type === "TSParameterProperty") return
      for (const target of patternTargets(param)) this.bind(node, { kind: "param", name: target.name, fn: node, index, path: target.path, fallback: target.fallback, rest: target.rest })
    })
  }

  /** Puts a binding in a scope. */
  private bind(scope: Node, binding: Binding): void {
    let names = this.scopes.get(scope)
    if (!names) this.scopes.set(scope, (names = new Map()))
    names.set(binding.name, binding)
  }

  /** The nearest block a declaration belongs to. */
  private blockOf(node: Node): Node {
    for (const above of this.ancestors(node)) if (above.type === "BlockStatement" || above.type === "Program" || above.type === "ForStatement" || above.type === "ForOfStatement" || above.type === "ForInStatement" || above.type === "SwitchStatement") return above
    return this.ast.program
  }
}

// ---------- Patterns ---------- //

/** A name a pattern introduces, and how it is reached from the value being destructured. */
interface PatternTarget { name: string; path: string[]; fallback: Node | null; rest: boolean }

/** Every name a binding pattern introduces. */
function patternTargets(pattern: Node, path: string[] = [], fallback: Node | null = null): PatternTarget[] {
  switch (pattern.type) {
    case "Identifier":
      return [{ name: pattern.name, path, fallback, rest: false }]
    case "AssignmentPattern":
      return patternTargets(pattern.left, path, pattern.right)
    case "RestElement":
      // The leftovers can't be reached by a path, so they stay unknown
      return patternTargets(pattern.argument, [...path, "..."], null).map((target) => ({ ...target, rest: true }))
    case "ObjectPattern":
      return pattern.properties.flatMap((property) => (property.type === "RestElement" ? patternTargets(property, path) : patternTargets(property.value, [...path, keyName(property) ?? "?"], null)))
    case "ArrayPattern":
      return pattern.elements.flatMap((element, index) => (element ? patternTargets(element, [...path, String(index)], null) : []))
    default:
      return []
  }
}
