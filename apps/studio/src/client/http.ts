import { EVENTS_PROTOCOL, TOKEN_HEADER, type Api, type ServerEvent } from "@splay/protocol"

import { frameUrl } from "./address"
import { ApiError, Emitter, type Client, type Connection } from "./client"

const TOKEN_KEY = "splay.token"
const RETRY_MS = [500, 1000, 2000, 4000]

/** Takes the launch token out of the address so it is never copied, shared or bookmarked. */
const claimToken = (): string => {
  const fromHash = new URLSearchParams(location.hash.slice(1)).get("token")
  if (fromHash) {
    sessionStorage.setItem(TOKEN_KEY, fromHash)
    history.replaceState(null, "", location.pathname + location.search)
  }
  return fromHash ?? sessionStorage.getItem(TOKEN_KEY) ?? ""
}

/** Talks to the Splay server that opened this tab. */
export class HttpClient implements Client {
  private readonly events = new Emitter<ServerEvent>()
  private readonly connection = new Emitter<Connection>()
  private readonly token = claimToken()
  private state: Connection = "connecting"
  private attempts = 0

  constructor() { if (this.token) this.connect(); else this.state = "unauthorized" }

  async call<M extends keyof Api>(method: M, input: Api[M]["in"]): Promise<Api[M]["out"]> {
    let response: Response
    try {
      response = await fetch(`/api/${method}`, { method: "POST", headers: { "content-type": "application/json", [TOKEN_HEADER]: this.token }, body: JSON.stringify(input), /* An edit still arrives when the page is closed right after it */ keepalive: method === "edit.apply" })
    } catch {
      throw new ApiError("Splay isn't answering.", "Check the terminal you started it from.", 0)
    }
    if (response.status === 401) this.set("unauthorized")
    const body = await response.json().catch(() => null)
    if (!response.ok) throw new ApiError(body?.error?.message ?? "Something went wrong.", body?.error?.hint, response.status, body?.error?.code)
    return body as Api[M]["out"]
  }

  onEvent(fn: (event: ServerEvent) => void) { return this.events.on(fn) }
  onConnection(fn: (state: Connection) => void) { fn(this.state); return this.connection.on(fn) }

  /** Every frame gets its own origin, so one screen's storage and sign-in can't leak into another. */
  frameUrl(base: string, frame: string, path: string, options?: { over?: string }) { return frameUrl(base, frame, path, options) }

  private connect() {
    const socket = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/events`, [EVENTS_PROTOCOL, this.token])
    socket.onopen = () => { this.attempts = 0; this.set("open") }
    socket.onmessage = message => this.events.emit(JSON.parse(message.data as string) as ServerEvent)
    socket.onclose = () => {
      if (this.state === "unauthorized") return
      this.set("lost")
      setTimeout(() => this.connect(), RETRY_MS[Math.min(this.attempts++, RETRY_MS.length - 1)])
    }
  }

  private set(state: Connection) { if (state !== this.state) { this.state = state; this.connection.emit(state) } }
}
