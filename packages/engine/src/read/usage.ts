import type { ElementRef } from "@splay/protocol"
import { attributeValue, unwrap, type Node } from "../source/ast.ts"
import type { SourceFile } from "../source/source-file.ts"
import type { Model } from "./model.ts"

/** One element using a declaration or a token through one property. */
export interface Use { ref: ElementRef; prop: string }

/** What the elements of one file use. Valid while every file it was read from is unchanged. */
interface Facts {
  dependencies: Map<string, string | null>
  /** Declaration key → elements and properties using it. */
  declarations: Map<string, Use[]>
  /** Token name → elements and properties using it. */
  tokens: Map<string, Use[]>
  /** Component key → the elements that use it. */
  components: Map<string, ElementRef[]>
}

/**
 * Who uses what, across the project. `sharedBy`, `Token.uses` and the highlighted places all come from
 * here, so they can't disagree. Each file is read once and again only when something it depends on changes.
 */
export class UsageIndex {
  private readonly model: Model
  private readonly facts = new Map<string, Facts>()
  private readonly declarations = new Map<string, Use[]>()
  private readonly tokens = new Map<string, Use[]>()
  private readonly components = new Map<string, ElementRef[]>()
  private stale = true

  /** Starts empty; fills on first use. */
  constructor(model: Model) {
    this.model = model
  }

  /** Forgets everything, after the theme's names or the file list changed. */
  reset(): void {
    this.facts.clear()
    this.stale = true
  }

  /** Everywhere a declaration is used. */
  ofDeclaration(key: string): Use[] {
    this.refresh()
    return this.declarations.get(key) ?? []
  }

  /** Everywhere a token is used by an element. */
  ofToken(name: string): Use[] {
    this.refresh()
    return this.tokens.get(name) ?? []
  }

  /** Every element that uses a component. */
  ofComponent(key: string): ElementRef[] {
    this.refresh()
    return this.components.get(key) ?? []
  }

  /** Brings every file up to date, then merges if anything moved. */
  refresh(): void {
    const { workspace } = this.model
    const files = workspace.scripts()
    for (const file of files) {
      const known = this.facts.get(file)
      if (known && [...known.dependencies].every(([name, hash]) => workspace.hash(name) === hash)) continue
      const source = workspace.source(file)
      this.facts.set(file, source ? this.read(source) : { dependencies: new Map([[file, workspace.hash(file)]]), declarations: new Map(), tokens: new Map(), components: new Map() })
      this.stale = true
    }
    if (this.facts.size > files.length) {
      const present = new Set(files)
      for (const file of this.facts.keys()) if (!present.has(file)) {
        this.facts.delete(file)
        this.stale = true
      }
    }
    if (this.stale) this.merge()
  }

  /** Reads one file's elements. */
  private read(file: SourceFile): Facts {
    const { evaluator, workspace } = this.model
    const facts: Facts = { dependencies: new Map(), declarations: new Map(), tokens: new Map(), components: new Map() }
    const { files } = evaluator.tracking(() => {
      for (const { node, index, tag } of file.elements) {
        const ref: ElementRef = { file: file.file, index, hash: file.hash }
        // Styles
        const tokens = new Set<string>()
        for (const decl of this.model.styles.read(file, node).decls) {
          add(facts.declarations, decl.key, { ref, prop: decl.prop })
          if (decl.token) tokens.add(`${decl.token.name}\0${decl.prop}`)
        }
        // Tokens in other settings: <Icon color={colors.ink} />
        for (const attr of node.openingElement.attributes) {
          if (attr.type !== "JSXAttribute" || attr.name.type !== "JSXIdentifier" || attr.name.name === "style" || attr.name.name === "className") continue
          const value = attributeValue(attr)
          if (value) for (const token of this.tokensIn(value, file)) tokens.add(`${token}\0${attr.name.name}`)
        }
        for (const key of tokens) {
          const [name, prop] = key.split("\0") as [string, string]
          add(facts.tokens, name, { ref, prop })
        }
        const component = this.model.elements.component(file, node, tag)
        if (component) add(facts.components, component.key, ref)
      }
    })
    files.add(file.file)
    for (const name of files) facts.dependencies.set(name, workspace.hash(name))
    return facts
  }

  /** Tokens an attribute reads directly, or in either branch of a condition. */
  private tokensIn(node: Node, file: SourceFile): string[] {
    const at = unwrap(node)
    if (at.type === "ConditionalExpression") return [...this.tokensIn(at.consequent, file), ...this.tokensIn(at.alternate, file)]
    if (at.type === "LogicalExpression") return [...this.tokensIn(at.left, file), ...this.tokensIn(at.right, file)]
    if (at.type !== "MemberExpression" && at.type !== "Identifier") return []
    const token = this.model.styles.tokenAt(at, file)
    return token ? [token.name] : []
  }

  /** Rebuilds the project-wide tables. */
  private merge(): void {
    this.declarations.clear()
    this.tokens.clear()
    this.components.clear()
    for (const facts of this.facts.values()) {
      for (const [table, part] of [[this.declarations, facts.declarations], [this.tokens, facts.tokens]] as const) for (const [key, uses] of part) for (const use of uses) add(table, key, use)
      for (const [key, uses] of facts.components) for (const use of uses) add(this.components, key, use)
    }
    this.stale = false
  }
}

/** Appends to a list inside a map. */
function add<T>(table: Map<string, T[]>, key: string, use: T): void {
  const list = table.get(key)
  if (list) list.push(use)
  else table.set(key, [use])
}
