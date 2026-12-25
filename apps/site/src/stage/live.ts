import type { Change, ElementInfo, LiveNode, Through } from "@splay/protocol"
import { FrameClient } from "@splay/bridge/client"
import { h } from "./dom"
import { Editor, entry, num, paddingOf, shortToken, SIDES, stepsFor, type NewValue, type Scope, type Side } from "./editor"
import { PHONE } from "./project"
import { Panel } from "./panel"

/** The card people are asked to drag. */
const CARD = "src/components/meet-card.tsx#0"
/** Building blocks the whole app is made of. A click means the thing they are used for. */
const BLOCKS = /components\/(text|icon|icon-button|pressable-link|swimmer|swimmer-art|cap-shape|sea|water-line|screen|tab-bar)\.tsx#/
const SNAP = 1.6
/** The live screen is an iPhone 17 Pro Max, from the studio's list: the same shape as the pictures, with room for the whole card. */
const DEVICE = { width: 440, height: 956 }
const SCALE = PHONE.width / DEVICE.width

const throughOf = ({ owners, item, text }: LiveNode): Through => ({ owners: owners.map((owner) => ({ id: owner.id, ...(owner.item === undefined ? {} : { item: owner.item }) })), ...(item === undefined ? {} : { item }), ...(text === undefined ? {} : { text }) })

/**
 * The Today screen, running: the sample's real bundle in a frame, Splay's own runtime inside it, and Splay's engine on its
 * source. This class is a small studio around those three.
 */
export class Live {
  private readonly ready: Promise<Editor>
  private readonly iframe = h("iframe", { title: "Shoal, Today, running", tabindex: "-1" })
  private readonly frame: FrameClient
  private readonly glass = h("div", { class: "glass" })
  private readonly ink: HTMLElement
  private readonly panel: Panel
  private editor: Editor | null = null
  private nodes: LiveNode[] = []
  private selected: string | null = null
  /** Which copy was picked, with the words it had. */
  private through: Through | undefined
  private info: ElementInfo | null = null
  private hover: LiveNode | null = null
  private scope: Scope = "shared"
  private last: Change | null = null
  private drag: { label: string; value: number; token?: string; side?: Side } | null = null
  private asking = false

  constructor(private readonly stage: HTMLElement, base: string) {
    this.ink = stage.querySelector(".ink")!
    this.panel = new Panel(stage.querySelector(".panel")!, {
      set: (prop, value) => this.set(prop, value),
      say: (words) => this.say(words),
      undo: () => { if (this.editor?.undo()) { this.last = null; this.refresh() } },
      scope: (scope) => { this.scope = scope; this.refresh() },
    })
    this.panel.wait()

    // Listen before the frame loads, so nothing is missed
    this.frame = new FrameClient(this.iframe, "today")
    const drawn = new Promise<void>((resolve, reject) => { this.frame.on("ready", () => resolve()); setTimeout(() => reject(new Error("The sample didn’t start.")), 30_000) })
    this.frame.on("rects", ({ nodes }) => { this.nodes = nodes; this.draw() })
    this.theme()
    addEventListener("themechange", () => this.theme())
    stage.querySelector('[data-screen="/"] .face')!.append(this.iframe, this.glass)
    this.iframe.style.cssText = `width: ${DEVICE.width}px; height: ${DEVICE.height}px; transform: scale(${SCALE})`
    this.iframe.src = `${base}/sample/index.html?screen=/`
    this.listen()

    const engine = import("../engine").then(async (part) => ({ engine: await part.openEngine(`${base}/sample/source.json`), read: part.read }))
    this.ready = Promise.all([engine, drawn]).then(([{ engine, read }]) => {
      this.editor = new Editor(engine, this.frame, read)
      this.iframe.dataset.on = ""
      this.select(CARD)
      return this.editor
    })
    this.ready.catch(() => this.panel.fail())
  }

  /** The camera has arrived, so the screen can be used. */
  enter(): void { void this.ready.then(() => { this.stage.dataset.live = "" }, () => {}) }

  leave(): void { delete this.stage.dataset.live }

  private theme(): void { this.frame.setScheme(document.documentElement.dataset.theme === "dark" ? "dark" : "light") }

  // ---------- Choosing ---------- //

