import type * as t from "@babel/types"
import { endOf, startOf, unwrap, type Node } from "../source/ast.ts"
import type { SourceFile } from "../source/source-file.ts"

/** One character of shown text and the source range it comes from. */
interface Mark { char: string; start: number; end: number }

/** A stretch of an element's text: words that can be edited, or a computed part that can't. */
export interface TextPiece {
  kind: "words" | "string" | "hole"
  /** What it shows. For a hole, its source. */
  value: string
  start: number
  end: number
  /** For words and strings: where each character is written. */
  marks: Mark[]
}

/** The few entities people write in JSX by hand. */
const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0", copy: "©", hellip: "…", mdash: "—", ndash: "–", middot: "·", bull: "•", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", times: "×", rarr: "→", larr: "←" }

/** Splits an element's children into pieces of text. Null when it shows no text of its own. */
export function textPieces(file: SourceFile, element: t.JSXElement): TextPiece[] | null {
  const pieces: TextPiece[] = []
  let own = false
  let drawn = false
  for (const child of element.children) {
    if (child.type === "JSXText") {
      const marks = shownText(file.text, startOf(child), endOf(child))
      if (!marks.length) continue
      if (marks.some((mark) => mark.char.trim())) own = true
      pieces.push({ kind: "words", value: marks.map((mark) => mark.char).join(""), start: startOf(child), end: endOf(child), marks })
      continue
    }
    if (child.type === "JSXExpressionContainer") {
      const { expression } = child
      if (expression.type === "JSXEmptyExpression") continue
      const literal = expression.type === "StringLiteral" || (expression.type === "TemplateLiteral" && !expression.expressions.length) ? expression : null
      if (literal) {
        const value = literal.type === "StringLiteral" ? literal.value : (literal.quasis[0]?.value.cooked ?? "")
        const from = startOf(literal) + 1
        const raw = file.text.slice(from, endOf(literal) - 1)
        // With escapes inside, characters don't line up, so the string is replaced whole
        const marks = raw === value ? [...raw].map((char, index) => ({ char, start: from + index, end: from + index + 1 })) : []
        pieces.push({ kind: "string", value, start: startOf(child), end: endOf(child), marks })
        own = true
        continue
      }
      // `Weight {note ? <Text>…</Text> : null}`: a part that may be there, not words
      if (holdsElements(expression) || drawsElements(file, expression)) drawn = true
      pieces.push({ kind: "hole", value: file.raw(child).replace(/\s+/g, " "), start: startOf(child), end: endOf(child), marks: [] })
      own = true
      continue
    }
    // Text with styled parts inside: they keep their place, shown as written
    pieces.push({ kind: "hole", value: file.raw(child).replace(/\s+/g, " "), start: startOf(child), end: endOf(child), marks: [] })
  }
  // A container whose only text is around elements isn't a text element
  if (drawn && !pieces.some((piece) => piece.kind !== "hole" && piece.value.trim())) return null
  return own && (pieces.some((piece) => piece.kind !== "hole") || pieces.every((piece) => piece.value.startsWith("{"))) ? pieces : null
}

/** Whether a name stands for something drawn, as in `const body = <View>…</View>` and `{body}`. */
function drawsElements(file: SourceFile, node: Node): boolean {
  const bound = node.type === "Identifier" ? file.lookup(node.name, node) : null
  return bound?.kind === "var" && Boolean(bound.init) && !bound.path.length && holdsElements(unwrap(bound.init as Node))
}

/** The characters JSX shows for a stretch of text: entities decoded, line breaks and indentation collapsed. */
function shownText(text: string, from: number, to: number): Mark[] {
  const lines: Mark[][] = [[]]
  for (let i = from; i < to; ) {
    const char = text[i] as string
    if (char === "\n") {
      lines.push([])
      i++
      continue
    }
    const entity = char === "&" ? /^&(#x[\da-f]+|#\d+|\w+);/i.exec(text.slice(i, Math.min(to, i + 12))) : null
    const decoded = entity ? decode(entity[1] as string) : null
    const width = decoded !== null && entity ? entity[0].length : 1
    if (char !== "\r") (lines.at(-1) as Mark[]).push({ char: decoded ?? char, start: i, end: i + width })
    i += width
  }

  // Each line loses its indentation, except where the text touches another child
  const kept = lines.map((line, index) => {
    let first = 0
    let last = line.length
    const blank = (mark: Mark | undefined): boolean => mark !== undefined && (mark.char === " " || mark.char === "\t") && mark.end - mark.start === 1
    if (index > 0) while (first < last && blank(line[first])) first++
    if (index < lines.length - 1) while (last > first && blank(line[last - 1])) last--
    return line.slice(first, last)
  }).filter((line) => line.length)
  const out: Mark[] = []
  for (const line of kept) {
    const before = out.at(-1)
    if (before) out.push({ char: " ", start: before.end, end: (line[0] as Mark).start })
    out.push(...line)
  }
  return out
}

/** The character an entity stands for, or null when it isn't one. */
function decode(name: string): string | null {
  if (name.startsWith("#")) {
    const code = name[1]?.toLowerCase() === "x" ? parseInt(name.slice(2), 16) : Number(name.slice(1))
    return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : null
  }
  return ENTITIES[name] ?? null
}

/** True when an expression can show elements, not just text. */
export function holdsElements(node: Node): boolean {
  if (node.type === "JSXElement" || node.type === "JSXFragment") return true
  if (node.type === "ConditionalExpression") return holdsElements(node.consequent) || holdsElements(node.alternate)
  if (node.type === "LogicalExpression") return holdsElements(node.right) || holdsElements(node.left)
  if (node.type === "CallExpression") return node.arguments.some((argument) => (argument.type === "ArrowFunctionExpression" || argument.type === "FunctionExpression") && (argument.body.type === "BlockStatement" || holdsElements(argument.body)))
  return node.type === "Identifier" && /^children$/.test(node.name)
}
