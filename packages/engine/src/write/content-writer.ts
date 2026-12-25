import type * as t from "@babel/types"
import type { ElementRef, Through } from "@splay/protocol"
import { refuse } from "../errors.ts"
import { short } from "../read/evaluator.ts"
import { plainValue } from "../read/elements.ts"
import { attributeOf, holeText } from "../read/origins.ts"
import { textPieces, type TextPiece } from "../read/text.ts"
import type { Source } from "../read/tracer.ts"
import { attribute, attributeValue, endOf, startOf } from "../source/ast.ts"
import type { TextPatch } from "../source/patch.ts"
import type { SourceFile } from "../source/source-file.ts"
import type { Scribe } from "./scribe.ts"
import { SyntaxWriter } from "./syntax.ts"

/** Settings that have their own kind of edit, or that React keeps for itself. */
const RESERVED: Record<string, string> = { style: "Styles are changed with a style edit.", className: "Styles are changed with a style edit.", key: "`key` tells React which item is which; change it in code.", ref: "`ref` connects to code; change it there.", children: "Edit the text or the elements inside instead." }

/** Changes what an element says and how it is set up: its text and its props. */
export class ContentWriter {
  private readonly scribe: Scribe

  /** Makes its edits through `scribe`. */
  constructor(scribe: Scribe) {
    this.scribe = scribe
  }

  // ---------- Text ---------- //

  /**
   * Replaces an element's words, touching only the characters that differ. Words that come from somewhere else are
   * changed there, when `through` or the source leaves one place. Returns what it said before.
   */
  setText(ref: ElementRef, value: string, through?: Through): string {
    const { source, node, tag } = this.scribe.element(ref.file, ref.index)
    const text = this.scribe.model.origins.text(source, node, through)
    if (!text) return refuse(`\`${tag}\` has no text of its own.`, "Select the text inside it.")
    const { info } = text
    if (!info.editable) return refuse(`This text can't be typed over. ${info.reason ?? ""}`.trim(), "Change it where it comes from.")
    if (info.value === value) return info.value
    if (text.source) {
      this.setSource(text.source, value)
      return info.value
    }
    const pieces = textPieces(source, node) ?? []

    // Words between computed parts are edited separately; the computed parts must still be there
    const wanted = between(value, pieces.filter((piece) => piece.kind === "hole").map((piece) => piece.value))

    // Try the smallest edit; if JSX's whitespace rules would swallow something, write the words as strings
    for (const careful of [false, true]) {
      const before = source.text
      this.scribe.edit(ref.file, (_, patch) => this.writeRuns(source, pieces, wanted, patch, careful))
      const now = this.scribe.element(ref.file, ref.index)
      const shown = this.scribe.model.elements.text(now.source, now.node)
      if ((shown?.value ?? "") === value) return info.value
      this.scribe.replace(ref.file, before)
    }
    return refuse("Splay couldn't write that text here without changing how it reads.", "Change it in code.")
  }

  /** Changes words where they are written: on another element, in a constant, or in this element's own expression. */
  private setSource(from: Source, value: string): void {
    const { node, via } = from
    const { file } = from.scope
    if (from.kind === "children") return void this.setText({ file: file.file, index: file.indexOf(node) }, value)
    if (!this.scribe.model.origins.allows(from, value)) refuse(`That can only be one of a few words, and “${short(value, 24)}” isn't among them.`, "Add it to the prop's type first, in code.")

    // A default belongs to everyone; this element gets the prop it left out
    if (via?.kind === "default" && via.element && via.scope) {
      const { element, scope } = via
      return this.scribe.edit(scope.file.file, (write) => write.addAttribute(element, SyntaxWriter.attribute(scope.file, via.name, value)))
    }
    this.scribe.edit(file.file, (_, patch) => {
      if (from.kind === "template" && node.type === "TemplateLiteral") return this.writeTemplate(file, node, value, patch)
      const old = plainValue(node)?.value
      if (typeof old === "number") {
        // <Stat value={12} />
        if (!/^-?\d+(\.\d+)?$/.test(value.trim())) return refuse("This is a number in the code, so it can only be another number.")
        return void patch.replace(startOf(node), endOf(node), value.trim())
      }
      const attr = attributeOf(file, node)
      if (attr?.value === node) return void patch.replace(startOf(attr), endOf(attr), SyntaxWriter.attribute(file, String(attr.name.name), value))
      const quote = file.text[startOf(node)] as string
      patch.replace(startOf(node), endOf(node), quote === "`" ? `\`${escapeString(value, quote)}\`` : SyntaxWriter.literal(file, value, quote as '"' | "'"))
    })
  }

  /** Changes the words around the computed parts of a template string. */
  private writeTemplate(file: SourceFile, node: t.TemplateLiteral, value: string, patch: TextPatch): void {
    const wanted = between(value, node.expressions.map((expression) => holeText(file, expression)))
    for (const [index, quasi] of node.quasis.entries()) if ((quasi.value.cooked ?? quasi.value.raw) !== wanted[index]) patch.replace(startOf(quasi), endOf(quasi), escapeString(wanted[index] ?? "", "`"))
  }

  /** Edits each run of words between computed parts. */
  private writeRuns(source: SourceFile, pieces: TextPiece[], wanted: string[], patch: TextPatch, careful: boolean): void {
    let run: TextPiece[] = []
    let index = 0
    const flush = (at: number): void => {
      this.writeRun(source, run, wanted[index++] ?? "", at, patch, careful)
      run = []
    }
    for (const piece of pieces) {
      if (piece.kind === "hole") flush(piece.start)
      else run.push(piece)
    }
    flush(pieces.at(-1)?.end ?? 0)
  }

