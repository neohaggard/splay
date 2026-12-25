import type * as t from "@babel/types"
import { endOf, keyName, startOf, type Node } from "../source/ast.ts"
import type { TextPatch } from "../source/patch.ts"
import type { SourceFile } from "../source/source-file.ts"

/**
 * Small text edits to literals, objects, arrays and attributes, each matching the code around it:
 * same quotes, same commas, same indentation, same line endings.
 */
export class SyntaxWriter {
  private readonly file: SourceFile
  private readonly patch: TextPatch

  /** Adds its edits to `patch`, which must be over `file`'s text. */
  constructor(file: SourceFile, patch: TextPatch) {
    this.file = file
    this.patch = patch
  }

  // ---------- Literals ---------- //

  /** A value as this file would write it. */
  static literal(file: SourceFile, value: string | number | boolean, quote = file.conventions().quote): string {
    if (typeof value !== "string") return String(value)
    // Use the other quote when it avoids escapes, as formatters do
    const other = quote === '"' ? "'" : '"'
    const mark = value.includes(quote) && !value.includes(other) ? other : quote
    return mark + value.replaceAll("\\", "\\\\").replaceAll(mark, `\\${mark}`).replaceAll("\n", "\\n").replaceAll("\r", "\\r") + mark
  }

  /** A property name, quoted only when it has to be. */
  static key(file: SourceFile, name: string): string {
    return /^[A-Za-z_$][\w$]*$/.test(name) ? name : SyntaxWriter.literal(file, name)
  }

  /** `colors.ink`, `spacing["2xs"]`. */
  static path(file: SourceFile, parts: string[]): string {
    return parts.map((part, index) => (index === 0 ? part : /^[A-Za-z_$][\w$]*$/.test(part) ? `.${part}` : /^\d+$/.test(part) ? `[${part}]` : `[${SyntaxWriter.literal(file, part)}]`)).join("")
  }

  // ---------- Objects ---------- //

  /** Adds properties at the end of an object literal. */
  addProperties(object: t.ObjectExpression, entries: [string, string][]): void {
    this.addItems(object, object.properties, entries.map(([name, value]) => `${SyntaxWriter.key(this.file, name)}: ${value}`))
  }

  /** Adds items at the end of an object or array literal. */
  addItems(holder: Node, items: Node[], added: string[]): void {
    const { text } = this.file
    const close = endOf(holder) - 1
    const last = items.at(-1)
    if (!last) {
      // {} → { a: 1 }; brackets stay tight
      const pad = holder.type === "ObjectExpression" ? " " : ""
      this.patch.replace(startOf(holder) + 1, close, `${pad}${added.join(", ")}${pad}`)
      return
    }
    const lastEnd = wrappedEnd(this.file, last)
    const comma = commaAfter(this.file, lastEnd, close)
    const multiline = text.slice(lastEnd, close).includes("\n")
    if (!multiline) {
      this.patch.insert(comma ?? lastEnd, `${comma === null ? ", " : " "}${added.join(", ")}${comma === null ? "" : ","}`)
      return
    }

    // One item per line: keep the last item's indentation and whether lists end with a comma
    const indent = this.file.indentAt(startOf(last))
    const { eol } = this.file.conventions()
    if (comma === null) this.patch.insert(lastEnd, ",")
    // A note on the last line stays with that line
    const lineBreak = lineBreakAfter(text, comma ?? lastEnd)
    this.patch.insert(lineBreak, added.map((item, index) => `${eol}${indent}${item}${index < added.length - 1 || comma !== null ? "," : ""}`).join(""))
  }

  /** Takes an item out of an object, array or argument list, with its comma and its line when it had one to itself. */
  removeItem(holder: Node, items: Node[], item: Node): void {
    const { text } = this.file
    const index = items.indexOf(item)
    const close = endOf(holder) - 1
    const start = wrappedStart(item)
    const end = commaAfter(this.file, wrappedEnd(this.file, item), close) ?? wrappedEnd(this.file, item)
    const lineStart = this.file.lineStart(start)
    const alone = lineStart > startOf(holder) && !text.slice(lineStart, start).trim() && /^[ \t]*(\/\/[^\n]*)?\r?(\n|$)/.test(text.slice(end))
    if (alone) {
      this.patch.remove(lineStart, this.file.lineEnd(end))
      // Without a trailing comma before, there is none after
      const previous = items[index - 1]
      if (index === items.length - 1 && previous && end === wrappedEnd(this.file, item)) {
        const comma = commaAfter(this.file, wrappedEnd(this.file, previous), close)
        if (comma !== null && comma <= lineStart) this.patch.remove(comma - 1, comma)
      }
      return
    }
    if (items.length === 1) {
      this.patch.remove(startOf(holder) + 1, close)
      return
    }
    const next = items[index + 1]
    if (next) this.patch.remove(start, wrappedStart(next))
    else {
      // The last one takes the comma before it, unless the list keeps a trailing one
      const before = wrappedEnd(this.file, items[index - 1] as Node)
      const trailing = commaAfter(this.file, wrappedEnd(this.file, item), close) !== null
      this.patch.remove(before, trailing ? endOf(item) : wrappedEnd(this.file, item))
    }
  }

