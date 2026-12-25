import { EVENTS_PROTOCOL, TOKEN_HEADER, type Api, type ServerEvent } from "@splay/protocol"
import WebSocket from "ws"

/** Talks to a running Splay the way the studio does. */
export class StudioClient {
  readonly base: string
  readonly token: string
  readonly events: ServerEvent[] = []
  private socket?: WebSocket
  private waiting: (() => void)[] = []

  /** `url` is what `splay` opens, token included. */
  constructor(url: string) {
    this.base = new URL(url).origin
    this.token = url.split("#token=")[1]!
  }

  async call<M extends keyof Api>(method: M, input: Api[M]["in"], headers: Record<string, string> = {}): Promise<Api[M]["out"]> {
    const response = await fetch(`${this.base}/api/${method}`, { method: "POST", headers: { "content-type": "application/json", origin: this.base, [TOKEN_HEADER]: this.token, ...headers }, body: JSON.stringify(input) })
    const body = (await response.json()) as Api[M]["out"] & { error?: { message: string; hint?: string } }
    if (body && typeof body === "object" && "error" in body && body.error) throw Object.assign(new Error(body.error.message), body.error, { status: response.status })
    return body
  }

  /** Starts collecting events. */
  async connect(): Promise<this> {
    const socket = new WebSocket(`${this.base.replace("http", "ws")}/events`, [EVENTS_PROTOCOL, this.token], { origin: this.base })
    this.socket = socket
    socket.on("message", (data) => {
      this.events.push(JSON.parse(String(data)) as ServerEvent)
      for (const wake of this.waiting.splice(0)) wake()
    })
    await new Promise<void>((done, fail) => socket.once("open", done).once("error", fail))
    return this
  }

  /** The first event, past or future, that passes the test. */
  async event<E extends ServerEvent>(matches: (event: ServerEvent) => event is E, patience?: number): Promise<E>
  async event(matches: (event: ServerEvent) => boolean, patience?: number): Promise<ServerEvent>
  async event(matches: (event: ServerEvent) => boolean, patience = 20_000): Promise<ServerEvent> {
    const deadline = Date.now() + patience
    for (;;) {
      const found = this.events.find(matches)
      if (found) return found
      const left = deadline - Date.now()
      if (left <= 0) throw new Error(`No such event. Seen: ${JSON.stringify(this.events).slice(-1500)}`)
      await new Promise<void>((done) => {
        const timer = setTimeout(done, left)
        this.waiting.push(() => (clearTimeout(timer), done()))
      })
    }
  }

  close(): void {
    this.socket?.terminate()
  }
}
