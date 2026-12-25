import type { ElementInfo, StyleEntry, Token } from "@splay/protocol"
import { colour, fan, h } from "./dom"
import { num, shortToken, stepsFor, type Editor, type NewValue, type Scope } from "./editor"

const NAMES: Record<string, string> = {
  padding: "Padding", paddingHorizontal: "Sides", paddingVertical: "Top, bottom", paddingTop: "Top", paddingBottom: "Bottom", paddingLeft: "Left", paddingRight: "Right",
  gap: "Gap", borderRadius: "Corners", marginTop: "Above", marginBottom: "Below", fontSize: "Size", backgroundColor: "Fill", color: "Text colour",
}
const SLIDES = ["padding", "paddingHorizontal", "paddingVertical", "paddingTop", "paddingBottom", "gap", "borderRadius", "marginTop", "marginBottom"]

export interface PanelActions { set: (prop: string, value: NewValue) => void; say: (words: string) => void; undo: () => void; scope: (scope: Scope) => void }

/** The lines of source behind the selection, and the controls that change them. */
export class Panel {
  /** Lines already on show, so only what was just written lights up. */
  private shown = new Set<string>()
  private shownFor = ""

  constructor(private readonly root: HTMLElement, private readonly act: PanelActions) {}

  /** What is there while the app and the engine load. */
  wait(): void { this.root.replaceChildren(h("p", { class: "wait" }, "Loading the sample app and Splay’s engine")) }

  /** Says that the live part couldn't load. The pictures and the words are still there. */
  fail(): void { this.root.replaceChildren(h("p", { class: "wait" }, "The live screen didn’t load. Reload the page to try again.")) }

  /** `said` is what just happened, or why it couldn't. */
  show(info: ElementInfo, editor: Editor, scope: Scope, said?: string): void {
    const focused = this.root.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.prop : undefined
    const shared = Math.max(1, ...info.styles.filter((style) => style.editable && SLIDES.includes(style.prop)).map((style) => style.sharedBy))
    this.root.replaceChildren(...[
      h("header", {}, h("b", {}, (info.text?.from?.file ?? info.ref.file).split("/").pop()!), h("span", {}, `line ${info.text?.from?.line ?? info.line}`)),
      this.code(info, editor),
      h("div", { class: "rows" }, ...this.rows(info, editor.tokens)),
      shared > 1 ? this.sharing(info, shared, scope) : null,
      h("footer", {}, h("p", { role: "status" }, said ?? "Nothing changed yet"), h("button", { type: "button", class: "undo", "data-prop": "undo", disabled: !editor.canUndo, onclick: this.act.undo }, "Undo")),
    ].filter((part) => part !== null))
    if (focused) this.root.querySelector<HTMLElement>(`[data-prop="${focused}"]`)?.focus({ preventScroll: true })
  }

  // ---------- Code ---------- //

  /** The shared style the element uses, if it has one, and then the element. Line numbers are the file's own. */
  private code(info: ElementInfo, editor: Editor): HTMLElement {
    const from = info.text?.from, file = from?.file ?? info.ref.file
    const lines = editor.text(file).split("\n"), before = new Set(editor.original.get(file)?.split("\n") ?? lines)
    const name = from ? undefined : info.styles.findLast((style) => style.sheet)?.sheet?.replace(/^styles\./, "")
    const start = name ? lines.findIndex((line) => new RegExp(`^\\s+${name}: \\{`).test(line)) : -1
    const block = start < 0 ? null : [start, lines.findIndex((line, i) => i > start && /^\s+\},?$/.test(line))] as const
    // Words from somewhere else: the line they are really written on, with a little around it
    const element = from ? [Math.max(0, from.line - 3), from.line + 2] as const : [info.line - 1, Math.min(info.endLine - 1, info.line + (block ? 1 : 7))] as const

