import type { FromFrame, LiveNode, LiveTree, ToFrame } from "@splay/protocol"

import type { MockEngine } from "./engine"
import { applyStyles, Renderer, type Meta } from "./render"

/** Lives inside each sample screen and speaks the same messages as the real bridge. */
class MockBridge {
  private readonly engine = (window.parent as unknown as { __splayMock: MockEngine }).__splayMock
  private path = location.pathname.replace(/^\/preview/, "") || "/"
  private readonly trail: string[] = []
  private scheme: "light" | "dark" = "light"
  private mode: "design" | "use" = "design"
  private nodes: Renderer["nodes"] = new Map()
  private tracked: string[] = []
  private previews = new Map<string, Record<string, string | number | null>>()
  private words = new Map<string, string>()

  start() {
    this.draw()
    const redraw = () => { this.previews.clear(); this.words.clear(); this.draw(); this.send({ splay: 1, type: "updated" }); this.report() }
    const stop = this.engine.onChange(() => (new URLSearchParams(parent.location.search).has("late") ? void setTimeout(redraw, 1500) : redraw()))
    addEventListener("message", e => { if (e.source === window.parent && (e.data as ToFrame)?.splay === 1) this.receive(e.data as ToFrame) })
    // A frame taken off the page fires pagehide; one that kept listening would answer from a window that's gone.
    addEventListener("pagehide", stop)
    addEventListener("resize", () => this.report())
    addEventListener("scroll", () => this.report(), true)
    addEventListener("click", e => this.follow(e))
    addEventListener("keydown", e => { if (this.mode === "use" && (e.key === "Escape" || e.metaKey || e.ctrlKey)) this.send({ splay: 1, type: "key", key: e.key, meta: e.metaKey, ctrl: e.ctrlKey, shift: e.shiftKey, alt: e.altKey }) })
    addEventListener("wheel", e => { if (e.ctrlKey) { e.preventDefault(); this.send({ splay: 1, type: "pinch", x: e.clientX, y: e.clientY, delta: e.deltaY }) } }, { passive: false })
  }

  private draw() {
    const scrolled = [...this.nodes.values()].filter(n => n.el.scrollTop).map(n => [n.meta.key, n.el.scrollTop] as const)
    const renderer = new Renderer(document, this.engine.model, this.scheme, this.path)
    document.body.replaceChildren(renderer.screen())
    this.nodes = this.waits ? new Map() : renderer.nodes
    if (this.waits) document.body.firstElementChild!.replaceChildren()
    for (const [key, top] of scrolled) { const n = this.nodes.get(key); if (n) n.el.scrollTop = top }
    for (const { el, meta } of this.nodes.values()) {
      const styles = { ...this.previews.get(bare(meta.id)), ...this.previews.get(`${bare(meta.id)} ${meta.key}`) }, text = this.words.get(bare(meta.id))
      if (Object.keys(styles).length) applyStyles(el, styles)
      if (text !== undefined) el.textContent = text
    }
  }

  private receive(m: ToFrame) {
    switch (m.type) {
      case "hello": if (this.waits) setTimeout(() => this.send({ splay: 1, type: "blank", blank: true }), 900); setTimeout(() => this.send({ splay: 1, type: "ready", frame: m.frame, path: this.path, background: getComputedStyle(document.body.firstElementChild!).backgroundColor }), 60 + Math.random() * 420); break
      case "mode": this.mode = m.mode; break
      case "hitTest": this.send({ splay: 1, type: "hit", req: m.req, stack: this.under(m.x, m.y) }); break
      case "tree": this.send({ splay: 1, type: "tree", req: m.req, root: this.tree(document.body.firstElementChild as HTMLElement) }); break
      case "track": this.tracked = m.ids.map(bare); this.report(); break
      case "inspect": { const el = this.nodes.get(m.key)?.el, c = el && getComputedStyle(el); this.send({ splay: 1, type: "inspected", req: m.req, computed: c ? { paints: paints(el, c), width: el.offsetWidth, height: el.offsetHeight, color: c.color, backgroundColor: c.backgroundColor, fontSize: parseFloat(c.fontSize), padding: parseFloat(c.paddingTop), fontFamily: c.fontFamily, fontWeight: c.fontWeight, lineHeight: c.lineHeight, letterSpacing: c.letterSpacing, textAlign: c.textAlign } : {} }); break }
      case "preview": { const what = m.key ? `${bare(m.id)} ${m.key}` : bare(m.id); if (Object.keys(m.styles).length) this.previews.set(what, m.styles); else this.previews.delete(what) } this.draw(); this.report(); break
      case "previewText": if (m.value === null) this.words.delete(bare(m.id)); else this.words.set(bare(m.id), m.value); this.draw(); this.report(); break
      case "caret": {
        const text = this.nodes.get(m.key)?.el.firstChild, range = document.createRange(), size = text?.textContent?.length ?? 0
        if (text) { range.setStart(text, Math.min(m.start, size)); range.setEnd(text, Math.min(m.end, size)) }
        this.send({ splay: 1, type: "caret", req: m.req, rects: text ? [...range.getClientRects()].map(({ x, y, width, height }) => ({ x, y, width, height })) : [] }); break
      }
      case "scheme": this.scheme = m.scheme; this.draw(); this.report(); break
      case "scroll": { let el = document.elementFromPoint(m.x, m.y) as HTMLElement | null; while (el && !(el.scrollHeight > el.clientHeight + 1 && getComputedStyle(el).overflowY === "auto")) el = el.parentElement; el?.scrollBy(m.dx, m.dy); break }
      case "navigate": this.go(m.path); break
      case "snapshot": this.send({ splay: 1, type: "snapshot", req: m.req, image: null })
    }
  }

