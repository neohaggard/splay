import type { Rect } from "@splay/protocol"
import { place, type Entry, type FiberIndex } from "./fibers.ts"

/** One piece of text on screen, and what React last put there. */
interface Piece { node: Text | Element; value: string }

/** A child of an element as it is written: words, or a computed part with its source. */
type Part = { words: string } | { source: string; shows: string | null }

/** An element's words: how they are written, and the text nodes that draw them, one list per stretch between inner elements. */
interface Words { parts: Part[]; runs: Piece[][] }

/** A place in the words, in the text node that draws it. */
interface Spot { node: Text; offset: number }

const isWord = (child: unknown): child is string | number => typeof child === "string" || typeof child === "number" || typeof child === "bigint"
const textOf = (node: Text | Element): Text | null => (node instanceof Text ? node : node.firstChild instanceof Text ? node.firstChild : null)

/**
 * Finds the text nodes that draw an element's words, so they can change before the file does.
 *
 * Most apps wrap `Text` in a component of their own, and then the words of `<Title>Hello</Title>` are drawn by an element
 * in another file that every title shares. React knows what this title was given, so its words are looked for inside it.
 * They count only when they appear exactly once, just as they were given: a component that shows them twice, or changed,
 * is left alone.
 */
export class WordFinder {
  readonly #index: FiberIndex

  constructor(index: FiberIndex) { this.#index = index }

  /**
   * Shows a new value in one element. Computed parts, written as `{count}`, keep showing what they show. A `row` of a list
   * can be given its own words whole, because there the computed part is what changes.
   */
  write(entry: Entry, value: string, row: boolean): void {
    const words = this.#find(entry)
    const parts = words && this.#split(words, value, row)
    if (!parts) return

    // Each stretch goes in its first text node and empties the others: adding or removing nodes would confuse React
    let run = 0
    const stretches: string[] = [""]
    for (const part of parts) {
      if ("words" in part) stretches[run] += part.words
      else if (part.shows !== null) stretches[run] += part.shows
      else stretches[++run] = ""
    }
    words.runs.forEach((pieces, at) => pieces.forEach(({ node }, index) => setWords(node, index === 0 ? stretches[at]! : "")))
  }

  /** Puts back what React last drew. */
  restore(entry: Entry): void {
    for (const pieces of this.#find(entry)?.runs ?? []) for (const { node, value } of pieces) setWords(node, value)
  }

  /**
   * Where the characters from `start` to `end` are drawn: one box a line, or one of no width when they are the same place.
   * `shown` is the value being previewed. Offsets count in the words as they are written, computed parts included.
   */
  rects(entry: Entry, start: number, end: number, shown: string | null, row: boolean): Rect[] {
    const words = this.#find(entry)
    const parts = words && (shown === null ? words.parts : this.#split(words, shown, row))
    if (!parts) return []
    const texts = words.runs.flat().flatMap(({ node }) => textOf(node) ?? [])
    if (!texts.some(({ data }) => data)) return emptyLine(words.runs.flat()[0]?.node)

    // The caret is one place, even where a line ends and the next begins
    const [from, to] = [this.#spot(words, parts, Math.min(start, end)), this.#spot(words, parts, Math.max(start, end))]
    if (!from || !to) return []
    if (start === end) return boxes(from.node, from.offset, from.offset).slice(-1).map(({ x, y, height }) => ({ x, y, width: 0, height }))
    return joinLines(between(from, to))
  }

  // ---------- Finding ---------- //

  /** The words of an element and what draws them, or null when that can't be told for sure. */
  #find(entry: Entry): Words | null {
    // What the element was given, beside how it is written
    const given = entry.fiber.memoizedProps?.children as unknown
    const children: unknown[] = Array.isArray(given) ? given : given === undefined ? [] : [given]
    const at = place(entry.id).lastIndexOf("#")
    const shape = window.__SPLAY_WORDS__?.[entry.id.slice(0, at)]?.[Number(place(entry.id).slice(at + 1))]
    if (shape ? shape.length !== children.length : !children.length || !children.every(isWord)) return null
    const parts = children.map((child, index): Part => {
      const source = shape?.[index]
      if (typeof source !== "string") return { words: isWord(child) ? String(child) : "" }
      return { source, shows: isWord(child) ? String(child) : child === null || child === undefined || typeof child === "boolean" ? "" : null }
    })

    // React draws one text node for each child that is words
    const pieces = this.#drawnBy(entry, children.filter(isWord).map(String).filter(Boolean))
    if (!pieces) return null

    // Inner elements split them into stretches
    const runs: Piece[][] = [[]]
    let next = 0
    for (const part of parts) {
      if ("source" in part && part.shows === null) runs.push([])
      else if ("words" in part ? part.words : part.shows) runs.at(-1)!.push(pieces[next++]!)
    }
    return { parts, runs }
  }

  /** The text nodes that show these values, in this element or in the one element inside it that draws them. */
  #drawnBy(entry: Entry, values: string[]): Piece[] | null {
    if (!values.length) return null
    const matches: Piece[][] = []
    const look = (candidate: Entry): void => {
      const pieces = this.#index.texts(candidate)
      const found = pieces.flatMap((_, from) => (values.every((value, index) => pieces[from + index]?.value === value) ? [pieces.slice(from, from + values.length)] : []))
      if (found.length) matches.push(...found)
      else candidate.children.forEach(look)
    }
    look(entry)
    return matches.length === 1 ? matches[0]! : null
  }

  // ---------- Values ---------- //

  /** A new value cut at its computed parts, which must all still be there, in order, unless it replaces a row's words. */
  #split({ parts, runs }: Words, value: string, row: boolean): Part[] | null {
    const cut: Part[] = []
    let from = 0
    for (const part of parts) {
      if ("words" in part) continue
      const at = value.indexOf(part.source, from)
      if (at < 0) return row && runs.length === 1 ? [{ words: value }] : null
      cut.push({ words: value.slice(from, at) }, part)
      from = at + part.source.length
    }
    return [...cut, { words: value.slice(from) }]
  }

  /** The text node and offset that draw a place in the value. A place inside a computed part counts as after it. */
  #spot({ runs }: Words, parts: Part[], at: number): Spot | null {
    let run = 0
    let drawn = 0
    let left = Math.max(0, at)
    for (const part of parts) {
      const written = "words" in part ? part.words.length : part.source.length
      if ("words" in part) drawn += Math.min(left, written)
      else if (left > 0 && part.shows !== null) drawn += part.shows.length
      else if (left > 0) { run++; drawn = 0 }
      left -= written
      if (left <= 0) break
    }

    // Then find it in the stretch's text nodes
    const texts = (runs[run] ?? []).flatMap(({ node }) => textOf(node) ?? [])
    for (const node of texts) {
      if (drawn <= node.data.length) return { node, offset: drawn }
      drawn -= node.data.length
    }
    const last = texts.at(-1)
    return last ? { node: last, offset: last.data.length } : null
  }
}

