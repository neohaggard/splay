import { spawn, type ChildProcess } from "node:child_process"
import path from "node:path"
import { encodeInsideEnv, RUN_HEADER, type InsideEnv } from "../inside/env.ts"
import { freePort } from "./freePort.ts"
import { PreviewError } from "./PreviewError.ts"
import type { AppFacts } from "./Workspace.ts"

export interface ExpoOptions { /** The first port to try. */ port: number; maxWorkers: number; onProcess?: (child: ChildProcess) => void; /** Expo ended by itself after it had started. */ onEnd?: () => void }

/** The app's own `expo start`, run with Splay's Metro config and write guard. */
export class ExpoProcess {
  readonly #app: AppFacts
  readonly #inside: InsideEnv
  readonly #options: ExpoOptions
  #child: ChildProcess | undefined
  #exit: { code: number | null } | undefined
  #output = ""
  #isStopping = false
  #port: number

  constructor(app: AppFacts, inside: InsideEnv, options: ExpoOptions) {
    this.#app = app
    this.#inside = inside
    this.#options = options
    this.#port = options.port
  }

  /** Expo's address. Settled once it has started. */
  get url(): string { return `http://127.0.0.1:${this.#port}` }
  get port(): number { return this.#port }
  /** What to send with every request, so no other Expo ever answers one. */
  get headers(): Record<string, string> { return { [RUN_HEADER]: this.#inside.run } }
  /** The last few thousand characters Expo printed. */
  get output(): string { return this.#output }

  /**
   * Starts Expo and waits until it answers. Another program can take the port between finding it free and Expo listening
   * on it, for example a second Splay started at the same moment. Then it starts again on the next one.
   */
  async start(): Promise<void> {
    for (let tries = 0; ; tries++) {
      this.#port = await freePort(tries ? this.#port + 1 : this.#options.port)
      if (await this.#startOnce()) return
      await this.stop()
      this.#isStopping = false
      if (tries === 9) throw this.#failure("Splay couldn't find a free port for Expo.")
    }
  }

  /** Starts Expo on the current port. False when the port went to someone else. */
  async #startOnce(): Promise<boolean> {
    const { maxWorkers, onProcess } = this.#options
    const port = this.#port
    this.#exit = undefined
    this.#output = ""
    const child = spawn(process.execPath, [this.#app.expoCli, "start", "--port", String(port), "--max-workers", String(maxWorkers), "--localhost"], {
      cwd: this.#app.root, env: this.#environment(), detached: true, stdio: ["ignore", "pipe", "pipe"],
    })
    this.#child = child
    onProcess?.(child)
    for (const stream of [child.stdout, child.stderr]) {
      stream!.on("data", (chunk: Buffer) => { this.#output = (this.#output + chunk).slice(-12_000) })
    }
    child.on("error", () => { if (this.#child === child) this.#exit = { code: null } })
    child.on("exit", (code) => { if (this.#child === child) this.#exit = { code } })

    // Ask until it answers, since its printed messages differ between versions
    const deadline = Date.now() + 120_000
    while (Date.now() < deadline) {
      const isTaken = /EADDRINUSE|PORT_IN_USE|Port \d+ is (unavailable|being used|running)/.test(this.#output)
      if (isTaken) return false
      if (this.#exit) throw this.#failure("Expo stopped while it was starting.")
      const answer = await fetch(`${this.url}/status`, { headers: this.headers, signal: AbortSignal.timeout(2000) }).then(async (response) => ({ run: response.headers.get(RUN_HEADER), text: await response.text() }), () => null)
      // Only this Expo knows its name. Any other program that answers has the port
      if (answer && answer.run !== this.#inside.run) return false
      if (answer?.text.includes("packager-status:running")) {
        child.once("exit", () => { if (!this.#isStopping) this.#options.onEnd?.() })
        return true
      }
      await new Promise((resolve) => setTimeout(resolve, 150))
    }
    await this.stop()
    throw this.#failure("Expo didn't start within two minutes.")
  }

  /** Ends Expo and everything it started: its process group, and only that. */
  async stop(): Promise<void> {
    const child = this.#child
    this.#isStopping = true
    if (!child?.pid || this.#exit) return
    const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()))
    this.#signal(child.pid, "SIGTERM")
    const timer = setTimeout(() => this.#signal(child.pid!, "SIGKILL"), 3000)
    await exited
    clearTimeout(timer)
    // Workers that outlived the main process
    this.#signal(child.pid, "SIGKILL")
  }

  /** Signals the whole group, which may already be gone. */
  #signal(pid: number, signal: NodeJS.Signals): void {
    try {
      process.kill(-pid, signal)
    } catch {
      // Already ended
    }
  }

  /** The person's environment, minus what would change how Expo behaves, plus what Splay needs. */
  #environment(): NodeJS.ProcessEnv {
    // CI turns off reloading, and colours would end up in error messages
    const { CI, FORCE_COLOR, NODE_ENV, ...inherited } = process.env
    const guard = path.join(this.#inside.assets, "guard.cjs").replaceAll("\\", "\\\\").replaceAll('"', '\\"')
    return {
      ...inherited,
      ...encodeInsideEnv(this.#inside),
      NODE_OPTIONS: `${inherited.NODE_OPTIONS ?? ""} --require "${guard}"`.trim(),
      EXPO_OVERRIDE_METRO_CONFIG: path.join(this.#inside.assets, "metro.config.cjs"),
      // Nothing sent anywhere, nothing opened, nothing set up in the app
      EXPO_OFFLINE: "1", EXPO_NO_TELEMETRY: "1", EXPO_NO_DEPENDENCY_VALIDATION: "1", EXPO_NO_TYPESCRIPT_SETUP: "1",
      EXPO_NO_WEB_SETUP: "1", EXPO_NO_GIT_STATUS: "1", BROWSER: "none", NO_COLOR: "1",
    }
  }

  /** An error built from what Expo printed. */
  #failure(fallback: string): PreviewError {
    const lines = this.#output.split("\n").map((line) => line.trim()).filter(Boolean)
    const cause = lines.find((line) => /^(\w*Error|CommandError|ConfigError)\b/.test(line))
    return new PreviewError(cause ? `The app's Expo couldn't start. ${cause}` : fallback, { detail: this.#output, hint: "Run `npx expo start --web` in the app to see the whole message." })
  }
}
