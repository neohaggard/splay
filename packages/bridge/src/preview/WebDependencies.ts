import { spawn, type ChildProcess } from "node:child_process"
import { randomUUID } from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { PreviewError } from "./PreviewError.ts"
import type { Workspace } from "./Workspace.ts"

/**
 * The web renderer for apps that never installed one. Kept once per React version in Splay's own folder, because
 * react-dom must match the app's React exactly.
 */
export class WebDependencies {
  /** Version of react-native-web we install. It works with React 18 and 19. */
  static readonly reactNativeWeb = "0.21.4"

  readonly #workspace: Workspace
  readonly folder: string

  constructor(workspace: Workspace) {
    this.#workspace = workspace
    this.folder = path.join(workspace.home, "web", `react-${workspace.app.reactVersion}`)
  }

  /** Whether something has to be downloaded first. */
  get needed(): boolean {
    const { hasReactDom, hasReactNativeWeb } = this.#workspace.app
    return !(hasReactDom && hasReactNativeWeb) && !fs.existsSync(path.join(this.folder, ".complete"))
  }

  /** Installs with npm into Splay's folder. Runs no package scripts. Made beside its place and moved in whole, since two apps may need it at once. */
  async install(onProcess?: (child: ChildProcess) => void): Promise<void> {
    if (!this.needed) return
    const making = `${this.folder}.making-${randomUUID()}`
    fs.mkdirSync(making, { recursive: true })
    fs.writeFileSync(path.join(making, "package.json"), JSON.stringify({ name: "splay-web", private: true }))
    const packages = [`react-dom@${this.#workspace.app.reactVersion}`, `react-native-web@${WebDependencies.reactNativeWeb}`]

    // npm comes with Node. Peer packages are skipped so the app's own React is the only one.
    const child = spawn("npm", ["install", "--legacy-peer-deps", "--ignore-scripts", "--no-audit", "--no-fund", "--no-package-lock", "--save-exact", ...packages], {
      cwd: making, detached: true, stdio: ["ignore", "pipe", "pipe"],
    })
    onProcess?.(child)
    let output = ""
    for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk: Buffer) => { output += chunk })
    const code = await new Promise<number | null>((resolve) => {
      child.on("error", () => resolve(null))
      child.on("exit", resolve)
    })
    if (code !== 0) {
      fs.rmSync(making, { recursive: true, force: true })
      throw new PreviewError("This app has no web renderer, and Splay couldn't download one.", {
        hint: "Check your connection and try again, or run `npx expo install react-native-web react-dom` in the app.",
        detail: output.slice(-4000),
      })
    }
    fs.writeFileSync(path.join(making, ".complete"), "")
    if (this.needed) {
      // An unfinished one from an earlier version, or none
      fs.rmSync(this.folder, { recursive: true, force: true })
      try { fs.renameSync(making, this.folder) } catch (error) { if (this.needed) throw error }
    }
    fs.rmSync(making, { recursive: true, force: true })
  }
}