  /** `?blank` in the studio's address: Spot waits for the screen that opens it, and draws nothing until then. `?blank=all`: every screen does. */
  private get waits() { return new URLSearchParams(parent.location.search).has("blank") && (new URLSearchParams(parent.location.search).get("blank") === "all" || /^\/spot\/[^/]+$/.test(this.path)) && !this.trail.length }

  private follow(e: MouseEvent) {
    const to = (e.target as Element).closest<HTMLElement>("[data-href]")?.dataset.href
    if (this.mode !== "use" || !to) return
    if (to === "back") { const last = this.trail.pop(); if (last) this.go(last, false) } else this.go(to)
  }

  private go(path: string, remember = true) {
    if (remember && path !== this.path) this.trail.push(this.path)
    this.path = path
    this.nodes = new Map()
    this.draw()
    this.send({ splay: 1, type: "path", path })
    this.send({ splay: 1, type: "updated" })
  }

  /** An element, after any components it is the first box of. The real bridge reports those as elements too. */
  private lives({ el, meta }: { el: HTMLElement; meta: Meta }, above: Meta["owners"] = []): LiveNode[] {
    const own = this.live(el, meta)
    return [...meta.owners.slice(above.length).map((o, i) => ({ ...own, key: `${meta.key}^${i}`, id: o.id, name: o.name, owners: meta.owners.slice(0, above.length + i), text: undefined })), own]
  }

  private live(el: HTMLElement, meta: Meta): LiveNode {
    const { x, y, width, height } = el.getBoundingClientRect()
    return { key: meta.key, id: meta.id, owners: meta.owners, name: meta.name, rect: { x, y, width, height }, radius: parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0, text: meta.text }
  }

  private under(x: number, y: number): LiveNode[] {
    const found: { el: HTMLElement; meta: Meta }[] = []
    for (let el = document.elementFromPoint(x, y) as HTMLElement | null; el; el = el.parentElement) { const n = el.dataset?.key && this.nodes.get(el.dataset.key); if (n) found.unshift(n) }
    return found.flatMap((n, i) => this.lives(n, found[i - 1]?.meta.owners))
  }

  private tree(el: HTMLElement, above: Meta["owners"] = []): LiveTree | null {
    const n = this.nodes.get(el.dataset.key ?? ""), children = [...el.children].filter((c): c is HTMLElement => c instanceof HTMLElement).flatMap(c => this.tree(c, n?.meta.owners) ?? [])
    if (n) return this.lives(n, above).reduceRight<LiveTree | null>((inner, node) => ({ node, children: inner ? [inner] : children }), null)
    const { width, height } = el.getBoundingClientRect()
    return el === document.body.firstElementChild ? { node: { key: "root", id: "", owners: [], name: "Screen", rect: { x: 0, y: 0, width, height } }, children } : null
  }

  private report() { if (this.tracked.length) this.send({ splay: 1, type: "rects", nodes: [...this.nodes.values()].flatMap(n => this.lives(n)).filter(n => this.tracked.includes(bare(n.id))) }) }
  private send(m: FromFrame) { window.parent.postMessage(m, "*") }
}

/** The colours an element puts on screen itself, as the real bridge lists them. */
const paints = (el: HTMLElement, c: CSSStyleDeclaration) => {
  const words = [...el.childNodes].some(n => n.nodeType === Node.TEXT_NODE && n.textContent?.trim()), icon = [...el.children].filter(x => x instanceof SVGElement).flatMap(x => [x, ...x.querySelectorAll("*")]).flatMap(x => { const s = getComputedStyle(x); return [s.fill, s.stroke] })
  return [...new Set([c.backgroundColor, ...(words ? [c.color] : []), ...(parseFloat(c.borderTopWidth) ? [c.borderTopColor] : []), ...icon].filter(x => x !== "none" && !/, 0\)$/.test(x)).map(x => x.replaceAll(" ", "")))].join(" ")
}

const bare = (id: string) => id.split("@")[0]!

new MockBridge().start()
