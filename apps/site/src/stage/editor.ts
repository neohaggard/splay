import type { Change, ElementInfo, ElementRef, FileChange, StyleEntry, StyleValue, Through, Token } from "@splay/protocol"
import type { FrameClient } from "@splay/bridge/client"
import type { Engine } from "../engine"

export type NewValue = number | { token: string }
export type Scope = "one" | "shared"

const idOf = ({ file, index }: ElementRef) => `${file}#${index}`

/**
 * Joins the engine to the running screen. The engine changes the source; in Splay, Expo then rebuilds the screen. There is
 * no bundler in a web page, so here the new values are shown with the same preview the studio uses while you drag.
 */
export class Editor {
  readonly tokens: Token[]
  readonly original = new Map<string, string>()
  /** Every value this visit has touched, to show again after an undo. */
  private readonly touched = new Map<string, { ref: ElementRef; props: Set<string> }>()
  /** Words typed this visit, oldest first. An undone change stops counting. */
  private readonly words: { change: string; id: string; item: number | undefined; value: string; undone: boolean }[] = []

  constructor(private readonly engine: Engine, private readonly frame: FrameClient, private readonly readFile: (file: string) => string) {
    this.tokens = engine.project().tokens
  }

  /** Reads an element. `through` says which copy was picked, so a value passed in is followed to where it is written. */
  info(ref: ElementRef, through?: Through): ElementInfo { return this.engine.element({ file: ref.file, index: ref.index }, through) }
  text(file: string): string { return this.readFile(file) }
  get canUndo(): boolean { return this.engine.canUndo }
  get diff(): FileChange[] { return this.engine.diff() }

  /** Changes one style in the source, and on every copy on screen. Returns what the engine says it did. */
  style(info: ElementInfo, prop: string, value: NewValue, scope: Scope): Change | null {
    this.keep(info.ref.file)
    const places = scope === "shared" ? this.engine.uses({ ref: info.ref, prop }).uses : [{ ref: info.ref }]
    const change = this.attempt(() => this.engine.apply({ type: "style", ref: { file: info.ref.file, index: info.ref.index }, changes: { [prop]: value }, scope }).change)
    for (const { ref } of places) {
      const seen = this.touched.get(idOf(ref)) ?? { ref, props: new Set<string>() }
      seen.props.add(prop)
      this.touched.set(idOf(ref), seen)
    }
    this.draw()
    return change
  }

  /** Changes the words of a text element, in its own file or wherever they come from. */
  say(info: ElementInfo, value: string, through?: Through): Change | null {
    this.keep(info.text?.from?.file ?? info.ref.file)
    const change = this.attempt(() => this.engine.apply({ type: "text", ref: { file: info.ref.file, index: info.ref.index }, value, ...(through ? { through } : {}) }).change)
    if (change) this.words.push({ change: change.id, id: idOf(info.ref), item: through?.item, value, undone: false })
    this.draw()
    return change
  }

  /** The words one copy shows now, if they were changed here. */
  said(id: string, item?: number): string | undefined { return this.words.findLast((one) => one.id === id && one.item === item && !one.undone)?.value }

  undo(): Change | null {
    const change = this.engine.undo()
    for (const one of this.words) if (one.change === change?.id) one.undone = true
    this.draw()
    return change
  }

  /** Remembers a file as it was, so the page can say which lines are new. */
  private keep(file: string): void { if (!this.original.has(file)) this.original.set(file, this.readFile(file)) }

  /** An edit that changes nothing isn't a problem worth a word. */
  private attempt(work: () => Change): Change | null {
    try { return work() } catch (error) {
      if ((error as { code?: string }).code === "unchanged") return null
      throw error
    }
  }

  /** Shows what the source now says. */
  private draw(): void {
    for (const [id, { ref, props }] of this.touched) {
      const { styles } = this.info(ref), shown: Record<string, StyleValue> = {}
      for (const prop of props) {
        const entry = styles.find((style) => style.prop === prop)
        if (entry && entry.value !== null) shown[prop] = entry.value
      }
      this.frame.preview(id, shown)
    }
    for (const { id, item } of this.words) this.frame.previewText(id, this.said(id, item) ?? null, item === undefined ? {} : { item })
  }
}

// ---------- Reading an element ---------- //

export type Side = "Top" | "Right" | "Bottom" | "Left"
export const SIDES: Side[] = ["Top", "Right", "Bottom", "Left"]
const AXIS: Record<Side, string> = { Top: "Vertical", Bottom: "Vertical", Left: "Horizontal", Right: "Horizontal" }

export const entry = (info: ElementInfo, prop: string): StyleEntry | undefined => info.styles.find((style) => style.prop === prop)
/** The declaration that decides one side's padding, in the order React Native reads them. */
export const paddingOf = (info: ElementInfo, side: Side): StyleEntry | undefined => entry(info, `padding${side}`) ?? entry(info, `padding${AXIS[side]}`) ?? entry(info, "padding")
export const num = (style?: StyleEntry): number => (typeof style?.value === "number" ? style.value : 0)
export const shortToken = (name: string): string => name.split(".").pop()!

/** The theme's steps for a style, smallest first. A radius of 999 means round, so it isn't a step to slide to. */
export const stepsFor = (tokens: Token[], prop: string): Token[] => {
  const group = /radius/i.test(prop) ? "radius" : /padding|margin|gap/i.test(prop) ? "space" : null
  return tokens.filter((token) => token.group === group && typeof token.value === "number" && token.value < 200).sort((a, b) => Number(a.value) - Number(b.value))
}
