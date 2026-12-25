import http from "node:http"
import { fileURLToPath } from "node:url"
import { build } from "esbuild"
import { chromium, type Browser, type Frame as PageFrame, type Page } from "playwright"
import type { ComputedStyle, LiveNode, LiveTree, Rect } from "@splay/protocol"
import { frameUrl } from "../../src/address.ts"
import type { FrameClient, FrameEvent } from "../../src/client/index.ts"

type EventOf<T extends FrameEvent["type"]> = Extract<FrameEvent, { type: T }>
type Method = Exclude<keyof FrameClient, "name" | "on" | "dispose">

/** A stand-in for the studio: a real page in a real browser that holds frames through `FrameClient`. */
export class Canvas {
  readonly page: Page
  readonly browser: Browser
  readonly #server: http.Server

  private constructor(page: Page, browser: Browser, server: http.Server) {
    this.page = page
    this.browser = browser
    this.#server = server
  }

  static async open(options: { width?: number; height?: number; scale?: number; html?: string; args?: string[] } = {}): Promise<Canvas> {
    // The client, bundled as the studio would, on a page of its own address
    const client = await build({ entryPoints: [fileURLToPath(new URL("../../src/client/index.ts", import.meta.url))], bundle: true, format: "iife", globalName: "Splay", write: false })
    const script = client.outputFiles[0]!.text.replaceAll("</script", "<\\/script")
    const server = http.createServer((_, response) => {
      response.setHeader("content-type", "text/html")
      response.end(`<!doctype html><body style="margin:0;background:#ddd;overflow:hidden"><div id="world" style="position:absolute;transform-origin:0 0"></div><script>${script};window.frames_={}</script>${options.html ?? ""}</body>`)
    })
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
    const browser = await chromium.launch({ args: options.args ?? [] })
    const page = await browser.newPage({ viewport: { width: options.width ?? 393, height: options.height ?? 852 }, deviceScaleFactor: options.scale ?? 1 })
    await page.goto(`http://localhost:${(server.address() as { port: number }).port}/`)
    return new Canvas(page, browser, server)
  }

  /** Adds a frame and waits until its app has drawn. */
  async add(base: string, name: string, path: string, options: { over?: string; x?: number; y?: number } = {}): Promise<Screen> {
    const { over, x = 0, y = 0 } = options
    const url = frameUrl(base, name, path, over ? { over } : {})
    await this.page.evaluate(([name, url, x, y]) => {
      const scope = window as unknown as { Splay: { FrameClient: new (iframe: HTMLIFrameElement, name: string) => FrameClient }; frames_: Record<string, { client: FrameClient; events: FrameEvent[]; iframe: HTMLIFrameElement }> }
      const iframe = document.createElement("iframe")
      iframe.name = name
      iframe.style.cssText = `position:absolute;border:0;width:393px;height:852px;left:${x}px;top:${y}px`
      document.getElementById("world")!.append(iframe)
      const client = new scope.Splay.FrameClient(iframe, name)
      const events: FrameEvent[] = []
      for (const type of ["ready", "updated", "path", "error", "rects", "nativeOnly", "key", "pinch", "blank"] as const) client.on(type, (event) => events.push(event))
      scope.frames_[name] = { client, events, iframe }
      iframe.src = url
    }, [name, url, x, y] as const)
    const screen = new Screen(this.page, name)
    await screen.next("ready")
    return screen
  }

  async close(): Promise<void> {
    await this.browser.close()
    this.#server.close()
  }
}

/** One frame on the canvas, asked through the studio's own client. */
export class Screen {
  readonly name: string
  readonly #page: Page

  constructor(page: Page, name: string) {
    this.#page = page
    this.name = name
  }

  /** Makes the frame the size of another device, as the studio does. */
  resize(width: number, height: number): Promise<void> {
    return this.#page.locator(`iframe[name="${this.name}"]`).evaluate((frame, [width, height]) => void Object.assign((frame as HTMLElement).style, { width: `${width}px`, height: `${height}px` }), [width, height])
  }

