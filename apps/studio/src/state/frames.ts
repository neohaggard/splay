import type { ComputedStyle, ElementId, FromFrame, LiveNode, LiveTree, Rect, StyleValue, ToFrame } from "@splay/protocol"

type Reply = { hit: LiveNode[]; tree: LiveTree | null; inspected: ComputedStyle; snapshot: string | null; captured: unknown; caret: Rect[] }
type Bare<T> = T extends unknown ? Omit<T, "splay"> : never
type Push = Exclude<FromFrame, { req: number }>

const HELLO_EVERY_MS = 250, ECHO_MS = 1500
const REPLY_WITHIN_MS = 1500

/** One live screen on the canvas: sends it messages, matches replies to requests, and passes on what it says by itself. */
export class FrameLink {
  private element: HTMLIFrameElement | null = null
  private origin = "*"
  private requests = 0
  private readonly pending = new Map<number, (value: never) => void>()
  private hello = 0
  private readyAt = 0
  ready = false

  constructor(readonly id: string, private readonly onPush: (id: string, message: Push) => void) {}

  /** Starts greeting the page until its bridge answers; bundles can take a while on first load. */
  attach(element: HTMLIFrameElement, url: string) {
    this.element = element
    this.origin = new URL(url, location.href).origin
    this.ready = false
    clearInterval(this.hello)
    this.hello = window.setInterval(() => this.send({ type: "hello", frame: this.id }), HELLO_EVERY_MS)
  }

  /** Loads the screen again from the start, with whatever saved state the preview now hands out. */
  reload() { const el = this.element; if (el) { this.attach(el, el.src); el.src = el.src } }

  detach() { clearInterval(this.hello); this.element = null; this.ready = false }

  owns(source: MessageEventSource | null) { return !!source && source === this.element?.contentWindow }

  receive(message: FromFrame) {
    if ("req" in message) {
      const resolve = this.pending.get(message.req)
      this.pending.delete(message.req)
      resolve?.((message.type === "hit" ? message.stack : message.type === "tree" ? message.root : message.type === "inspected" ? message.computed : message.type === "captured" ? message.state : message.type === "caret" ? message.rects : message.image) as never)
      return
    }
    if (message.type === "ready") {
      // Every hello gets an answer, so the first few come together. A later one means the page reloaded itself.
      if (this.ready && performance.now() - this.readyAt < ECHO_MS) return
      this.ready = true
      this.readyAt = performance.now()
      clearInterval(this.hello)
    }
    this.onPush(this.id, message)
  }

  send(message: Bare<ToFrame>) {
    try { this.element?.contentWindow?.postMessage({ splay: 1, ...message }, this.origin) } catch { /* The page is still about:blank; the next hello reaches it. */ }
  }

  private request<K extends keyof Reply>(message: Bare<ToFrame>, fallback: Reply[K], within = REPLY_WITHIN_MS): Promise<Reply[K]> {
    if (!this.ready) return Promise.resolve(fallback)
    const req = ++this.requests
    return new Promise(resolve => {
      const late = setTimeout(() => { this.pending.delete(req); resolve(fallback) }, within)
      this.pending.set(req, value => { clearTimeout(late); resolve(value) })
      this.send({ ...message, req } as Bare<ToFrame>)
    })
  }

  hitTest(x: number, y: number) { return this.request<"hit">({ type: "hitTest", req: 0, x, y }, []) }
  tree() { return this.request<"tree">({ type: "tree", req: 0 }, null) }
  inspect(key: string) { return this.request<"inspected">({ type: "inspect", req: 0, key }, {}) }
  caret(key: string, start: number, end: number) { return this.request<"caret">({ type: "caret", req: 0, key, start, end }, []) }
  /** Everything the app has saved here. Opaque on purpose: it can hold a session. */
  capture() { return this.request<"captured">({ type: "capture", req: 0 }, null, 15_000) }
  snapshot() { return this.request<"snapshot">({ type: "snapshot", req: 0 }, null) }
  track(ids: ElementId[]) { this.send({ type: "track", ids }) }
  preview(id: ElementId, styles: Record<string, StyleValue>, key?: string) { this.send({ type: "preview", id, styles, ...(key && { key }) }) }
}

/** Every live screen, by board id. */
class FrameRegistry {
  private readonly links = new Map<string, FrameLink>()
  onPush: (id: string, message: Push) => void = () => {}

  constructor() {
    addEventListener("message", event => {
      const message = event.data as FromFrame | undefined
      if (message?.splay !== 1) return
      for (const link of this.links.values()) if (link.owns(event.source)) return link.receive(message)
    })
  }

  open(id: string) { let link = this.links.get(id); if (!link) this.links.set(id, (link = new FrameLink(id, (i, m) => this.onPush(i, m)))); return link }
  get(id?: string) { return id ? this.links.get(id) : undefined }
  reload(id: string) { this.links.get(id)?.reload() }
  close(id: string) { this.links.get(id)?.detach(); this.links.delete(id) }
  closeAll() { for (const id of [...this.links.keys()]) this.close(id) }
  get all() { return [...this.links.values()].filter(l => l.ready) }
}

export const frames = new FrameRegistry()
export type { Push }