  /** The glass over the screen takes the pointer, as the studio's canvas does. */
  private listen(): void {
    const at = (event: MouseEvent) => { const box = this.glass.getBoundingClientRect(), z = box.width / DEVICE.width; return [(event.clientX - box.left) / z, (event.clientY - box.top) / z] as const }
    this.glass.addEventListener("pointermove", async (event) => {
      if (this.asking || event.pointerType !== "mouse" || this.drag) return
      this.asking = true
      this.hover = await this.under(...at(event)).catch(() => null)
      this.asking = false
      this.draw()
    })
    this.glass.addEventListener("pointerleave", () => { this.hover = null; this.draw() })
    this.glass.addEventListener("click", async (event) => {
      const node = await this.under(...at(event)).catch(() => null)
      if (node) this.select(node.id.replace(/@.*$/, ""), throughOf(node))
    })
  }

  /** The innermost thing under a point that is worth editing: not the inside of a building block. */
  private async under(x: number, y: number): Promise<LiveNode | null> {
    // Something deep inside a row belongs to that row. Layout files only hold the app together, so they aren't choices
    let item: number | undefined
    const stack = (await this.frame.hitTest(x, y)).map((node) => ({ ...node, ...((item = node.item ?? item) === undefined ? {} : { item }) })).filter((node) => !BLOCKS.test(node.id) && !/_layout\.tsx#/.test(node.id)).reverse()
    return stack.find((node) => { const info = this.look(node.id, throughOf(node)); return info && (info.text || info.styles.some((style) => style.editable)) }) ?? null
  }

  private look(id: string, through?: Through): ElementInfo | null {
    const [file, index] = id.replace(/@.*$/, "").split("#")
    try { return this.editor?.info({ file: file!, index: Number(index) }, through) ?? null } catch { return null }
  }

  private select(id: string, through?: Through): void {
    this.selected = id
    this.through = through
    this.scope = "shared"
    this.frame.track([id])
    this.refresh()
  }

  // ---------- Changing ---------- //

  private set(prop: string, value: NewValue): void {
    if (!this.editor || !this.info) return
    const shared = (entry(this.info, prop)?.sharedBy ?? 1) > 1
    this.last = this.editor.style(this.info, prop, value, shared ? this.scope : "one") ?? this.last
    this.refresh()
  }

  /** Changes the words, or says why they have to stay. */
  private say(words: string): void {
    if (!this.editor || !this.info) return
    try {
      this.last = this.editor.say(this.info, words, this.now()) ?? this.last
      this.refresh()
    } catch (error) {
      this.refresh((error as Error).message)
    }
  }

  /** The copy that was picked, with the words it shows now. */
  private now(): Through | undefined {
    if (!this.through || !this.editor || !this.selected) return this.through
    const text = this.editor.said(this.selected, this.through.item) ?? this.through.text
    return { ...this.through, ...(text === undefined ? {} : { text }) }
  }

  /** Reads the element again and draws everything about it. */
  private refresh(problem?: string): void {
    if (!this.editor || !this.selected) return
    this.info = this.look(this.selected, this.now())
    if (this.info) this.panel.show(this.info, this.editor, this.scope, problem ?? this.last?.summary)
    this.draw()
    dispatchEvent(new CustomEvent("splay:diff", { detail: this.editor.diff }))
  }

  /** Dragging clicks onto the theme's own steps, and moves freely with ⌘ or Ctrl held. */
  private grab(event: PointerEvent, prop: string, label: string, side: Side | undefined, toward: (dx: number, dy: number) => number): void {
    if (!this.info || !this.editor || event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    const start = num(entry(this.info, prop)), steps = stepsFor(this.editor.tokens, prop), z = Number(this.stage.style.getPropertyValue("--z")) * SCALE, { clientX, clientY } = event
    let current = start
    this.drag = { label, value: start, ...(side ? { side } : {}), ...(entry(this.info, prop)?.token ? { token: entry(this.info, prop)!.token! } : {}) }
    const move = (next: PointerEvent) => {
      const raw = Math.min(80, Math.max(0, Math.round(start + toward((next.clientX - clientX) / z, (next.clientY - clientY) / z))))
      const near = next.metaKey || next.ctrlKey ? undefined : steps.find((step) => Math.abs(Number(step.value) - raw) <= SNAP), value = near ? Number(near.value) : raw
      if (value === current) return
      current = value
      this.drag = { label, value, ...(side ? { side } : {}), ...(near ? { token: near.name } : {}) }
      this.set(prop, near ? { token: near.name } : value)
    }
    const up = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", up); this.drag = null; this.draw() }
    addEventListener("pointermove", move); addEventListener("pointerup", up); addEventListener("pointercancel", up)
    this.draw()
  }

  // ---------- Drawing ---------- //

  /** The outlines and handles, over the screen. A drag listens on the window, so its handle can be drawn again meanwhile. */
  private draw(): void {
    const { style: place } = this.iframe.closest<HTMLElement>(".board")!
    this.ink.style.cssText = `left: ${place.getPropertyValue("--x")}; top: ${place.getPropertyValue("--y")}; --fit: ${SCALE}`
    const box = ({ rect, radius = 0 }: LiveNode) => {
      const top = Math.max(0, rect.y), bottom = Math.min(DEVICE.height, rect.y + rect.height), left = Math.max(0, rect.x), right = Math.min(DEVICE.width, rect.x + rect.width)
      return bottom - top < 2 || right - left < 2 ? null : `left: ${left}px; top: ${top}px; width: ${right - left}px; height: ${bottom - top}px; border-radius: ${Math.min(radius, rect.height / 2)}px`
    }
    const parts: HTMLElement[] = []
    if (this.hover && this.hover.id.replace(/@.*$/, "") !== this.selected) { const style = box(this.hover); if (style) parts.push(h("div", { class: "outline over", style })) }
    this.nodes.forEach((node, i) => {
      const style = box(node)
      if (!style) return
      const outline = h("div", { class: "outline", style })
      if (i === 0) outline.append(...this.handles(node), h("div", { class: "readout" }, this.drag ? `${this.drag.label} ${this.drag.value}` : `${Math.round(node.rect.width)} × ${Math.round(node.rect.height)}`, this.drag?.token ? h("small", {}, shortToken(this.drag.token)) : null))
      parts.push(outline)
    })
    this.ink.replaceChildren(...parts)
  }

  private handles(node: LiveNode): HTMLElement[] {
    const info = this.info
    if (!info || info.text || (info.kind !== "container" && !info.styles.length)) return []
    const out: HTMLElement[] = [], pad = Object.fromEntries(SIDES.map((side) => [side, num(paddingOf(info, side))])) as Record<Side, number>
    for (const side of SIDES) {
      const style = paddingOf(info, side)
      if (!style?.editable) continue
      const tall = side === "Top" || side === "Bottom"
      const place = tall ? `left: 0; right: 0; height: max(${pad[side]}px, calc(8 * var(--u))); ${side.toLowerCase()}: 0` : `top: ${pad.Top}px; bottom: ${pad.Bottom}px; width: max(${pad[side]}px, calc(8 * var(--u))); ${side.toLowerCase()}: 0`
      out.push(h("div", { class: "band", "data-side": side, "data-x": !tall, "data-on": !!this.drag?.side, style: place, onpointerdown: (event: PointerEvent) => this.grab(event, style.prop, "Padding", side, (dx, dy) => ({ Top: dy, Bottom: -dy, Left: dx, Right: -dx })[side]) }))
    }
    const corners = entry(info, "borderRadius")
    if (corners?.editable && node.rect.width > 60) {
      // Inside the corner, unless what's in the card starts there already: then just outside it, so it never lies on the words
      const z = this.iframe.getBoundingClientRect().width / DEVICE.width, at = Math.max(Math.min(num(corners), node.rect.height / 2), 12 / z), covers = at + 6 / z > pad.Left && at + 6 / z > pad.Top
      const inset = covers ? "calc(-6 * var(--u))" : `max(${Math.min(num(corners), node.rect.height / 2)}px, calc(12 * var(--u)))`
      out.push(h("div", { class: "knob", style: `left: ${inset}; top: ${inset}`, onpointerdown: (event: PointerEvent) => this.grab(event, "borderRadius", "Corners", undefined, (dx, dy) => (dx + dy) / 2) }))
    }
    return out
  }
}