  /** Changes one run of words. `at` is where new words go when there were none. */
  private writeRun(source: SourceFile, run: TextPiece[], value: string, at: number, patch: TextPatch, careful: boolean): void {
    const old = run.map((piece) => piece.value).join("")
    if (old === value) return
    if (!run.length) {
      patch.insert(at, careful ? `{${SyntaxWriter.literal(source, value)}}` : escapeText(value, ""))
      return
    }
    const marks = run.flatMap((piece) => piece.marks.map((mark) => ({ ...mark, piece })))
    if (!careful && marks.length === [...old].length) {
      // Keep the characters both have at the start and the end
      const [before, after] = [[...old], [...value]]
      let head = 0
      while (head < before.length && head < after.length && before[head] === after[head]) head++
      let tail = 0
      while (tail < before.length - head && tail < after.length - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++
      const cut = marks.slice(head, marks.length - tail)
      const added = after.slice(head, after.length - tail).join("")
      const home = (cut[0] ?? marks[head - 1] ?? marks[head]) as (typeof marks)[number]
      if (cut.every((mark) => mark.piece === home.piece)) {
        const from = cut[0]?.start ?? (marks[head - 1] ? (marks[head - 1] as { end: number }).end : home.start)
        patch.replace(from, cut.at(-1)?.end ?? from, home.piece.kind === "words" ? escapeText(added, source.text.slice(home.piece.start, home.piece.end)) : escapeString(added, source.text[(home.piece.marks[0]?.start ?? 1) - 1] ?? '"'))
        return
      }
    }

    // Replace the whole run, keeping the line breaks around it
    const first = run[0] as TextPiece
    const last = run.at(-1) as TextPiece
    const from = first.kind === "words" ? (first.marks[0]?.start ?? first.start) : first.start
    const to = last.kind === "words" ? (last.marks.at(-1)?.end ?? last.end) : last.end
    patch.replace(from, to, careful || first.kind === "string" ? (value ? `{${SyntaxWriter.literal(source, value)}}` : "") : escapeText(value, source.text.slice(from, to)))
  }

  // ---------- Props ---------- //

  /** Sets, adds or removes a prop. Returns its old value as text, or null when it wasn't set. */
  setProp(ref: ElementRef, name: string, value: string | number | boolean | null): string | null {
    const { source, node, tag } = this.scribe.element(ref.file, ref.index)
    const reserved = RESERVED[name]
    if (reserved) return refuse(`\`${name}\` isn't changed as a prop.`, reserved)
    if (!/^[A-Za-z_][\w-]*$/.test(name)) return refuse(`\`${short(name)}\` isn't a valid prop name.`)
    if (typeof value === "number" && !Number.isFinite(value)) return refuse(`\`${name}\` needs a real number.`)

    if (value !== null && this.scribe.model.elements.takes(source, node, name, value) === false) return refuse(`\`${name}\` on \`${tag}\` doesn't take ${typeof value === "string" ? `“${short(value, 24)}”` : value}.`, "Pick one of the values its type lists, or add this one there first.")

    const attr = attribute(node, name)
    if (!attr) {
      if (value === null) return refuse(`\`${tag}\` has no \`${name}\` to remove.`)
      this.scribe.edit(ref.file, (write) => write.addAttribute(node, SyntaxWriter.attribute(source, name, value)))
      return null
    }
    const written = attributeValue(attr)
    const plain = written ? plainValue(written) : { value: true }
    const old = plain ? String(plain.value) : short(written ? source.raw(written) : "", 24)
    if (value === null) {
      this.scribe.edit(ref.file, (write) => write.removeAttribute(attr))
      return old
    }
    if (!plain) return refuse(`\`${name}\` is worked out by \`${old}\`, so it can't be set here.`, "Change it in code.")
    if (plain.value === value) return old
    this.scribe.edit(ref.file, (_, patch) => {
      // title={"Hi"} keeps its braces; title="Hi" stays bare
      if (typeof value === "string" && attr.value?.type === "JSXExpressionContainer" && written) patch.replace(startOf(written), endOf(written), SyntaxWriter.literal(source, value))
      else if (typeof value !== "string" && value !== true && attr.value?.type === "JSXExpressionContainer" && written) patch.replace(startOf(written), endOf(written), String(value))
      else patch.replace(startOf(attr), endOf(attr), SyntaxWriter.attribute(source, name, value))
    })
    return old
  }
}

// ---------- Helpers ---------- //

/** The words before, between and after computed parts, which must all still be there. */
function between(value: string, holes: string[]): string[] {
  const parts: string[] = []
  let rest = value
  for (const hole of holes) {
    const at = rest.indexOf(hole)
    if (at === -1) return refuse(`Part of this text is worked out by \`${short(hole)}\`, and has to stay in it.`, "Keep that part as it is and change the words around it.")
    parts.push(rest.slice(0, at))
    rest = rest.slice(at + hole.length)
  }
  return [...parts, rest]
}

/** Words as JSX text. Only what JSX would misread is escaped, in the way the text already does. */
export function escapeText(value: string, around: string): string {
  let out = value.replace(/&(?=#?\w+;)/g, "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll("{", "&#123;").replaceAll("}", "&#125;").replaceAll("\u00a0", "&nbsp;")
  const quote = /&apos;|&#39;|&rsquo;/.exec(around)?.[0]
  if (quote && quote !== "&rsquo;") out = out.replaceAll("'", quote)
  if (around.includes("&quot;")) out = out.replaceAll('"', "&quot;")
  return out
}

/** Characters for inside an existing string literal. */
function escapeString(value: string, quote: string): string {
  const out = value.replaceAll("\\", "\\\\").replaceAll(quote, `\\${quote}`)
  return quote === "`" ? out.replaceAll("${", "\\${") : out.replaceAll("\n", "\\n").replaceAll("\r", "\\r")
}