  /** The property called `name` in an object literal. */
  static property(object: t.ObjectExpression, name: string): t.ObjectProperty | undefined {
    return object.properties.findLast((property): property is t.ObjectProperty => property.type === "ObjectProperty" && keyName(property) === name)
  }

  // ---------- Attributes ---------- //

  /** Adds an attribute after the ones an element has, on its own line when the others are. */
  addAttribute(element: t.JSXElement, source: string): void {
    const { openingElement: opening } = element
    const last = opening.attributes.at(-1)
    const at = last ? endOf(last) : endOf(opening.typeArguments ?? opening.typeParameters ?? opening.name)
    const ownLine = last && opening.attributes.every((attr) => !this.file.text.slice(this.file.lineStart(startOf(attr)), startOf(attr)).trim())
    this.patch.insert(at, ownLine ? `${this.file.conventions().eol}${this.file.indentAt(startOf(last))}${source}` : ` ${source}`)
  }

  /** Takes an attribute out, with its line when it had one to itself. */
  removeAttribute(attr: t.JSXAttribute | t.JSXSpreadAttribute): void {
    const { text } = this.file
    const lineStart = this.file.lineStart(startOf(attr))
    const alone = !text.slice(lineStart, startOf(attr)).trim() && /^[ \t]*\r?\n/.test(text.slice(endOf(attr)))
    if (alone) this.patch.remove(lineStart, this.file.lineEnd(endOf(attr)))
    else {
      // The space before goes too
      let from = startOf(attr)
      while (/\s/.test(text[from - 1] ?? "")) from--
      this.patch.remove(from, endOf(attr))
    }
  }

  /** Writes an attribute's value: strings bare, everything else in braces. */
  static attribute(file: SourceFile, name: string, value: string | number | boolean): string {
    if (value === true) return name
    if (typeof value !== "string") return `${name}={${value}}`
    return `${name}=${SyntaxWriter.attributeString(file, value)}`
  }

  /** A string as an attribute value. JSX has no escapes, so awkward strings go in braces. */
  static attributeString(file: SourceFile, value: string): string {
    const { jsxQuote } = file.conventions()
    const other = jsxQuote === '"' ? "'" : '"'
    if (/[\n\r]/.test(value) || /&\w+;|&#/.test(value) || (value.includes('"') && value.includes("'"))) return `{${SyntaxWriter.literal(file, value)}}`
    return value.includes(jsxQuote) ? other + value + other : jsxQuote + value + jsxQuote
  }
}

// ---------- Helpers ---------- //

/** Where a node starts, counting parentheses around it. */
export function wrappedStart(node: Node): number {
  const extra = (node as { extra?: { parenthesized?: boolean; parenStart?: number } }).extra
  return extra?.parenthesized && extra.parenStart !== undefined ? extra.parenStart : startOf(node)
}

/** Where a node ends, counting parentheses around it. */
export function wrappedEnd(file: SourceFile, node: Node): number {
  let open = file.text.slice(wrappedStart(node), startOf(node)).replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "").split("(").length - 1
  let at = endOf(node)
  for (; open > 0; open--) at = file.text.indexOf(")", at) + 1
  return at
}

/** Offset just past the comma that follows a position, looking past comments. Null when there is none before `limit`. */
function commaAfter(file: SourceFile, from: number, limit: number): number | null {
  const { text } = file
  for (let i = from; i < limit; ) {
    if (text.startsWith("//", i)) i = file.lineEnd(i)
    else if (text.startsWith("/*", i)) i = text.indexOf("*/", i) + 2
    else if (text[i] === ",") return i + 1
    else if (/[\s)]/.test(text[i] as string)) i++
    else return null
  }
  return null
}

/** The end of the line `from` is on, before its line break. */
function lineBreakAfter(text: string, from: number): number {
  const at = text.indexOf("\n", from)
  if (at === -1) return text.length
  return text[at - 1] === "\r" ? at - 1 : at
}