// ---------- Drawing ---------- //

/** Changes text in place: React keeps a reference to the node itself. */
function setWords(node: Text | Element, value: string): void {
  const text = textOf(node)
  if (text) { if (text.data !== value) text.data = value }
  else if (node instanceof Element) node.textContent = value
}

function boxes(node: Text, start: number, end: number): DOMRect[] {
  const range = document.createRange()
  range.setStart(node, start)
  range.setEnd(node, end)
  return [...range.getClientRects()]
}

/** The boxes of every character between two places, the text of inner elements included. */
function between(from: Spot, to: Spot): DOMRect[] {
  const range = document.createRange()
  range.setStart(from.node, from.offset)
  range.setEnd(to.node, to.offset)
  const top = range.commonAncestorContainer
  if (top instanceof Text) return boxes(top, from.offset, to.offset)
  const found: DOMRect[] = []
  const walker = document.createTreeWalker(top, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    if (range.intersectsNode(node)) found.push(...boxes(node, node === from.node ? from.offset : 0, node === to.node ? to.offset : node.data.length))
  }
  return found
}

/** Makes boxes beside each other on a line into one. */
function joinLines(all: DOMRect[]): Rect[] {
  const lines: Rect[] = []
  for (const { x, y, width, height } of all) {
    if (!width) continue
    const line = lines.at(-1)
    if (line && Math.abs(line.y + line.height / 2 - (y + height / 2)) < Math.min(line.height, height) / 2) {
      const [left, top] = [Math.min(line.x, x), Math.min(line.y, y)]
      Object.assign(line, { x: left, y: top, width: Math.max(line.x + line.width, x + width) - left, height: Math.max(line.y + line.height, y + height) - top })
    } else lines.push({ x, y, width, height })
  }
  return lines
}

/** Where the first character will go in an element that has no words left, which the browser can't measure. */
function emptyLine(node: Text | Element | undefined): Rect[] {
  const element = node instanceof Element ? node : node?.parentElement
  if (!element) return []
  const box = element.getBoundingClientRect()
  const { paddingLeft, paddingRight, paddingTop, textAlign, lineHeight, fontSize } = getComputedStyle(element)
  const [left, right] = [box.left + parseFloat(paddingLeft), box.right - parseFloat(paddingRight)]
  const x = textAlign === "center" ? (left + right) / 2 : /^(right|end)$/.test(textAlign) ? right : left
  return [{ x, y: box.top + parseFloat(paddingTop), width: 0, height: parseFloat(lineHeight) || parseFloat(fontSize) * 1.2 }]
}
