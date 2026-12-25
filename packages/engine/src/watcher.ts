import { watch, type FSWatcher } from "node:fs"
import { join } from "node:path"
import type { Layout } from "./source/layout.ts"

/** How long to wait for a burst of saves to end. */
const QUIET = 40

/** Folders whose files change constantly without being source. */
const NOISE = /(^|[\\/])(node_modules|\.git|\.expo|ios|android|dist|build|\.next|Pods)([\\/]|$)|\.tmp$/

/** Tells when files in the project's folders change, in small batches. */
export class Watcher {
  private readonly watchers: FSWatcher[] = []
  private readonly pending = new Set<string>()
  private timer: NodeJS.Timeout | null = null

  /** Starts watching the app and the local packages it uses. `report` gets paths relative to the app. */
  constructor(layout: Layout, report: (files: string[]) => void) {
    for (const dir of [layout.app, ...layout.packages.map((local) => local.dir)]) {
      try {
        const watcher = watch(dir, { recursive: true, persistent: false }, (_, name) => {
          if (!name || NOISE.test(name)) return
          this.pending.add(layout.relative(join(dir, name)))
          if (this.timer) clearTimeout(this.timer)
          this.timer = setTimeout(() => {
            const files = [...this.pending]
            this.pending.clear()
            this.timer = null
            report(files)
          }, QUIET)
        })
        // A folder that goes away ends its watch; reads still notice changes on their own
        watcher.on("error", () => watcher.close())
        this.watchers.push(watcher)
      } catch {
        // Watching is a convenience: every read checks the disk anyway
      }
    }
  }

  /** Stops watching. */
  close(): void {
    if (this.timer) clearTimeout(this.timer)
    for (const watcher of this.watchers) watcher.close()
  }
}