  /** The app's page, to check what a person would see in it. */
  get app(): PageFrame { return this.#page.frame({ name: this.name })! }

  #call<T>(method: Method, ...args: unknown[]): Promise<T> {
    return this.#page.evaluate(([name, method, args]) => (window as any).frames_[name].client[method](...args), [this.name, method, args] as const) as Promise<T>
  }

  hitTest(x: number, y: number): Promise<LiveNode[]> { return this.#call("hitTest", x, y) }
  tree(): Promise<LiveTree | null> { return this.#call("tree") }
  inspect(key: string): Promise<ComputedStyle> { return this.#call("inspect", key) }
  caret(key: string, start: number, end?: number): Promise<Rect[]> { return this.#call("caret", key, start, end) }
  snapshot(scale?: number): Promise<string | null> { return this.#call("snapshot", scale) }
  capture(): Promise<unknown> { return this.#call("capture") }
  setMode(mode: "design" | "use"): Promise<void> { return this.#call("setMode", mode) }
  setScheme(scheme: "light" | "dark"): Promise<void> { return this.#call("setScheme", scheme) }
  track(ids: string[]): Promise<void> { return this.#call("track", ids) }
  preview(id: string, styles: object, only?: { key?: string }): Promise<void> { return this.#call("preview", id, styles, only ?? {}) }
  previewText(id: string, value: string | null, only?: { item?: number; key?: string }): Promise<void> { return this.#call("previewText", id, value, only ?? {}) }
  scroll(x: number, y: number, dx: number, dy: number): Promise<void> { return this.#call("scroll", x, y, dx, dy) }
  navigate(path: string): Promise<void> { return this.#call("navigate", path) }

  /** Every node of the live tree, parents first. */
  async nodes(): Promise<LiveNode[]> {
    const flat = ({ node, children }: LiveTree): LiveNode[] => [node, ...children.flatMap(flat)]
    const root = await this.tree()
    return root ? flat(root) : []
  }

  /**
   * Anything drawn on the page that the app's source didn't put there: Expo's buttons, banners and error screens. An
   * app's own elements always have a stamped element above them.
   */
  strangers(): Promise<string[]> {
    return this.app.evaluate(() => {
      const isStamped = (element: Element) => {
        const key = Object.keys(element).find((name) => name.startsWith("__reactFiber$"))
        for (let fiber = key ? (element as any)[key] : null; fiber; fiber = fiber.return) if (fiber.memoizedProps?.["data-splay"]) return true
        return false
      }
      const draws = (element: Element) => {
        const { backgroundColor, backgroundImage } = getComputedStyle(element)
        return element.tagName === "svg" || element.tagName === "IMG" || element.tagName === "IFRAME" || [...element.childNodes].some((node) => node.nodeType === 3 && node.textContent!.trim()) || !/^(transparent|rgba\(.*, 0\))$/.test(backgroundColor) || backgroundImage !== "none"
      }
      return [...document.body.querySelectorAll("*")]
        .filter((element) => !/^(SCRIPT|STYLE|NOSCRIPT)$/.test(element.tagName) && element.getBoundingClientRect().width > 0 && draws(element) && !isStamped(element) && !element.closest("svg svg, svg > *"))
        .map((element) => element.outerHTML.slice(0, 160))
    })
  }

  /** What the frame has sent so far, of one type. */
  events<T extends FrameEvent["type"]>(type: T): Promise<EventOf<T>[]> {
    return this.#page.evaluate(([name, type]) => (window as any).frames_[name].events.filter((event: FrameEvent) => event.type === type), [this.name, type] as const) as Promise<EventOf<T>[]>
  }

  /** Waits for the frame to have sent at least `count` messages of a type, and returns the last. */
  async next<T extends FrameEvent["type"]>(type: T, count = 1, timeout = 20_000): Promise<EventOf<T>> {
    await this.#page.waitForFunction(([name, type, count]) => (window as any).frames_[name].events.filter((event: FrameEvent) => event.type === type).length >= count, [this.name, type, count] as const, { timeout, polling: 30 })
    return (await this.events(type)).at(-1)!
  }
}
