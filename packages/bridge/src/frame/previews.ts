import type { ElementId, Rect, StyleValue } from "@splay/protocol"
import createReactDOMStyle from "react-native-web/dist/exports/StyleSheet/compiler/createReactDOMStyle.js"
import { preprocess } from "react-native-web/dist/exports/StyleSheet/preprocess.js"
import { itemOf, place, type Entry, type FiberIndex } from "./fibers.ts"
import { WordFinder } from "./words.ts"

interface Preview {
  /** The element, and which of its copies change. */
  place: string
  only: Only
  styles: Record<string, StyleValue> | null
  text: string | null
  /** When the studio last sent it. */
  at: number
  /** Whether the app has been updated since. */
  outdated: boolean
}

/** One copy of an element: a row of a list, or the copy with a key. Empty for all of them. */
export interface Only { item?: number | undefined; key?: string | undefined }

/** How long a preview holds after its last change, so a save arriving mid-drag doesn't make the value jump back. */
const HOLD_MS = 400

/**
 * Shows a value on every copy of an element before it is written to the file. A preview is laid over what React drew and
 * leaves React alone, so removing it always gives back exactly what the source says.
 */
export class Previews {
  readonly #index: FiberIndex
  readonly #words: WordFinder
  readonly #previews = new Map<string, Preview>()
  /** The inline styles a preview replaced, per element, and what it put there. */
  readonly #replaced = new Map<HTMLElement, Map<string, { value: string; priority: string; shown: string }>>()
  #timer: ReturnType<typeof setTimeout> | undefined

  constructor(index: FiberIndex) {
    this.#index = index
    this.#words = new WordFinder(index)
    index.onCommit(() => { if (this.#previews.size) queueMicrotask(() => this.#draw()) })
  }

  /** Previews styles, on one copy or all. An empty object clears them. */
  setStyles(id: ElementId, styles: Record<string, StyleValue>, only: Only = {}): void {
    this.#set(id, { styles: Object.keys(styles).length ? styles : null }, only)
  }

  /** Previews the words in a text element, or in one copy of it. Null clears them. */
  setText(id: ElementId, value: string | null, only: Only = {}): void { this.#set(id, { text: value }, only) }

  /** Where part of an element's words is drawn, counted in the words the studio is showing. */
  caret(entry: Entry, start: number, end: number): Rect[] {
    const shown = [...this.#previews.values()].findLast((preview) => preview.text !== null && preview.place === place(entry.id) && isCopy(entry, preview.only))
    return this.#words.rects(entry, start, end, shown?.text ?? null, shown !== undefined && isOne(shown.only))
  }

  /** The app has new code: previews give way to it, once they have settled. */
  outdate(): void {
    for (const preview of this.#previews.values()) preview.outdated = true
    this.#settle()
  }

  #set(id: ElementId, change: Partial<Pick<Preview, "styles" | "text">>, only: Only = {}): void {
    const key = [place(id), only.item, only.key].join()
    const preview: Preview = { ...(this.#previews.get(key) ?? { styles: null, text: null }), place: place(id), only, ...change, at: performance.now(), outdated: false }
    if (change.text === null) this.#restoreText(preview)
    if (preview.styles || preview.text !== null) this.#previews.set(key, preview)
    else this.#previews.delete(key)
    this.#draw()
  }

  /** Drops outdated previews nobody has touched for a moment, and looks again later for the rest. */
  #settle(): void {
    clearTimeout(this.#timer)
    let next = Infinity
    for (const [key, preview] of this.#previews) {
      if (!preview.outdated) continue
      const wait = preview.at + HOLD_MS - performance.now()
      if (wait > 0) next = Math.min(next, wait)
      else {
        this.#previews.delete(key)
        if (preview.text !== null) this.#restoreText(preview)
      }
    }
    this.#draw()
    if (next < Infinity) this.#timer = setTimeout(() => this.#settle(), next)
  }

  /** Puts every preview on the elements there are now. */
  #draw(): void {
    const wanted = new Map<HTMLElement, Map<string, string>>()
    for (const preview of this.#previews.values()) {
      for (const entry of this.#copies(preview)) {
        if (preview.text !== null) this.#words.write(entry, preview.text, isOne(preview.only))
        if (!preview.styles) continue
        const css = toCss(preview.styles)
        for (const element of this.#index.elements(entry)) {
          if (!(element instanceof HTMLElement || element instanceof SVGElement)) continue
          const target = element as HTMLElement
          wanted.set(target, new Map([...(wanted.get(target) ?? []), ...css]))
        }
      }
    }

    // React may have written a new value over a preview since. That is the one to give back later.
    const read = (element: HTMLElement, property: string) => ({ value: element.style.getPropertyValue(property), priority: element.style.getPropertyPriority(property) })
    for (const [element, before] of this.#replaced) {
      for (const [property, { shown }] of before) {
        const now = read(element, property)
        if (now.priority !== "important" || now.value !== shown) before.set(property, { ...now, shown })
      }
    }

    // Give back what is no longer previewed
    for (const [element, before] of this.#replaced) {
      for (const [property, { value, priority }] of before) {
        if (wanted.get(element)?.has(property)) continue
        if (value) element.style.setProperty(property, value, priority)
        else element.style.removeProperty(property)
        before.delete(property)
      }
      if (!before.size) this.#replaced.delete(element)
    }

    // Lay the rest over what React wrote
    for (const [element, css] of wanted) {
      const before = this.#replaced.get(element) ?? new Map()
      this.#replaced.set(element, before)
      for (const [property, value] of css) {
        const original = before.get(property) ?? read(element, property)
        element.style.setProperty(property, value, "important")
        before.set(property, { ...original, shown: element.style.getPropertyValue(property) })
      }
    }
  }

  /** Puts back what React last drew. */
  #restoreText(preview: Preview): void { for (const entry of this.#copies(preview)) this.#words.restore(entry) }

  /** The copies a preview is for. */
  #copies({ place, only }: Preview): Entry[] { return this.#index.find(place).filter((entry) => isCopy(entry, only)) }
}

const isOne = ({ item, key }: Only) => item !== undefined || key !== undefined

/** Whether an element is the copy that was meant. Anything inside a row belongs to it. */
function isCopy(entry: Entry, { item, key }: Only): boolean {
  if (key !== undefined) return entry.key === key
  if (item === undefined) return true
  for (let row: Entry | null = entry; row; row = row.parent) {
    const at = itemOf(row.fiber)
    if (at !== undefined) return at === item
  }
  return false
}

/** React Native styles as CSS, by the same code react-native-web uses, so `paddingHorizontal: 12` means the same here. */
function toCss(styles: Record<string, StyleValue>): [string, string][] {
  const present = Object.fromEntries(Object.entries(styles).filter(([, value]) => value !== null))
  const removed = Object.fromEntries(Object.entries(styles).filter(([, value]) => value === null).map(([name]) => [name, 0]))
  const names = (style: Record<string, StyleValue>) => Object.entries(createReactDOMStyle(preprocess(style)) as Record<string, string | number | string[]>)
  const kebab = (name: string) => name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`).replace(/^(webkit|moz|ms)-/, "-$1-")
  return [
    ...names(removed).map(([name]): [string, string] => [kebab(name), "initial"]),
    ...names(present).map(([name, value]): [string, string] => [kebab(name), String(Array.isArray(value) ? value.at(-1) : value)]),
  ]
}
