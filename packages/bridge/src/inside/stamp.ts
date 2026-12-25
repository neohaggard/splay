import { parse, type ParserPlugin } from "@babel/parser"
import { formatId, hashSource } from "@splay/protocol"

/** The little of a Babel node this file reads. */
interface Node { type: string; start: number; end: number; [key: string]: unknown }

/** React's own wrappers, which warn about props they don't know. They keep their place in the count. */
const UNSTAMPABLE = new Set(["Fragment", "Suspense", "StrictMode", "Profiler", "Activity", "ViewTransition"])

/** Lowercase tags are stamped only when they are web elements: other renderers (react-three-fiber) read `a-b` as a path. */
const WEB_TAGS = new Set(
  ("a abbr article aside audio b blockquote br button canvas caption circle code col colgroup dd defs details dialog div dl dt ellipse em " +
    "fieldset figcaption figure footer form g h1 h2 h3 h4 h5 h6 header hr i iframe img input label legend li line linearGradient main mark " +
    "nav ol optgroup option p path pattern picture polygon polyline pre progress rect section select small source span stop strong sub " +
    "summary sup svg table tbody td text textarea tfoot th thead time tr tspan u ul use video").split(" "),
)

/**
 * Adds `data-splay="file#index@hash"` as the last prop of every JSX element in a source file, and a list of tag names after it.
 *
 * It inserts text rather than changing a syntax tree, so whatever compiler the app uses sees ordinary source on the same
 * lines. The index is the element's rank by where it starts, which is the same as a pre-order walk.
 */
export class Stamper {
  /** Returns the stamped source, or the same string when there is nothing to stamp or it doesn't parse. */
  stamp(source: string, file: string): string {
    if (!source.includes("<")) return source
    const elements = this.#elements(source, file)
    if (!elements.length) return source

    // Work out each insertion on the original text
    const hash = hashSource(source)
    const inserts: { at: number; text: string }[] = []
    elements.forEach((element, index) => {
      const opening = element.openingElement as Node
      if (!this.#stampable(opening.name as Node)) return
      const id = formatId({ file, index, hash }).replaceAll("&", "&amp;").replaceAll('"', "&quot;")
      inserts.push({ at: this.#endOfProps(source, opening), text: ` data-splay="${id}"` })
    })

    // The tags' names as written, since a component's own name is often missing or wrapped
    const names = elements.map((element) => this.#tagName((element.openingElement as Node).name as Node))
    const words = Object.fromEntries(elements.flatMap((element, index) => { const parts = this.#words(source, element); return parts ? [[index, parts]] : [] }))
    const save = (name: string, value: unknown) => `(globalThis.${name} ??= {})[${JSON.stringify(file)}] = ${JSON.stringify(value)};`
    const footer = `\n;${save("__SPLAY_TAGS__", names)}${Object.keys(words).length ? save("__SPLAY_WORDS__", words) : ""}`

    // Rebuild in one pass
    inserts.sort((a, b) => a.at - b.at)
    let out = ""
    let from = 0
    for (const { at, text } of inserts) {
      out += source.slice(from, at) + text
      from = at
    }
    return out + source.slice(from) + footer
  }

  /** Every JSXElement in the file, in the order they start. Unparseable source gives none: the app's compiler explains it. */
  #elements(source: string, file: string): Node[] {
    const typescript = /\.[cm]?tsx?$/.test(file)
    const plugins: ParserPlugin[] = ["jsx", "decorators", "explicitResourceManagement", typescript ? "typescript" : "flow"]
    let program: unknown
    try {
      program = parse(source, { sourceType: "unambiguous", errorRecovery: true, allowReturnOutsideFunction: true, plugins }).program
    } catch {
      return []
    }

    // Walk every node without a visitor library
    const found: Node[] = []
    const pending: unknown[] = [program]
    while (pending.length) {
      const value = pending.pop()
      if (!value || typeof value !== "object") continue
      if (Array.isArray(value)) {
        for (const item of value) pending.push(item)
        continue
      }
      const node = value as Node
      if (node.type === "JSXElement") found.push(node)
      for (const key in node) {
        if (key === "loc" || key === "leadingComments" || key === "trailingComments" || key === "innerComments") continue
        if (typeof node[key] === "object") pending.push(node[key])
      }
    }
    return found.sort((a, b) => a.start - b.start)
  }

  /** Whether the tag can carry an unknown prop without a warning or a crash. */
  #stampable(name: Node): boolean {
    if (name.type === "JSXNamespacedName") return false
    if (name.type === "JSXMemberExpression") {
      const last = (name.property as Node).name as string
      const first = (name.object as Node).name
      return !((first === "React" || first === undefined) && UNSTAMPABLE.has(last))
    }
    const tag = name.name as string
    return /^[a-z]/.test(tag) ? WEB_TAGS.has(tag) : !UNSTAMPABLE.has(tag)
  }

  /**
   * The children of an element that mixes words with computed parts, in the order React gets them: 0 for words, or the
   * source of a computed part exactly as the engine shows it. Null when there is nothing to mix.
   */
  #words(source: string, element: Node): (string | 0)[] | null {
    const parts: (string | 0)[] = []
    for (const child of element.children as Node[]) {
      if (child.type === "JSXText") {
        // Indentation and line breaks around elements are not words
        const lines = (child.value as string).split(/\r\n|\n|\r/)
        if (lines.length === 1 ? lines[0] : lines.some((line) => /[^ \t]/.test(line))) parts.push(0)
        continue
      }
      const expression = child.expression as Node | undefined
      if (expression?.type === "JSXEmptyExpression") continue
      const isPlain = expression?.type === "StringLiteral" || (expression?.type === "TemplateLiteral" && (expression.expressions as Node[]).length === 0)
      parts.push(isPlain ? 0 : source.slice(child.start, child.end).replace(/\s+/g, " "))
    }
    return parts.some((part) => part !== 0) && parts.some((part) => part === 0 || part.startsWith("{")) ? parts : null
  }

  /** A tag as it is written: `View`, `Animated.View`, `svg:rect`. */
  #tagName(name: Node): string {
    if (name.type === "JSXMemberExpression") return `${this.#tagName(name.object as Node)}.${this.#tagName(name.property as Node)}`
    if (name.type === "JSXNamespacedName") return `${this.#tagName(name.namespace as Node)}:${this.#tagName(name.name as Node)}`
    return name.type === "JSXIdentifier" ? String(name.name) : "Component"
  }

  /** The offset just before the `>` or `/>` that closes an opening tag. */
  #endOfProps(source: string, opening: Node): number {
    let at = opening.end - 1
    if (opening.selfClosing) while (source[at] !== "/") at--
    return at
  }
}
