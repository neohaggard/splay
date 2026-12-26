/**
 * Runs one job in every folder that has it, side by side: `node scripts/all.ts test`. A job that needs another's result
 * says so below. Each folder's output is shown when it ends, whole, so two never mix. Add names to run only those:
 * `node scripts/all.ts test engine studio`.
 */
import { spawn } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const repo = join(dirname(fileURLToPath(import.meta.url)), "..")

/** The slowest first, so nothing long is left for the end. */
const FOLDERS = ["packages/bridge", "apps/studio", "packages/cli", "packages/server", "apps/site", "packages/engine", "apps/desktop", "packages/protocol"]

/** What must be finished first. The command carries the studio inside it. */
const AFTER: Record<string, Record<string, string>> = { build: { "packages/cli": "apps/studio" } }

/** Tests start browsers and bundlers of their own. More of them at once is slower, and then some run out of time. */
const AT_ONCE: Record<string, number> = { test: 3 }

/** Runs a job everywhere and remembers how each ended. */
class Everywhere {
  private readonly started = Date.now()
  private readonly running = new Map<string, Promise<boolean>>()
  private readonly waiting: (() => void)[] = []
  private free: number
  private readonly job: string
  private readonly folders: string[]

  constructor(job: string, only: string[]) {
    this.job = job
    this.free = AT_ONCE[job] ?? Infinity
    this.folders = FOLDERS.filter((folder) => (!only.length || only.includes(folder.split("/")[1]!)) && this.has(folder))
  }

  /** Returns whether all of them went well. */
  async run(): Promise<boolean> {
    if (!this.folders.length) throw new Error(`Nothing here has a “${this.job}” to run.`)
    const ended = await Promise.all(this.folders.map(async (folder) => [folder, await this.one(folder)] as const))
    const failed = ended.filter(([, fine]) => !fine).map(([folder]) => folder)
    console.log(failed.length ? `\n${this.job} failed in ${failed.join(", ")}` : `\n${this.job}: all ${ended.length} fine in ${this.seconds(this.started)}`)
    return !failed.length
  }

  private one(folder: string): Promise<boolean> {
    let running = this.running.get(folder)
    if (!running) this.running.set(folder, (running = this.start(folder)))
    return running
  }

  private async start(folder: string): Promise<boolean> {
    const first = AFTER[this.job]?.[folder]
    if (first && this.folders.includes(first) && !(await this.one(first))) return false
    if (this.free-- <= 0) await new Promise<void>((next) => this.waiting.push(next))
    const at = Date.now()
    const child = spawn("bun", ["run", this.job], { cwd: join(repo, folder), env: { ...process.env, FORCE_COLOR: process.stdout.isTTY ? "1" : "0" }, stdio: ["ignore", "pipe", "pipe"] })
    let output = ""
    for (const stream of [child.stdout, child.stderr]) stream.on("data", (data: Buffer) => (output += data))
    const code = await new Promise<number | null>((done) => child.once("error", (error) => { output += error.message; done(1) }).once("exit", done))
    this.free++
    this.waiting.shift()?.()
    console.log(`${code === 0 ? "✓" : "✗"} ${folder}, ${this.seconds(at)}`)
    if (code !== 0 || this.job === "test") console.log(`\n${output.trim().replace(/^/gm, "  ")}\n`)
    return code === 0
  }

  private has(folder: string): boolean {
    const file = join(repo, folder, "package.json")
    return existsSync(file) && this.job in ((JSON.parse(readFileSync(file, "utf8")) as { scripts?: Record<string, string> }).scripts ?? {})
  }

  private seconds(since: number): string { return `${((Date.now() - since) / 1000).toFixed(1)} s` }
}

const [job, ...only] = process.argv.slice(2)
if (!job) throw new Error("Say what to run: build, typecheck or test.")
process.exit((await new Everywhere(job, only).run()) ? 0 : 1)