    const key = `${file}#${info.ref.index}`, now = new Set<string>()
    const draw = ([first, last]: readonly [number, number]) => {
      const part = lines.slice(first, last + 1), indent = Math.min(...part.filter((line) => line.trim()).map((line) => line.search(/\S/)))
      return part.map((line, i) => {
        now.add(line)
        return h("div", { class: "line", "data-new": !before.has(line), "data-fresh": this.shownFor === key && !this.shown.has(line) }, h("i", {}, String(first + i + 1)), h("span", {}, ...colour(line.slice(indent))))
      })
    }
    const pre = h("pre", { class: "code", tabindex: "0", "aria-label": `Source of ${file}` }, ...(block ? [...draw(block), h("div", { class: "cut" })] : []), ...draw(element))
    this.shown = now
    this.shownFor = key
    return pre
  }

  // ---------- Controls ---------- //

  private rows(info: ElementInfo, tokens: Token[]): HTMLElement[] {
    const rows = SLIDES.flatMap((prop) => info.styles.filter((style) => style.prop === prop && style.editable && typeof style.value === "number" && !style.when)).slice(0, 3).map((style) => this.slider(style, stepsFor(tokens, style.prop)))
    if (info.text) rows.unshift(info.text.editable ? this.wordsRow(info.text.value, info.text.from?.label) : this.locked("Words", info.text.value, info.text.reason))
    const closed = info.styles.find((style) => !style.editable)
    if (closed && rows.length < 4) rows.push(this.locked(NAMES[closed.prop] ?? closed.prop, closed.raw, closed.reason))
    if (!rows.length) rows.push(h("p", { class: "none" }, "Nothing to slide here. In the studio you can also move, wrap, copy or remove it."))
    return rows
  }

  /** A value you slide along the theme's own steps, evenly apart. Arrow keys step; with Shift they go one point at a time. */
  private slider(style: StyleEntry, steps: Token[]): HTMLElement {
    const marks = [0, ...steps.map((step) => Number(step.value))], last = marks.length - 1, value = num(style), token = steps.find((step) => step.name === style.token)
    const at = value >= marks[last]! ? last : marks.findIndex((mark, i) => value >= mark && value < marks[i + 1]!), place = at >= last ? 1 : (at + (value - marks[at]!) / (marks[at + 1]! - marks[at]!)) / last
    const pick = (i: number) => { const step = steps[i - 1]; this.act.set(style.prop, step ? { token: step.name } : 0) }
    const name = NAMES[style.prop] ?? style.prop
    const track = h("div", {
      class: "track", role: "slider", tabindex: "0", "data-prop": style.prop, "aria-label": name, "aria-valuemin": 0, "aria-valuemax": marks[last], "aria-valuenow": value, "aria-valuetext": token ? `${value}, ${shortToken(token.name)}` : value,
      onkeydown: (event: KeyboardEvent) => {
        const by = /ArrowRight|ArrowUp/.test(event.key) ? 1 : /ArrowLeft|ArrowDown/.test(event.key) ? -1 : 0
        if (!by) return
        event.preventDefault()
        if (event.shiftKey) this.act.set(style.prop, Math.max(0, value + by))
        else pick(Math.min(last, Math.max(0, by < 0 && marks[at] !== value ? at : at + by)))
      },
      onpointerdown: (event: PointerEvent) => {
        event.preventDefault()
        const box = track.getBoundingClientRect()
        let current = -1
        const move = (next: PointerEvent) => { const i = Math.round(Math.min(1, Math.max(0, (next.clientX - box.left) / box.width)) * last); if (i !== current) { current = i; pick(i) } }
        // A finger that lands here may only be scrolling the page past, so it counts once it slides along or lifts
        let meant = event.pointerType !== "touch"
        const slide = (next: PointerEvent) => { if ((meant ||= Math.abs(next.clientX - event.clientX) > 6)) move(next) }
        const up = (end: PointerEvent) => { if (!meant && end.type === "pointerup") move(end); removeEventListener("pointermove", slide); removeEventListener("pointerup", up); removeEventListener("pointercancel", up); if (end.type === "pointerup") this.root.querySelector<HTMLElement>(`[data-prop="${style.prop}"]`)?.focus({ preventScroll: true }) }
        addEventListener("pointermove", slide); addEventListener("pointerup", up); addEventListener("pointercancel", up)
        if (meant) move(event)
      },
    }, ...marks.map((mark, i) => h("i", { style: `left: ${(i / last) * 100}%`, "data-in": mark <= value })), h("b", { style: `width: ${place * 100}%` }), h("em", { style: `left: ${place * 100}%`, "data-free": !token && value > 0 }))
    return h("div", { class: "row" }, h("span", {}, name), track, h("output", {}, String(value), token && h("small", {}, shortToken(token.name))))
  }

  private wordsRow(value: string, from?: string): HTMLElement {
    const field = h("input", { type: "text", value, "data-prop": "words", "aria-label": "Words", spellcheck: "false", autocomplete: "off", onchange: () => this.act.say(field.value), onkeydown: (event: KeyboardEvent) => { if (event.key === "Enter") field.blur() } })
    return h("div", { class: "row text" }, h("span", {}, "Words"), h("div", {}, field, from ? h("p", {}, from) : null))
  }

  /** Splay says why it can't change something, in place of a control that does nothing. */
  private locked(name: string, raw: string, reason?: string): HTMLElement {
    return h("div", { class: "row locked" }, h("span", {}, name), h("div", {}, h("code", {}, raw), h("p", {}, reason ?? "It can’t be changed here.")))
  }

  /** A style used in several places: change all of them, or only this one. */
  private sharing(info: ElementInfo, count: number, scope: Scope): HTMLElement {
    const name = info.styles.find((style) => style.sharedBy === count)?.sheet?.replace(/^styles\./, "") ?? "this style"
    const choice = (which: Scope, words: string, sheets: number) => {
      const button = h("button", { type: "button", "data-prop": `scope-${which}`, "aria-pressed": scope === which ? "true" : "false", onclick: () => this.act.scope(which) }, words)
      button.insertAdjacentHTML("afterbegin", fan(sheets, 16))
      return button
    }
    return h("div", { class: "sharing" }, h("p", {}, `${count} elements share “${name}”. Change which?`), h("div", {}, choice("shared", `All ${count}`, count), choice("one", "Just this one", 1)))
  }
}
