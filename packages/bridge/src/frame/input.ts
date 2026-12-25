import type { FromFrame } from "@splay/protocol"

type Send = (message: FromFrame) => void

/** Everything a person can do to a page. In design mode none of it reaches the app. */
const INPUT_EVENTS = [
  "pointerdown", "pointerup", "pointermove", "pointerover", "pointerout", "pointerenter", "pointerleave", "pointercancel", "mousedown", "mouseup", "mousemove", "mouseover", "mouseout",
  "click", "dblclick", "auxclick", "contextmenu", "touchstart", "touchend", "touchmove", "touchcancel", "wheel", "keydown", "keyup", "keypress", "beforeinput", "paste", "cut", "drop",
  "dragstart", "dragover", "focusin", "submit",
]

/** Browser shortcuts the studio uses itself. The rest (reload, close tab) stay the browser's. */
const STUDIO_KEYS = new Set(["=", "+", "-", "0", "s", "k", "d", "e", "g", "p", "\\", "/"])
/** Shortcuts that edit text, which belong to the app's own field while it has focus. */
const EDITING_KEYS = new Set(["a", "c", "v", "x", "z", "y", "b", "i", "u", "backspace", "delete", "arrowleft", "arrowright", "arrowup", "arrowdown", "home", "end"])

/** Decides what reaches the app: nothing in design mode, everything in use mode except what belongs to the canvas. */
export class Input {
  #mode: "design" | "use" = "design"
  readonly #send: Send
  readonly #style = document.createElement("style")

  constructor(send: Send) {
    this.#send = send
    for (const type of INPUT_EVENTS) window.addEventListener(type, (event) => this.#filter(event), { capture: true, passive: false })

    // An app that focuses a field as it opens would take the keyboard away from the studio
    const focus = HTMLElement.prototype.focus
    const input = this
    HTMLElement.prototype.focus = function (options) { if (input.#mode === "use" && document.hasFocus()) focus.call(this, options) }
    for (const name of ["alert", "print"] as const) {
      const real = window[name].bind(window)
      window[name] = (...args: []) => { if (this.#mode === "use") real(...args) }
    }

    // While designing, views the app made untouchable can still be selected
    this.#style.textContent = "*{pointer-events:auto!important;cursor:default!important;user-select:none!important}[data-splay-phone]{pointer-events:none!important}"
    document.documentElement.append(this.#style)
  }

  get mode(): "design" | "use" { return this.#mode }

  set(mode: "design" | "use"): void {
    this.#mode = mode
    this.#style.disabled = mode === "use"
    if (mode === "design") (document.activeElement as HTMLElement | null)?.blur?.()
  }

  #filter(event: Event): void {
    if (this.#mode === "design") {
      event.stopImmediatePropagation()
      if (event.cancelable) event.preventDefault()
      return
    }
    // The app can make events of its own; only a person's may reach the studio
    if (!event.isTrusted) return
    if (event.type === "keydown") this.#forwardKey(event as KeyboardEvent)
    if (event.type === "wheel" && (event as WheelEvent).ctrlKey) this.#forwardPinch(event as WheelEvent)
  }

  /** Passes on Escape and ⌘ or Ctrl combinations, never typing. */
  #forwardKey(event: KeyboardEvent): void {
    const { key, metaKey: meta, ctrlKey: ctrl, shiftKey: shift, altKey: alt } = event
    if (key !== "Escape" && !((meta || ctrl) && !/^(Meta|Control|Shift|Alt)$/.test(key))) return
    const target = event.composedPath()[0] as HTMLElement
    const isField = target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)
    if (isField && EDITING_KEYS.has(key.toLowerCase())) return
    if (STUDIO_KEYS.has(key.toLowerCase())) event.preventDefault()
    this.#send({ splay: 1, type: "key", key, meta, ctrl, shift, alt })
  }

  /** A trackpad pinch arrives as a wheel with Ctrl held. */
  #forwardPinch(event: WheelEvent): void {
    event.preventDefault()
    event.stopImmediatePropagation()
    this.#send({ splay: 1, type: "pinch", x: event.clientX, y: event.clientY, delta: event.deltaY * (event.deltaMode === 1 ? 16 : 1) })
  }
}

/** Scrolls whatever is under a point, and its parent once it can go no further. Returns whether anything moved. */
export function scrollAt(x: number, y: number, dx: number, dy: number): boolean {
  for (const top of document.elementsFromPoint(x, y)) {
    for (let element: Element | null = top; element; element = element.parentElement) {
      const { overflowX, overflowY } = getComputedStyle(element)
      const before = [element.scrollLeft, element.scrollTop]
      if (dy && /auto|scroll/.test(overflowY) && element.scrollHeight > element.clientHeight) element.scrollTop += dy
      if (dx && /auto|scroll/.test(overflowX) && element.scrollWidth > element.clientWidth) element.scrollLeft += dx
      if (element.scrollLeft !== before[0] || element.scrollTop !== before[1]) return true
    }
  }
  return false
}
