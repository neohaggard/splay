import { readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { Memory } from "./memory.ts"

/** One running Splay: where it listens, its token, and what it has open. */
export interface Launch { pid: number; port: number; token: string; root?: string; at: number }

/**
 * Notes about running Splays, kept in `~/.splay/run` and readable only by the user. They let a second `splay` reopen the
 * tab without the user copying a token anywhere.
 */
export class Launches {
  private readonly dir: string

  constructor(memory: Memory) {
    this.dir = memory.folder("run")
  }

  /** Writes or updates this process's note. */
  note(launch: Omit<Launch, "pid" | "at">): void {
    writeFileSync(this.file(process.pid), JSON.stringify({ ...launch, pid: process.pid, at: Date.now() }), { mode: 0o600 })
  }

  forget(): void {
    rmSync(this.file(process.pid), { force: true })
  }

  /** Splays that are still running, newest first. Notes left by crashed ones are removed. */
  running(): Launch[] {
    const found: Launch[] = []
    for (const name of readdirSync(this.dir).filter((one) => one.endsWith(".json"))) {
      try {
        const launch = JSON.parse(readFileSync(join(this.dir, name), "utf8")) as Launch
        process.kill(launch.pid, 0)
        found.push(launch)
      } catch {
        rmSync(join(this.dir, name), { force: true })
      }
    }
    return found.sort((a, b) => b.at - a.at)
  }

  private file(pid: number): string {
    return join(this.dir, `${pid}.json`)
  }
}
