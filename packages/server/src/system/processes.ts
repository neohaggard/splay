import { spawn, type ChildProcess, type SpawnOptions } from "node:child_process"

/**
 * The reaper's program. It holds the read end of a pipe from Splay: when Splay goes away for any reason, `kill -9`
 * included, the pipe closes and the reaper ends what is still on its list. Kept as text so it needs no file on disk.
 */
const REAPER = `
const { execFileSync } = require("node:child_process")
const groups = new Set(), simulators = new Set()
let buffered = ""
process.stdin.on("data", (chunk) => {
  const lines = (buffered += chunk).split("\\n")
  buffered = lines.pop()
  for (const line of lines) {
    const [verb, kind, id] = JSON.parse(line)
    const list = { group: groups, simulator: simulators }[kind]
    verb === "add" ? list.add(id) : list.delete(id)
  }
})
const kill = (signal) => { for (const id of groups) try { process.kill(-id, signal) } catch { groups.delete(id) } }
process.stdin.on("close", () => {
  kill("SIGTERM")
  for (const id of simulators) try { execFileSync("xcrun", ["simctl", "shutdown", id], { stdio: "ignore", timeout: 20000 }) } catch {}
  setTimeout(() => {
    kill("SIGKILL")
    process.exit(0)
  }, groups.size ? 1500 : 0)
})
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => {})
`

/** What the reaper can clean up: a process group, or a simulator Splay booted. */
type Kept = "group" | "simulator"

/**
 * Knows every process Splay started and makes sure none outlives it. Children run in their own process group, so
 * stopping one also stops what it started (Metro's workers, for example).
 */
export class ProcessKeeper {
  private readonly reaper: ChildProcess
  private readonly children = new Map<ChildProcess, () => Promise<void>>()

  constructor() {
    this.reaper = spawn(process.execPath, ["-e", REAPER], { stdio: ["pipe", "ignore", "ignore"], detached: true })
    this.reaper.stdin!.on("error", () => {})
    // Neither the reaper nor its pipe should keep Splay running
    this.reaper.unref()
    ;(this.reaper.stdin as unknown as { unref?(): void }).unref?.()
  }

  /** Starts a child in its own process group, tracked until it exits. */
  spawn(command: string, args: string[], options: SpawnOptions): ChildProcess {
    const child = spawn(command, args, { ...options, detached: true })
    this.track(child)
    return child
  }

  /** Tracks a child someone else started. It must lead its own process group (`detached: true`). */
  track(child: ChildProcess): void {
    if (child.pid === undefined) return
    const { pid } = child
    this.keep("group", pid)
    const gone = new Promise<void>((done) => child.once("close", () => done()))
    this.children.set(child, () => gone)
    // The leader exiting doesn't mean its group did: sweep what is left, then forget it
    child.once("close", () => {
      this.signal(pid, "SIGKILL")
      this.children.delete(child)
      this.release("group", pid)
    })
  }

  /** Ends a child and everything it started. Asks first, then insists after `patience` ms. */
  async stop(child: ChildProcess, patience = 1500): Promise<void> {
    const gone = this.children.get(child)
    if (!gone || child.pid === undefined) return
    const { pid } = child
    this.signal(pid, "SIGTERM")
    const insist = setTimeout(() => this.signal(pid, "SIGKILL"), patience)
    await gone()
    clearTimeout(insist)
  }

  /** Adds something for the reaper to clean up if Splay dies. */
  keep(kind: Kept, id: number | string): void {
    this.tell(["add", kind, id])
  }

  release(kind: Kept, id: number | string): void {
    this.tell(["remove", kind, id])
  }

  /** Stops every child, then lets the reaper finish anything that is left. */
  async close(): Promise<void> {
    await Promise.all([...this.children.keys()].map((child) => this.stop(child)))
    this.reaper.stdin!.end()
  }

  private tell(message: unknown[]): void {
    if (!this.reaper.stdin!.destroyed && !this.reaper.stdin!.writableEnded) this.reaper.stdin!.write(`${JSON.stringify(message)}\n`)
  }

  /** Signals a whole process group; one that has already gone is fine. */
  private signal(pid: number, signal: NodeJS.Signals): void {
    try {
      process.kill(-pid, signal)
    } catch {}
  }
}
