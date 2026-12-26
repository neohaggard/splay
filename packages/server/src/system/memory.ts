import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

/** A project the user opened before. */
export interface RecentProject { name: string; root: string; at: number; icon?: string }

/** What `memory.json` holds. */
interface Stored { recent: RecentProject[]; params: Record<string, Record<string, Record<string, string>>> }

/**
 * Splay's own memory: recent projects and example params. It lives in `~/.splay` (or `SPLAY_HOME`), never in a project,
 * and is readable only by the user. Several Splays can run at once, so nothing is held here: each change starts from what
 * is in the file now, and never brings back what another one has since replaced.
 */
export class Memory {
  readonly dir: string

  constructor(dir = process.env.SPLAY_HOME ?? join(homedir(), ".splay")) {
    this.dir = dir
    mkdirSync(dir, { recursive: true, mode: 0o700 })
  }

  /** Recent projects, newest first. `missing` marks folders that have since moved or gone. */
  recent(): (RecentProject & { missing?: boolean })[] {
    return this.load().recent.map((project) => (existsSync(project.root) ? project : { ...project, missing: true }))
  }

  /** Puts a project at the top of the recent list. */
  remember(root: string, name: string, icon?: string): void {
    const stored = this.load()
    stored.recent = [{ name, root, at: Date.now(), icon }, ...stored.recent.filter((p) => p.root !== root)].slice(0, 12)
    this.save(stored)
  }

  /** The example params the user chose, by screen. */
  params(root: string): Record<string, Record<string, string>> {
    return this.load().params[root] ?? {}
  }

  setParams(root: string, screen: string, params: Record<string, string>): void {
    const stored = this.load()
    stored.params[root] = { ...stored.params[root], [screen]: params }
    this.save(stored)
  }

  /** A private folder for one purpose: `~/.splay/<kind>`. */
  folder(kind: string): string {
    const path = join(this.dir, kind)
    mkdirSync(path, { recursive: true, mode: 0o700 })
    return path
  }

  /** An unreadable file is treated as empty: losing the recent list beats not starting. */
  private load(): Stored {
    try {
      const stored = JSON.parse(readFileSync(join(this.dir, "memory.json"), "utf8")) as Partial<Stored>
      return { recent: stored.recent ?? [], params: stored.params ?? {} }
    } catch {
      return { recent: [], params: {} }
    }
  }

  /** Written beside and renamed over, so a crash can't leave half a file. */
  private save(stored: Stored): void {
    const path = join(this.dir, "memory.json")
    writeFileSync(`${path}.${process.pid}`, JSON.stringify(stored, null, 2), { mode: 0o600 })
    renameSync(`${path}.${process.pid}`, path)
  }
}
