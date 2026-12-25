import { createHash } from "node:crypto"
import { existsSync, promises as fs, readdirSync, readFileSync } from "node:fs"
import { basename, join, relative } from "node:path"
import { SplayError } from "../errors.ts"
import type { Memory } from "./memory.ts"
import { run } from "./run.ts"
import { ProjectCheck } from "./check.ts"

/** What installing and running an app adds to its folder. */
const ADDED = new Set(["node_modules", ".expo", ".git", "ios", "android", "dist", "package-lock.json", "expo-env.d.ts", ".DS_Store"])

/** The app that comes with Splay, for trying it without a project. People edit it, so each gets their own copy. */
export class Sample {
  private making?: Promise<string>

  /** `onInstall` hears when packages have to be fetched first, which takes long enough to say so. */
  constructor(private readonly source: string | undefined, private readonly memory: Memory, private readonly onInstall: () => void = () => {}) {}

  /** The user's copy, made on first use and remade when Splay ships a different sample. An edited one is never thrown away. */
  open(): Promise<string> {
    // Asked for twice while it is being made, by the command line and a click, it is still made once
    this.making ??= this.make().finally(() => (this.making = undefined))
    return this.making
  }

  private async make(): Promise<string> {
    if (!this.source || !existsSync(join(this.source, "package.json"))) throw new SplayError("This copy of Splay has no sample app in it.", "Open one of your own Expo apps instead.")
    const copy = join(this.memory.folder("sample"), basename(this.source))
    const marker = `${copy}.version`
    const version = Sample.print(this.source)
    if (!existsSync(copy) || !existsSync(marker) || readFileSync(marker, "utf8") !== version) {
      // `-c` shares storage on APFS, so even node_modules copies in a moment
      if (existsSync(copy)) await this.setAside(copy, marker)
      const copied = await run("cp", [process.platform === "darwin" ? "-Rc" : "-R", this.source, copy], { timeout: 180_000 })
      if (copied.code !== 0) throw new SplayError("The sample app couldn't be copied.", copied.stderr.trim().split("\n")[0])
      await fs.writeFile(marker, version)
    }

    // Looked at every time, so an install that failed or was stopped is picked up again
    if (!ProjectCheck.installed(copy, "expo")) {
      this.onInstall()
      const installed = await run("npm", ["install", "--no-audit", "--no-fund"], { cwd: copy, timeout: 300_000 })
      if (installed.code !== 0) throw new SplayError("The sample app's packages couldn't be installed.", "Check your internet connection, then try again.")
    }
    return copy
  }

  /** Makes room for a newer sample. A copy someone edited, or one that can't be judged, stays beside it under Recent. */
  private async setAside(copy: string, marker: string): Promise<void> {
    if (existsSync(marker) && Sample.print(copy) === readFileSync(marker, "utf8")) return fs.rm(copy, { recursive: true, force: true })
    const { name } = JSON.parse(readFileSync(join(copy, "app.json"), "utf8")).expo as { name: string }
    const day = new Date().toISOString().slice(0, 10)
    let kept = `${copy}-before-${day}`
    for (let n = 2; existsSync(kept); n++) kept = `${copy}-before-${day}-${n}`
    await fs.rename(copy, kept)
    this.memory.remember(kept, `${name}, your earlier copy`)
  }

  /** A fingerprint of what the sample is made of, leaving out what installing and running it adds. */
  private static print(folder: string): string {
    const hash = createHash("sha256")
    const visit = (at: string): void => {
      for (const entry of readdirSync(at, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
        if (ADDED.has(entry.name)) continue
        const path = join(at, entry.name)
        if (entry.isDirectory()) visit(path)
        else if (entry.isFile()) hash.update(`${relative(folder, path)}\0`).update(readFileSync(path)).update("\0")
      }
    }
    visit(folder)
    return hash.digest("hex")
  }
}
