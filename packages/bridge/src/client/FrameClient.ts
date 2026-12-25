import type { ComputedStyle, ElementId, FromFrame, LiveNode, LiveTree, Rect, StyleValue, ToFrame } from "@splay/protocol"

/** Messages a frame sends by itself, by type. */
export type FrameEvent = Exclude<FromFrame, { req: number }>
type Handler<T extends FrameEvent["type"]> = (event: Extract<FrameEvent, { type: T }>) => void
type Command = ToFrame extends infer M ? (M extends { splay: 1 } ? Omit<M, "splay"> : never) : never

/**
 * One screen, from the studio's side. Create it with the iframe before setting its `src`, so nothing is missed:
 *
 *     const frame = new FrameClient(iframe, "home")
 *     frame.on("ready", ({ background }) => …)
 *     iframe.src = frameUrl(previewUrl, "home", "/")
 *
 * Mode, scheme and tracking are remembered and sent again when the frame reloads.
 *
 * This is for a page that shows a few screens, such as Splay's website. The studio has its own (`state/frames.ts`): it
 * keeps dozens of screens' settings in its store, and answers late or missing replies with a fallback.
 */
export class FrameClient {
  readonly name: string
  readonly #iframe: HTMLIFrameElement
  readonly #handlers = new Map<string, Set<(event: never) => void>>()
  readonly #waiting = new Map<number, { resolve: (message: FromFrame) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }>()
  readonly #remembered = new Map<string, Command>()
  readonly #listen = (event: MessageEvent) => this.#receive(event)
  #count = 0

  constructor(iframe: HTMLIFrameElement, name: string) {
    this.#iframe = iframe
    this.name = name
    window.addEventListener("message", this.#listen)
    iframe.addEventListener("load", this.#greet)
  }

  /** Listens for a message. Returns a function that stops listening. */
  on<T extends FrameEvent["type"]>(type: T, handler: Handler<T>): () => void {
    const handlers = this.#handlers.get(type) ?? new Set()
    this.#handlers.set(type, handlers)
    handlers.add(handler as (event: never) => void)
    return () => handlers.delete(handler as (event: never) => void)
  }

  /** Stops listening. Questions still waiting are rejected. */
  dispose(): void {
    window.removeEventListener("message", this.#listen)
    this.#iframe.removeEventListener("load", this.#greet)
    for (const { reject, timer } of this.#waiting.values()) { clearTimeout(timer); reject(new Error("The frame was closed.")) }
    this.#waiting.clear()
    this.#handlers.clear()
  }

  // ---------- Questions ---------- //

  /** What is under a point in the frame's own pixels, outermost first. */
  async hitTest(x: number, y: number): Promise<LiveNode[]> { return (await this.#ask<"hit">({ type: "hitTest", x, y })).stack }
  async tree(): Promise<LiveTree | null> { return (await this.#ask<"tree">({ type: "tree" })).root }
  async inspect(key: string): Promise<ComputedStyle> { return (await this.#ask<"inspected">({ type: "inspect", key })).computed }
  /** Where part of an element's words is drawn, a box a line. The same `start` and `end` give the caret's place. */
  async caret(key: string, start: number, end = start): Promise<Rect[]> { return (await this.#ask<"caret">({ type: "caret", key, start, end })).rects }
  /** A picture as a data address, or null when the browser couldn't draw one. */
  async snapshot(scale = 2): Promise<string | null> { return (await this.#ask<"snapshot">({ type: "snapshot", scale }, 15_000)).image }
  /** Everything the app has saved in this frame, for `Preview.setSeed`. */
  async capture(): Promise<unknown> { return (await this.#ask<"captured">({ type: "capture" }, 15_000)).state }

  // ---------- Commands ---------- //

  setMode(mode: "design" | "use"): void { this.#remember({ type: "mode", mode }) }
  setScheme(scheme: "light" | "dark"): void { this.#remember({ type: "scheme", scheme }) }
  /** Asks for `rects` whenever one of these moves. An empty list stops. */
  track(ids: ElementId[]): void { this.#remember({ type: "track", ids }) }
  /** Lays styles over an element: every copy of it, or the one with a key from this frame. `{}` clears them. */
  preview(id: ElementId, styles: Record<string, StyleValue>, only: { key?: string } = {}): void { this.#post({ type: "preview", id, styles, ...only }) }
  /** `only` limits it to one copy, when the words are that copy's own: a row of a list, or a key from this frame. */
  previewText(id: ElementId, value: string | null, only: { item?: number; key?: string } = {}): void { this.#post({ type: "previewText", id, value, ...only }) }
  scroll(x: number, y: number, dx: number, dy: number): void { this.#post({ type: "scroll", x, y, dx, dy }) }
  navigate(path: string): void { this.#post({ type: "navigate", path }) }

  // ---------- Messages ---------- //

  readonly #greet = (): void => {
    this.#post({ type: "hello", frame: this.name })
    for (const command of this.#remembered.values()) this.#post(command)
  }

  #remember(command: Command): void {
    this.#remembered.set(command.type, command)
    this.#post(command)
  }

  /** Sent only to the preview's own address, so a frame that has gone elsewhere hears nothing. */
  #post(command: Command): void {
    if (!this.#iframe.src || this.#iframe.src === "about:blank") return
    this.#iframe.contentWindow?.postMessage({ splay: 1, ...command }, new URL(this.#iframe.src).origin)
  }

  #ask<T extends "hit" | "tree" | "inspected" | "snapshot" | "captured" | "caret">(question: Record<string, unknown>, wait = 5000): Promise<Extract<FromFrame, { type: T }>> {
    const req = ++this.#count
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#waiting.delete(req)
        reject(new Error(`${this.name} didn't answer.`))
      }, wait)
      this.#waiting.set(req, { resolve: resolve as (message: FromFrame) => void, reject, timer })
      this.#post({ ...question, req } as unknown as Command)
    })
  }

  #receive(event: MessageEvent): void {
    if (event.source !== this.#iframe.contentWindow || event.data?.splay !== 1) return
    const message = event.data as FromFrame
    if ("req" in message) {
      const waiting = this.#waiting.get(message.req)
      if (!waiting) return
      this.#waiting.delete(message.req)
      clearTimeout(waiting.timer)
      waiting.resolve(message)
      return
    }
    for (const handler of this.#handlers.get(message.type) ?? []) handler(message as never)
  }
}
