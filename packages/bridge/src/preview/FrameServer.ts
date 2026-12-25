import fs from "node:fs"
import http from "node:http"
import net from "node:net"
import path from "node:path"
import { frameOf } from "../address.ts"
import { isFromHere } from "../local.ts"
import type { BundleStore } from "./BundleStore.ts"
import { freePort } from "./freePort.ts"
import { PreviewError } from "./PreviewError.ts"
import type { SeedStore } from "./SeedStore.ts"

export interface FrameServerOptions {
  /** The app's Expo. Its port is settled once it has started. */
  expo: { port: number; headers: Record<string, string> }
  /** Splay's built files. */
  assets: string
  bundles: BundleStore
  seed: SeedStore
  /** Folder with Skia's web engine, when the app uses Skia. */
  canvasKit: string | null
  /** Passed to every frame, beside what the server works out itself. */
  frameConfig: Record<string, unknown>
}

/**
 * The address the canvas loads screens from. It passes everything to the app's dev server except the page itself, which
 * gets Splay's runtime ahead of the app, and the bundle, which is kept between frames.
 */
export class FrameServer {
  readonly #server = http.createServer((request, response) => void this.#handle(request, response))
  readonly #sockets = new Set<net.Socket>()
  /** The page Expo serves, cut where the runtime goes, with the app's bundle path. */
  #page: { head: string; tail: string; bundle: string } | undefined
  #port = 0
  #options: FrameServerOptions | undefined
  #isOpen = false

