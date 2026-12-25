import WebSocket from "ws"

export interface BuildError { message: string; file?: string; line?: number }

/** Listens to Metro the way a page would, to know when a bundle has changed and when a save doesn't compile. */
export class HotWatcher {
  readonly #expo: { url: string; headers: Record<string, string> }
  readonly #onUpdate: (error: BuildError | null) => void
  #socket: WebSocket | undefined
  readonly #bundles = new Set<string>()

  constructor(expo: { url: string; headers: Record<string, string> }, onUpdate: (error: BuildError | null) => void) {
    this.#expo = expo
    this.#onUpdate = onUpdate
  }

  /** Follows a bundle from its current state. Call it once the bundle has been built. */
  watch(bundle: string): void {
    if (this.#bundles.has(bundle)) return
    this.#bundles.add(bundle)
    if (this.#socket?.readyState === WebSocket.OPEN) this.#register([bundle])
    else this.#connect()
  }

  close(): void {
    this.#socket?.removeAllListeners()
    this.#socket?.on("error", () => {})
    this.#socket?.close()
  }

  #connect(): void {
    if (this.#socket) return
    const socket = new WebSocket(`${this.#expo.url.replace("http", "ws")}/hot`, { headers: this.#expo.headers })
    this.#socket = socket
    socket.on("open", () => this.#register([...this.#bundles]))
    socket.on("error", () => {})
    socket.on("close", () => { this.#socket = undefined })
    socket.on("message", (data) => this.#read(String(data)))
  }

  #register(bundles: string[]): void {
    this.#socket?.send(JSON.stringify({ type: "register-entrypoints", entryPoints: bundles.map((bundle) => this.#expo.url + bundle) }))
  }

  /** Metro sends `update` with the changed modules, or `error` with the compiler's message. */
  #read(text: string): void {
    const message = JSON.parse(text) as { type: string; body?: { isInitialUpdate?: boolean; message?: string; type?: string; filename?: string; lineNumber?: number; errors?: { filename?: string; lineNumber?: number; description?: string }[] } }
    if (message.type === "update" && !message.body?.isInitialUpdate) this.#onUpdate(null)
    // Metro has let go of the bundle we follow. That says nothing about the app's code, so follow it afresh
    if (message.type === "error" && isLost(message.body?.message)) {
      this.#register([...this.#bundles])
      return this.#onUpdate(null)
    }
    if (message.type === "error") this.#onUpdate(readBuildError(message.body ?? {}))
  }
}

/** Whether Metro is saying that it no longer knows the code a client is following, rather than that the code is wrong. */
export const isLost = (message = ""): boolean => /^The (graph|revision) .* was not found\.?$/.test(message)

/** Metro's error body in Splay's words. */
export function readBuildError(body: { message?: string; filename?: string; lineNumber?: number; errors?: { filename?: string; lineNumber?: number; description?: string }[] }): BuildError {
  const first = body.errors?.[0]
  const file = body.filename || first?.filename
  const line = body.lineNumber || first?.lineNumber
  // eslint-disable-next-line no-control-regex
  const message = (body.message || first?.description || "The app doesn't compile.").replace(/\u001b\[[0-9;]*m/g, "")
  return { message, ...(file ? { file } : {}), ...(line ? { line } : {}) }
}
