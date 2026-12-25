import { randomBytes, timingSafeEqual } from "node:crypto"
import type { IncomingMessage } from "node:http"
import { EVENTS_PROTOCOL, TOKEN_HEADER } from "@splay/protocol"
import { SplayError } from "../errors.ts"

/**
 * Decides who may talk to Splay. The server can write source code, so a request must pass all three checks:
 *
 * - **Host** is ours, so a website can't reach us by pointing its own name at 127.0.0.1 (DNS rebinding).
 * - **Origin**, when a browser sends one, is the studio's, so no other page can, the previewed app included.
 * - **Token** is this launch's. It travels in the address's `#` part, which browsers never send anywhere, and is not a
 *   cookie, because cookies are shared between ports and the previewed app would then carry it.
 */
export class Gate {
  readonly token = randomBytes(32).toString("base64url")
  private readonly origins: Set<string>
  private hosts = new Set<string>()

  /** `extraOrigins` are for developing the studio itself on another port. */
  constructor(extraOrigins: string[] = []) {
    this.origins = new Set(extraOrigins)
  }

  /** Learns the port once the server has one. */
  bind(port: number): void {
    this.hosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`])
    for (const host of this.hosts) this.origins.add(`http://${host}`)
  }

  /** Checks that apply to every request, static files included. */
  checkHost(req: IncomingMessage): void {
    if (!this.hosts.has(req.headers.host ?? "")) throw new SplayError("Splay only answers on 127.0.0.1.", undefined, 403)
  }

  /** Checks a request that can do something. */
  checkCaller(req: IncomingMessage, token = req.headers[TOKEN_HEADER]): void {
    this.checkHost(req)
    const { origin } = req.headers
    if (origin !== undefined && !this.origins.has(origin)) throw new SplayError("Only the Splay studio can do that.", undefined, 403)
    if (typeof token !== "string" || !this.matches(token)) throw new SplayError("This tab isn't connected to Splay.", "Run `splay` again and use the tab it opens.", 401)
  }

  /** The same checks for a WebSocket, whose token arrives as the second subprotocol. */
  checkSocket(req: IncomingMessage): void {
    const [name, token] = (req.headers["sec-websocket-protocol"] ?? "").split(",").map((part) => part.trim())
    this.checkCaller(req, name === EVENTS_PROTOCOL ? token : undefined)
  }

  private matches(token: string): boolean {
    const given = Buffer.from(token)
    const expected = Buffer.from(this.token)
    return given.length === expected.length && timingSafeEqual(given, expected)
  }
}
