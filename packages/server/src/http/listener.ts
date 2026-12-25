import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http"
import type { AddressInfo } from "node:net"
import { EVENTS_PROTOCOL, type ServerEvent } from "@splay/protocol"
import { WebSocketServer, type WebSocket } from "ws"
import { explain, SplayError } from "../errors.ts"
import type { Gate } from "./gate.ts"
import type { StudioFiles } from "./studio.ts"

/** The largest request body accepted. Only a captured app state, which can hold a whole database, is ever large. */
const MAX_BODY = 64 * 1024 * 1024

/** What answers the API. */
export interface Methods {
  call(method: string, input: unknown): Promise<unknown>
  /** What a newly connected studio needs to know. */
  greeting(): ServerEvent[]
}

/** The network side of Splay: one local port with the studio, `/api` and `/events`, all behind the gate. */
export class Listener {
  private readonly server: Server
  private readonly sockets = new WebSocketServer({ noServer: true, maxPayload: 1024, handleProtocols: () => EVENTS_PROTOCOL })

  constructor(private readonly gate: Gate, private readonly studio: StudioFiles, private readonly methods: Methods) {
    this.server = createServer((req, res) => void this.handle(req, res))
    this.server.on("upgrade", (req, socket, head) => {
      // A dropped connection during the handshake is not our problem
      socket.on("error", () => {})
      try {
        if (req.url !== "/events") throw new SplayError("Not found", undefined, 404)
        this.gate.checkSocket(req)
        this.sockets.handleUpgrade(req, socket, head, (client) => this.greet(client))
      } catch (error) {
        const status = error instanceof SplayError ? error.status : 500
        socket.end(`HTTP/1.1 ${status} Refused\r\nconnection: close\r\ncontent-length: 0\r\n\r\n`)
      }
    })
  }

  /** Listens on 127.0.0.1 only. A busy port moves to the next free one, unless the user asked for that exact port. */
  async listen(port: number, exact: boolean): Promise<number> {
    for (let candidate = port; candidate < port + 20; candidate++) {
      if (await this.tryPort(candidate)) {
        const bound = (this.server.address() as AddressInfo).port
        this.gate.bind(bound)
        return bound
      }
      if (exact) throw new SplayError(`Port ${port} is already in use.`, `Try another one, for example \`splay --port ${port + 1}\`, or leave --port out and Splay picks a free one.`)
    }
    throw new SplayError(`Ports ${port} to ${port + 19} are all in use.`, "Close something, or pick a port with `splay --port 4700`.")
  }

  /** Sends an event to every open studio. */
  broadcast(event: ServerEvent): void {
    const text = JSON.stringify(event)
    for (const client of this.sockets.clients) if (client.readyState === client.OPEN) client.send(text)
  }

  async close(): Promise<void> {
    for (const client of this.sockets.clients) client.terminate()
    const closed = new Promise<void>((done) => this.server.close(() => done()))
    this.server.closeAllConnections()
    await closed
  }

  private tryPort(port: number): Promise<boolean> {
    return new Promise((done, fail) => {
      const refused = (error: NodeJS.ErrnoException) => (error.code === "EADDRINUSE" || error.code === "EACCES" ? done(false) : fail(error))
      this.server.once("error", refused)
      this.server.listen(port, "127.0.0.1", () => {
        this.server.off("error", refused)
        done(true)
      })
    })
  }

  private greet(client: WebSocket): void {
    client.on("error", () => {})
    for (const event of this.methods.greeting()) client.send(JSON.stringify(event))
  }

  /** Routes one request and turns anything thrown into `{ error: { message, hint, code } }`. */
  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    try {
      this.gate.checkHost(req)
      const url = req.url ?? "/"

      // The API: JSON in, JSON out, never readable by another page
      if (url.startsWith("/api/")) {
        this.gate.checkCaller(req)
        if (req.method !== "POST" || !req.headers["content-type"]?.startsWith("application/json")) throw new SplayError("Send a POST with a JSON body.", undefined, 405)
        const output = await this.methods.call(url.slice("/api/".length), await this.body(req))
        return this.json(res, 200, output)
      }

      // Everything else is the studio itself
      if (req.method !== "GET" && req.method !== "HEAD") throw new SplayError("Not found", undefined, 404)
      this.studio.serve(url, res)
    } catch (error) {
      const { status, message, hint, code } = explain(error)
      this.json(res, status, { error: { message, hint, code } })
    }
  }

  private json(res: ServerResponse, status: number, value: unknown): void {
    if (res.headersSent || res.destroyed) return
    res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff" }).end(JSON.stringify(value === undefined ? {} : value))
  }

  private async body(req: IncomingMessage): Promise<unknown> {
    const chunks: Buffer[] = []
    let size = 0
    for await (const chunk of req as AsyncIterable<Buffer>) {
      if ((size += chunk.length) > MAX_BODY) throw new SplayError("That request is too large.", undefined, 413)
      chunks.push(chunk)
    }
    try {
      return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}")
    } catch {
      throw new SplayError("That request isn't valid JSON.")
    }
  }
}
