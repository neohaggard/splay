import { config } from "./config.ts"

type Report = (error: { message: string; file?: string; line?: number }) => void

/** The first line, without the terminal's colours. */
// eslint-disable-next-line no-control-regex
const plain = (message: string) => (message.split("\n")[0] ?? "").replace(/\u001b\[[0-9;]*m/g, "").trim()

/** Finds what goes wrong in the app and says where, in the app's own files. */
export class Errors {
  readonly #report: Report
  /** Messages reported lately, because React and the browser often both announce the same error. */
  readonly #recent = new Map<string, number>()

  /** What the compiler said about the latest save, when it had something to say. */
  #build = ""

  constructor(report: Report) {
    this.#report = report
    window.addEventListener("error", (event) => { if (event.error || event.message) void this.#handle(event.error ?? event.message) })
    window.addEventListener("unhandledrejection", (event) => void this.#handle(event.reason))

    // An error boundary catches the error and React logs it
    const log = console.error.bind(console)
    console.error = (...args: unknown[]) => {
      log(...args)
      const error = args.find((arg) => arg instanceof Error)
      if (error) void this.#handle(error)
    }
  }

  /** Reports a message that already names its file, such as one from the compiler. */
  send(message: string, file?: string, line?: number): void {
    const now = performance.now()
    const before = this.#recent.get(message)
    this.#recent.set(message, now)
    if (before !== undefined && now - before < 1000) return
    this.#report({ message: message.slice(0, 2000), ...(file ? { file: this.#shorten(file) } : {}), ...(line ? { line } : {}) })
  }

  /**
   * Notes why a save didn't compile. Expo throws it in every page, but this screen still runs the code from before, so
   * it isn't this screen's error. The studio hears it once, from the server.
   */
  expectBuildError(message: string): void { this.#build = plain(message) }

  async #handle(error: unknown): Promise<void> {
    const message = error instanceof Error ? error.message : String(error)
    if (this.#build && plain(message).includes(this.#build)) return
    const at = error instanceof Error ? await this.#locate(error) : null
    this.send(message, at?.file, at?.line)
  }

  /** Asks Metro which source line each step of the stack came from, and picks the first in the app's own code. */
  async #locate(error: Error): Promise<{ file: string; line: number } | null> {
    const stack = (error.stack ?? "").split("\n").flatMap((line) => {
      const parts = /(?:at )?(?:(.+?)[ @])?\(?(https?:\/\/.+?):(\d+):(\d+)\)?$/.exec(line.trim())
      return parts ? [{ methodName: parts[1] ?? "", file: parts[2]!, lineNumber: Number(parts[3]), column: Number(parts[4]) }] : []
    })
    if (!stack.length) return null
    try {
      const answer = await fetch("/symbolicate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ stack: stack.slice(0, 30) }) })
      const { stack: found } = (await answer.json()) as { stack: { file: string | null; lineNumber: number | null }[] }
      const own = found.find(({ file }) => file && file.startsWith("/") && !file.includes("/node_modules/") && !file.includes("/generated/"))
      return own?.file && own.lineNumber ? { file: own.file, line: own.lineNumber } : null
    } catch {
      return null
    }
  }

  /** A path relative to the app, as element ids have it. */
  #shorten(file: string): string {
    return file.startsWith(`${config.root}/`) ? file.slice(config.root.length + 1) : file
  }
}

/** What the live-update socket can tell. */
interface UpdateListener {
  /** The app is connected, and hears of every change from now on. */
  listening: () => void
  /** A save arrived, or a message that it didn't compile. Then the screen keeps what it shows, and the server says why. */
  heard: () => void
  /** The code this page was made from is gone, so it has to load again. */
  lost: () => void
  /** The save didn't compile. */
  failed: (message: string) => void
  /** The app has applied new code. */
  updated: () => void
}

/** Watches the live-update socket the app opens. */
export function watchUpdates({ listening, heard, lost, failed, updated }: UpdateListener): void {
  const Socket = window.WebSocket
  window.WebSocket = class extends Socket {
    constructor(url: string | URL, protocols?: string | string[]) {
      super(url, protocols)
      if (!String(url).endsWith("/hot")) return
      let changed = false
      this.addEventListener("message", ({ data }) => {
        const { type, body } = JSON.parse(data as string) as { type: string; body?: any }
        if (type === "bundle-registered") listening()
        if ((type === "update" && !body.isInitialUpdate) || type === "error") heard()
        if (type === "update" && !body.isInitialUpdate) changed = body.added.length + body.modified.length + body.deleted.length > 0
        // The app applies an update as it arrives; this runs after it has
        if (type === "update-done" && changed) { changed = false; setTimeout(updated) }
        // Metro no longer knows the code this page was made from, so only fresh code can be kept up to date
        if (type === "error" && /was not found\.?$/.test(String(body.message)) && /^The (graph|revision) /.test(String(body.message))) return lost()
        if (type === "error") failed(String(body.message ?? ""))
      })
    }
  }
}
