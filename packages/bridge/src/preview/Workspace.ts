import { createHash, randomUUID } from "node:crypto"
import fs from "node:fs"
import { createRequire } from "node:module"
import os from "node:os"
import path from "node:path"
import type { InsideEnv } from "../inside/env.ts"
import { PreviewError } from "./PreviewError.ts"

/** Facts about the app, read from its folder without running it. */
export interface AppFacts {
  root: string
  /** The monorepo root, or the app's folder. */
  guardRoot: string
  reactVersion: string
  /** Path of the app's own `expo` command. */
  expoCli: string
  /** Whether the app has its own react-dom, at the same version as its React. */
  hasReactDom: boolean
  /** Whether the app has its own react-native-web. */
  hasReactNativeWeb: boolean
  /** Folder with CanvasKit, which Skia needs on the web. Null when the app doesn't use Skia. */
  canvasKit: string | null
}

/** Everything Splay keeps for one app, all of it outside the app: `~/.splay/projects/<id>`. */
export class Workspace {
  readonly app: AppFacts
  /** Splay's home folder. */
  readonly home: string
  /** This app's folder inside it. */
  readonly folder: string

  constructor(root: string, home = process.env.SPLAY_HOME ?? path.join(os.homedir(), ".splay")) {
    this.app = Workspace.#read(root)
    this.home = home
    const id = `${path.basename(this.app.root).replace(/[^\w-]+/g, "-")}-${createHash("sha1").update(this.app.root).digest("hex").slice(0, 8)}`
    this.folder = path.join(home, "projects", id)
  }

  /** Prepares a clean set of folders for one run and describes them for the code inside Expo. `run` keeps two runs apart. */
  prepare(run: string, assets: string, webDeps: string): InsideEnv {
    const runFolder = path.join(this.folder, "runs", run)
    fs.rmSync(runFolder, { recursive: true, force: true })
    const env: InsideEnv = {
      projectRoot: this.app.root, supplied: [...(this.app.hasReactDom ? [] : ["react-dom"]), ...(this.app.hasReactNativeWeb ? [] : ["react-native-web"])], guardRoot: this.app.guardRoot, webDeps, assets,
      overlay: path.join(runFolder, "written"), generated: path.join(runFolder, "generated"), run: randomUUID(),
    }
    for (const folder of [env.overlay, env.generated, webDeps]) fs.mkdirSync(folder, { recursive: true })
    fs.cpSync(path.join(assets, "web"), env.generated, { recursive: true })
    return env
  }

  /** Reads the app, with a readable error for each thing that can be missing. */
  static #read(folder: string): AppFacts {
    // Resolve links, because Metro reports real paths
    let root: string
    try {
      root = fs.realpathSync(folder)
    } catch {
      throw new PreviewError(`There is no folder at ${folder}.`)
    }
    const manifest = path.join(root, "package.json")
    if (!fs.existsSync(manifest)) throw new PreviewError("This folder has no package.json, so it isn't an app.")
    const pkg = JSON.parse(fs.readFileSync(manifest, "utf8")) as { name?: string; dependencies?: Record<string, string> }
    if (!pkg.dependencies?.expo) throw new PreviewError("This project doesn't use Expo.", { hint: "Open the folder whose package.json lists expo. In a monorepo that is usually inside apps/." })

    // Installed packages
    const from = createRequire(manifest)
    const resolve = (name: string): string | null => {
      try {
        return from.resolve(name)
      } catch {
        return null
      }
    }
    const expo = resolve("expo/package.json")
    const react = resolve("react/package.json")
    if (!expo || !react) throw new PreviewError("This app's packages aren't installed.", { hint: "Install them (for example `npm install`), then open it again." })
    const bin = (JSON.parse(fs.readFileSync(expo, "utf8")) as { bin?: string | Record<string, string> }).bin
    const cli = typeof bin === "string" ? bin : bin?.expo
    if (!cli) throw new PreviewError("This app's Expo has no command to start.", { hint: "Reinstall its packages, then open it again." })

    // A copy found above the app, in some parent folder, isn't the app's
    const guardRoot = Workspace.#monorepoRoot(root)
    const ownVersion = (name: string): string | null => {
      const file = resolve(`${name}/package.json`)
      return file?.startsWith(guardRoot + path.sep) ? (JSON.parse(fs.readFileSync(file, "utf8")) as { version: string }).version : null
    }
    const reactVersion = (JSON.parse(fs.readFileSync(react, "utf8")) as { version: string }).version

    // Skia brings its web engine as a package of its own
    const skia = resolve("@shopify/react-native-skia/package.json")
    let canvasKit: string | null = null
    if (skia) {
      try {
        canvasKit = path.dirname(createRequire(skia).resolve("canvaskit-wasm/bin/full/canvaskit.js"))
      } catch {
        // Skia without its web engine draws nothing, and the frame says so
      }
    }

    return {
      root, guardRoot, reactVersion, canvasKit,
      expoCli: path.join(path.dirname(expo), cli),
      hasReactDom: ownVersion("react-dom") === reactVersion,
      hasReactNativeWeb: ownVersion("react-native-web") !== null,
    }
  }

  /** The nearest folder above that lists workspaces, or the app's own folder. */
  static #monorepoRoot(root: string): string {
    for (let folder = path.dirname(root); path.dirname(folder) !== folder; folder = path.dirname(folder)) {
      if (fs.existsSync(path.join(folder, "pnpm-workspace.yaml"))) return folder
      const manifest = path.join(folder, "package.json")
      if (!fs.existsSync(manifest)) continue
      try {
        const { workspaces } = JSON.parse(fs.readFileSync(manifest, "utf8")) as { workspaces?: string[] | { packages?: string[] } }
        const patterns = Array.isArray(workspaces) ? workspaces : (workspaces?.packages ?? [])
        const relative = path.relative(folder, root).split(path.sep).join("/")
        if (patterns.some((pattern) => path.matchesGlob?.(relative, pattern.replace(/^\.\//, "").replace(/\/$/, "")) ?? relative.startsWith(pattern.replace(/\*.*$/, "")))) return folder
      } catch {
        // An unreadable package.json above the app isn't its monorepo
      }
    }
    return root
  }
}