  constructor() {
    this.#server.on("upgrade", (request, socket, head) => this.#tunnel(request, socket as net.Socket, head))
    this.#server.on("connection", (socket) => {
      this.#sockets.add(socket)
      socket.on("close", () => this.#sockets.delete(socket))
    })
  }

  /** The port it listens on. */
  get port(): number { return this.#port }

  /**
   * Starts listening, on this machine only, before there is anything to serve: a port that is only looked up can be someone
   * else's by the time the app is built. Without `exact`, a busy one moves on to the next.
   */
  async listen(from: number, exact: boolean): Promise<void> {
    for (let port = from; port < from + 200; port++) {
      // Another program can have the port under this machine's other address, where a browser looks first
      const free = await freePort(port)
      if (exact && free !== port) throw new PreviewError(`Port ${port} is already in use.`)
      port = free
      const isMine = await new Promise<boolean>((resolve, reject) => {
        const refused = (error: NodeJS.ErrnoException) => (error.code === "EADDRINUSE" || error.code === "EACCES" ? resolve(false) : reject(error))
        this.#server.once("error", refused)
        this.#server.listen(port, "127.0.0.1", () => { this.#server.off("error", refused); resolve(true) })
      })
      if (isMine) return void (this.#port = port)
      if (exact) throw new PreviewError(`Port ${port} is already in use.`)
    }
    throw new PreviewError("Splay couldn't find a free port.")
  }

  /** Says what to serve. Until `open`, every request is told to come back later. */
  serve(options: FrameServerOptions): void { this.#options = options }

  /** Lets frames in, once the app is ready. */
  open(): void { this.#isOpen = true }

  /** What is served. */
  get #serving(): FrameServerOptions {
    if (!this.#options) throw new Error("There is no app to serve yet.")
    return this.#options
  }

  async close(): Promise<void> {
    for (const socket of this.#sockets) socket.destroy()
    await new Promise<void>((resolve) => this.#server.close(() => resolve()))
  }

  /** Adds settings for frames that are only known once Expo has started. */
  addFrameConfig(config: Record<string, unknown>): void { Object.assign(this.#serving.frameConfig, config) }

  /** Reads Expo's page once, and returns the path of the app's bundle. */
  async loadPage(): Promise<string> {
    const { expo } = this.#serving
    const html = await fetch(`http://127.0.0.1:${expo.port}/`, { headers: { accept: "text/html", ...expo.headers } }).then((r) => r.text())
    const script = /<script[^>]*\ssrc="([^"]*\.bundle\?[^"]*)"[^>]*><\/script>/.exec(html)
    if (!script) throw new Error("Expo's page has no bundle in it.")
    const rest = html.replace(script[0], "")
    const at = rest.indexOf("<head>") + "<head>".length
    const url = new URL(script[1]!.replaceAll("&amp;", "&"), "http://localhost")
    this.#page = { head: rest.slice(0, at), tail: rest.slice(at), bundle: url.pathname + url.search }
    return this.#page.bundle
  }

  // ---------- Requests ---------- //

  async #handle(request: http.IncomingMessage, response: http.ServerResponse): Promise<void> {
    const url = request.url ?? "/"
    response.on("error", () => {})
    if (!isFromHere(request.headers, this.#port)) return void response.writeHead(403).end()
    if (!this.#isOpen) return void response.writeHead(503, { "retry-after": "2" }).end()
    try {
      if (url.startsWith("/__splay/")) return await this.#own(request, url, response)
      if (/^[^?]*\.bundle\?/.test(url)) return await this.#sendBundle(url, request, response)
      const wantsPage = request.method === "GET" && (request.headers["sec-fetch-dest"] === "iframe" || request.headers["sec-fetch-dest"] === "document" || /^text\/html/.test(request.headers.accept ?? ""))
      if (wantsPage && this.#page) return this.#sendPage(frameOf(request.headers.host ?? ""), response)
      this.#forward(request, response)
    } catch (error) {
      if (!response.headersSent) response.writeHead(502, { "content-type": "text/plain" })
      response.end(`Splay couldn't reach the app: ${(error as Error).message}`)
    }
  }

  /**
   * The app's page, with Splay's settings and runtime first. The runtime loads the bundle once storage is ready.
   * What is shared is asked for with `crossorigin`: Safari calls two names under localhost different sites, and only then
   * says which page is asking.
   */
  #sendPage(frame: string | null, response: http.ServerResponse): void {
    const { seed, bundles, frameConfig } = this.#serving
    const { head, tail, bundle } = this.#page!
    const shared = `http://app.localhost:${this.#port}`
    const config = { ...frameConfig, frame, seed: seed.version, version: bundles.version, bundle: shared + bundle, shared }
    response.writeHead(200, {
      "content-type": "text/html; charset=utf-8", "cache-control": "no-store",
      // Only a page on this machine may show the app
      "content-security-policy": "frame-ancestors http://localhost:* http://*.localhost:* http://127.0.0.1:*",
    })
    response.end(`${head}<script>window.__SPLAY__=${JSON.stringify(config).replaceAll("<", "\\u003c")}</script><script src="${shared}/__splay/frame.js" crossorigin></script>${tail}`)
  }

  /** The bundle, from the store. The browser keeps its copy, and its compiled code, while the tag matches. */
  async #sendBundle(url: string, request: http.IncomingMessage, response: http.ServerResponse): Promise<void> {
    const bundle = await this.#serving.bundles.get(url)
    const headers = { "content-type": bundle.type, etag: bundle.etag, "cache-control": "no-cache", ...this.#cors(request) }
    if (bundle.status === 200 && request.headers["if-none-match"] === bundle.etag) return void response.writeHead(304, headers).end()
    response.writeHead(bundle.status, { ...headers, "content-length": bundle.body.length })
    response.end(bundle.body)
  }

  /** Splay's own files and the project's seeded storage. */
  async #own(request: http.IncomingMessage, url: string, response: http.ServerResponse): Promise<void> {
    if (url === "/__splay/frame.js") {
      response.writeHead(200, { "content-type": "text/javascript", "cache-control": "no-cache", ...this.#cors(request) })
      return void response.end(fs.readFileSync(path.join(this.#serving.assets, "frame.js")))
    }
    const kit = /^\/__splay\/(canvaskit\.(?:js|wasm))$/.exec(url)
    if (kit && this.#serving.canvasKit) {
      response.writeHead(200, { "content-type": kit[1]!.endsWith("js") ? "text/javascript" : "application/wasm", "cache-control": "max-age=86400", ...this.#cors(request) })
      return void fs.createReadStream(path.join(this.#serving.canvasKit, kit[1]!)).pipe(response)
    }
    if (url.startsWith("/__splay/version")) {
      // With `after`, the answer comes when there is a newer version
      const { bundles } = this.#serving
      const after = Number(new URL(url, "http://localhost").searchParams.get("after") ?? 0)
      const giveUp = bundles.onceAfter(after, () => response.writeHead(200, { "content-type": "text/plain", "cache-control": "no-store" }).end(String(bundles.version)))
      return void response.on("close", giveUp)
    }
    if (url.startsWith("/__splay/seed")) {
      response.writeHead(200, { "content-type": "application/json", "cache-control": "no-cache", ...this.#cors(request) })
      return void response.end(this.#serving.seed.text)
    }
    response.writeHead(404).end()
  }

  /** Lets a preview's own frames, and nobody else, read what they share. */
  #cors(request: http.IncomingMessage): Record<string, string> {
    const origin = request.headers.origin
    if (!origin || !/^http:\/\/([\w-]+\.)*localhost:\d+$/.test(origin) || new URL(origin).port !== String(this.#port)) return {}
    return { "access-control-allow-origin": origin, vary: "origin" }
  }

  /** Everything else goes to Expo as if the page were on its own address. */
  #forward(request: http.IncomingMessage, response: http.ServerResponse): void {
    const upstream = http.request({ host: "127.0.0.1", port: this.#serving.expo.port, method: request.method, path: request.url, headers: this.#asLocal(request.headers) }, (answer) => {
      response.writeHead(answer.statusCode ?? 502, { ...answer.headers, ...this.#cors(request) })
      answer.pipe(response)
    })
    upstream.on("error", () => {
      if (!response.headersSent) response.writeHead(502)
      response.end()
    })
    request.pipe(upstream)
  }

  /** Joins a WebSocket (live updates) straight to Expo's. */
  #tunnel(request: http.IncomingMessage, socket: net.Socket, head: Buffer): void {
    if (!isFromHere(request.headers, this.#port)) return void socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n")
    if (!this.#isOpen) return void socket.end("HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n")
    const upstream = net.connect(this.#serving.expo.port, "127.0.0.1", () => {
      const headers = Object.entries(this.#asLocal(request.headers)).flatMap(([name, value]) => (Array.isArray(value) ? value : [value]).map((item) => `${name}: ${item}`))
      upstream.write(`${request.method} ${request.url} HTTP/1.1\r\n${headers.join("\r\n")}\r\n\r\n`)
      upstream.write(head)
      socket.pipe(upstream).pipe(socket)
    })
    for (const [one, other] of [[socket, upstream], [upstream, socket]] as const) {
      one.on("error", () => other.destroy())
      one.on("close", () => other.destroy())
    }
  }

  /** Headers with Expo's own address, so its origin check passes, and the name of this run, so no other Expo answers. */
  #asLocal(headers: http.IncomingHttpHeaders): http.IncomingHttpHeaders {
    const { origin, referer, ...rest } = headers
    const { expo } = this.#serving
    const host = `127.0.0.1:${expo.port}`
    return { ...rest, ...expo.headers, host, ...(origin ? { origin: `http://${host}` } : {}) }
  }
}
