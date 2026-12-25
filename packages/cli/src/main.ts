import { spawn } from "node:child_process"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { parseArgs } from "node:util"
import { FolderBrowser, Launches, Memory, ProjectCheck, SplayError, SplayServer } from "@splay/server"
import { realParts } from "@splay/server/parts"
import { App } from "./app.ts"
import { Terminal } from "./terminal.ts"

/** The folder this command was built into: `packages/cli/dist`. */
const dist = dirname(fileURLToPath(import.meta.url))

/** What was asked for on the command line. */
interface Asked { path?: string; sample: boolean; port?: number; open: boolean }

/** The `splay` command: checks what was asked, starts the server or finds the running one, and opens the studio. */
class Command {
  private readonly terminal = new Terminal()
  private readonly app = App.ofThisProcess()
  private readonly memory = new Memory()
  private server?: SplayServer
  private stopping = false

  /** Runs to the end and returns the exit code, or keeps the server going. */
  async run(args: string[]): Promise<number | undefined> {
    const asked = this.parse(args)
    if (typeof asked === "number") return asked

    // Check the project before starting anything, so a mistake costs a second and not a browser tab
    const root = asked.sample ? undefined : asked.path !== undefined ? ProjectCheck.open(asked.path) : FolderBrowser.isExpo(process.cwd()) ? ProjectCheck.open(process.cwd()) : undefined

    // The same project already open in another terminal: go to that tab
    const already = await this.alreadyOpen(root, asked)
    if (already) {
      console.log(`\n  Splay is already running here. Opening ${already.replace(/#.*/, "")}\n`)
      if (asked.open) this.browse(already)
      return 0
    }

    // Start, and let the browser open while the app builds
    process.on("SIGINT", () => void this.stop(0))
    process.on("SIGTERM", () => void this.stop(0))
    process.on("SIGHUP", () => void this.stop(0))
    process.on("uncaughtException", (error) => this.crash(error))
    process.on("unhandledRejection", (error) => this.crash(error))
    const server = new SplayServer({
      parts: realParts(join(dist, "preview")),
      studioDir: process.env.SPLAY_STUDIO ?? join(dist, "studio"),
      sampleDir: this.sampleDir(),
      port: asked.port,
      exactPort: asked.port !== undefined,
      devOrigins: process.env.SPLAY_DEV_ORIGIN?.split(","),
      onEvent: (event) => this.terminal.follow(event),
    })
    this.server = server
    this.app?.listen((folder) => void server.open(folder).catch((error) => this.report(error)), () => void this.stop(0))
    const url = await server.start()
    if (this.app) this.app.tell({ url })
    else this.terminal.welcome(url)
    if (asked.open) this.browse(url)
    if (asked.sample) await server.openSample()
    else if (root) await server.open(root)
    return undefined
  }

  /** Reports a problem and returns the exit code for it. */
  async fail(error: unknown): Promise<number> {
    this.report(error)
    await this.server?.close()
    return 1
  }

  /** Says what went wrong wherever someone will see it. */
  private report(error: unknown): void {
    const { message, hint } = error as SplayError
    if (error instanceof SplayError || hint) this.terminal.problem({ message, hint })
    else console.error(error)
    this.app?.tell({ problem: { message, hint } })
  }

  private parse(args: string[]): Asked | number {
    let parsed
    try {
      parsed = parseArgs({ args, allowPositionals: true, options: { sample: { type: "boolean" }, port: { type: "string" }, "no-open": { type: "boolean" }, help: { type: "boolean", short: "h" }, version: { type: "boolean", short: "v" } } })
    } catch (error) {
      throw new SplayError((error as Error).message.split(". ")[0]!, "Run `splay --help` to see what it understands.")
    }
    const { values, positionals } = parsed
    if (values.help) {
      this.terminal.help()
      return 0
    }
    if (values.version) {
      console.log((JSON.parse(readFileSync(join(dist, "../package.json"), "utf8")) as { version: string }).version)
      return 0
    }
    if (positionals.length > 1) throw new SplayError("Splay opens one project at a time.", "If the path has spaces, put it in quotes.")
    const port = values.port === undefined ? undefined : Number(values.port)
    if (port !== undefined && !(Number.isInteger(port) && port >= 1024 && port <= 65535)) throw new SplayError(`${values.port} isn't a port Splay can use.`, "Pick a number from 1024 to 65535.")
    return { path: positionals[0], sample: values.sample ?? false, port, open: !values["no-open"] }
  }

  /** The address of a running Splay that already shows this, if there is one and it answers. The app wants its own for each window. */
  private async alreadyOpen(root: string | undefined, asked: Asked): Promise<string | undefined> {
    if (this.app || asked.port !== undefined || asked.sample) return undefined
    const launch = new Launches(this.memory).running().find((one) => one.root === root)
    if (!launch) return undefined
    const answers = await fetch(`http://127.0.0.1:${launch.port}/`, { signal: AbortSignal.timeout(1500) }).then((response) => response.ok, () => false)
    return answers ? `http://127.0.0.1:${launch.port}/#token=${launch.token}` : undefined
  }

  /** In Splay's own repository the sample has its packages installed; elsewhere it is the copy in this build. */
  private sampleDir(): string {
    const inRepo = resolve(dist, "../../../examples/shoal")
    return existsSync(inRepo) ? inRepo : join(dist, "sample/shoal")
  }

  /**
   * Opens the browser through a small private file that forwards to the address. Given on a command line, the token
   * would be visible to every user of this computer. Another process removes the file later, because this one may be
   * gone before the browser has read it.
   */
  private browse(url: string): void {
    const page = join(this.memory.folder("run"), `open-${process.pid}.html`)
    writeFileSync(page, `<!doctype html><meta charset="utf-8"><title>Splay</title><script>location.replace(${JSON.stringify(url)})</script>`, { mode: 0o600 })
    const [command, ...args] = process.platform === "darwin" ? ["open"] : process.platform === "win32" ? ["cmd", "/c", "start", ""] : ["xdg-open"]
    spawn(command!, [...args, page], { stdio: "ignore", detached: true }).on("error", () => {}).unref()
    spawn(process.execPath, ["-e", "setTimeout(() => require('node:fs').rmSync(process.argv[1], { force: true }), 15000)", page], { stdio: "ignore", detached: true }).unref()
  }

  /** Stops cleanly. A second Ctrl+C leaves at once, and the reaper ends what is left. */
  private async stop(code: number): Promise<void> {
    if (this.stopping) process.exit(code)
    this.stopping = true
    await this.server?.close()
    process.exit(code)
  }

  /** A bug shouldn't leave Metro running, so close as usual and say what happened. */
  private crash(error: unknown): void {
    console.error(error)
    if (!this.stopping) this.terminal.problem({ message: "Splay ran into a bug and has to stop.", hint: "Your files are safe: every change was already saved. Run `splay` again to continue." })
    void this.stop(1)
  }
}

/** Where `bin/splay.cjs` comes in. */
export async function main(args: string[]): Promise<void> {
  const command = new Command()
  const code = await command.run(args).catch((error) => command.fail(error))
  if (code !== undefined) process.exit(code)
}
