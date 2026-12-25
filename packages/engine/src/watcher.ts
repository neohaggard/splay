import { readdirSync, statSync, watch, type FSWatcher } from "node:fs"
import { join } from "node:path"
import type { Layout } from "./source/layout.ts"

/** How long to wait for a burst of saves to end. */
const QUIET = 40

/** Folders whose files change constantly without being source. */
const NOISE = /(^|[\\/])(node_modules|\.git|\.expo|ios|android|dist|build|\.next|Pods)([\\/]|$)|\.tmp$/

/** Whether the system itself can watch a folder with everything in it. */
const WHOLE_TREES = process.platform === "darwin" || process.platform === "win32"

/**
 * Tells when files in the project's folders change, in small batches.
 *
 * Linux can only watch one folder at a time. Node's stand-in for the rest follows each file, and loses one that is saved by
 * putting a finished copy in its place, as Splay and many editors do. So there we watch every folder ourselves.
 */
export class Watcher {
  private readonly watchers = new Map<string, FSWatcher>()
  private readonly pending = new Set<string>()
  private timer: NodeJS.Timeout | null = null
  private readonly layout: Layout
  private readonly report: (files: string[]) => void

  /** Starts watching the app and the local packages it uses. `report` gets paths relative to the app. */
  constructor(layout: Layout, report: (files: string[]) => void) {
    this.layout = layout
    this.report = report
    for (const dir of [layout.app, ...layout.packages.map((local) => local.dir)]) {
      if (WHOLE_TREES) this.watch(dir, true)
      else this.follow(dir, dir)
    }
  }

  /** Stops watching. */
  close(): void {
    if (this.timer) clearTimeout(this.timer)
    for (const watcher of this.watchers.values()) watcher.close()
    this.watchers.clear()
  }

  /** Watches a folder and each one inside it. With `news`, its files are new too, and may have come before the watch did. */
  private follow(root: string, dir: string, news = false): void {
    this.watch(dir, false, (name) => {
      const path = join(dir, name)
      if (NOISE.test(path.slice(root.length))) return
      // A folder of the same name can be a new one, as after switching branches, so the old watch goes either way
      this.forget(path)
      if (statSync(path, { throwIfNoEntry: false })?.isDirectory()) this.follow(root, path, true)
    })
    if (!this.watchers.has(dir)) return
    try {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name)
        if (NOISE.test(path.slice(root.length))) continue
        if (entry.isDirectory()) this.follow(root, path, news)
        else if (news) this.changed(path)
      }
    } catch {
      // Gone again already
    }
  }

  /** Ends the watch on a folder and on all inside it. */
  private forget(dir: string): void {
    for (const [path, watcher] of this.watchers) {
      if (path !== dir && !path.startsWith(`${dir}/`)) continue
      watcher.close()
      this.watchers.delete(path)
    }
  }

  /** Watches one folder, or a whole tree. `moved` hears each name that came, went or was replaced. */
  private watch(dir: string, recursive: boolean, moved?: (name: string) => void): void {
    if (this.watchers.has(dir)) return
    try {
      const watcher = watch(dir, { recursive, persistent: false }, (event, name) => {
        if (!name || NOISE.test(name)) return
        this.changed(join(dir, name))
        if (event === "rename") moved?.(name)
      })
      // A folder that goes away ends its watch; reads still notice changes on their own
      watcher.on("error", () => this.forget(dir))
      this.watchers.set(dir, watcher)
    } catch {
      // Watching is a convenience: every read checks the disk anyway
    }
  }

  /** Notes a change, and reports once the burst is over. */
  private changed(path: string): void {
    this.pending.add(this.layout.relative(path))
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      const files = [...this.pending]
      this.pending.clear()
      this.timer = null
      this.report(files)
    }, QUIET)
  }
}
