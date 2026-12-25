import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join, relative, resolve, sep } from "node:path"
import { EngineError } from "../errors.ts"
import { allDependencies, readJson, type PackageJson } from "./json.ts"

/** A package in the same monorepo that the app imports by name. */
export interface LocalPackage { name: string; dir: string; pkg: PackageJson }

/**
 * Where an app sits on disk: its own folder, the monorepo around it, and the local packages it uses.
 * Opening a monorepo's root finds the Expo app inside it.
 */
export class Layout {
  /** The Expo app's folder. Every path in the protocol is relative to it. */
  readonly app: string
  /** The outermost folder that belongs to the project. Nothing outside it is ever read as source or written. */
  readonly workspace: string
  readonly pkg: PackageJson
  /** Local packages the app depends on, directly or through each other. */
  readonly packages: LocalPackage[]

  /** Finds the app at or under `root`. */
  constructor(root: string) {
    let start: string
    try {
      start = realpathSync.native(resolve(root))
    } catch {
      throw new EngineError("missing", `There is no folder at ${root}.`)
    }
    this.app = Layout.findApp(start)
    this.pkg = readJson<PackageJson>(join(this.app, "package.json")) ?? {}
    this.workspace = Layout.findWorkspace(this.app)
    this.packages = this.findPackages()
  }

  /** The app itself, or the most app-like one in a monorepo. */
  private static findApp(start: string): string {
    if (Layout.isExpoApp(start)) return start
    const pkg = readJson<PackageJson>(join(start, "package.json"))
    const inside = Layout.expand(start, Layout.globs(start, pkg)).filter((dir) => Layout.isExpoApp(dir))
    // With several apps, prefer the one that is named like the phone app
    const best = inside.sort((a, b) => Number(/mobile|native|app$/i.test(b)) - Number(/mobile|native|app$/i.test(a)) || a.localeCompare(b))[0]
    if (!best) throw new EngineError("not-expo", "This folder isn't an Expo app.", "Choose the folder that has your app's package.json, with `expo` in its dependencies.")
    return best
  }

  /** True when a folder's package.json depends on Expo. */
  private static isExpoApp(dir: string): boolean {
    return "expo" in allDependencies(readJson<PackageJson>(join(dir, "package.json")))
  }

  /** The workspace patterns a monorepo root declares, for npm, yarn, bun and pnpm. */
  private static globs(dir: string, pkg: PackageJson | null): string[] {
    const declared = Array.isArray(pkg?.workspaces) ? pkg.workspaces : pkg?.workspaces?.packages
    if (declared) return declared
    const pnpm = join(dir, "pnpm-workspace.yaml")
    if (!existsSync(pnpm)) return []
    const yaml = readFileSync(pnpm, "utf8")
    return [...yaml.matchAll(/^\s*-\s*['"]?([^'"\n#]+?)['"]?\s*$/gm)].map((match) => match[1] as string)
  }

  /** Folders matching `apps/*`-style patterns. */
  private static expand(root: string, globs: string[]): string[] {
    const found = new Set<string>()
    for (const glob of globs) {
      if (glob.startsWith("!")) continue
      let level = [root]
      for (const part of glob.replace(/^\.\//, "").replace(/\/$/, "").split("/")) {
        level = level.flatMap((dir) => (part.includes("*") ? folders(dir).filter((name) => new RegExp(`^${part.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*+/g, ".*")}$`).test(name)).map((name) => join(dir, name)) : [join(dir, part)]))
      }
      for (const dir of level) if (existsSync(join(dir, "package.json"))) found.add(dir)
    }
    return [...found]
  }

  /** The nearest monorepo root that lists the app, or the app itself. */
  private static findWorkspace(app: string): string {
    const home = homedir()
    for (let dir = dirname(app); dir !== dirname(dir) && dir !== home; dir = dirname(dir)) {
      const globs = Layout.globs(dir, readJson<PackageJson>(join(dir, "package.json")))
      if (globs.length && Layout.expand(dir, globs).includes(app)) return dir
    }
    return app
  }

  /** Follows workspace dependencies from the app outwards. */
  private findPackages(): LocalPackage[] {
    if (this.workspace === this.app) return []
    const available = new Map<string, LocalPackage>()
    for (const dir of Layout.expand(this.workspace, Layout.globs(this.workspace, readJson<PackageJson>(join(this.workspace, "package.json"))))) {
      const pkg = readJson<PackageJson>(join(dir, "package.json"))
      if (pkg?.name && dir !== this.app) available.set(pkg.name, { name: pkg.name, dir, pkg })
    }
    const used = new Map<string, LocalPackage>()
    const queue: PackageJson[] = [this.pkg]
    for (let pkg = queue.pop(); pkg; pkg = queue.pop()) {
      for (const name of Object.keys(allDependencies(pkg))) {
        const local = available.get(name)
        if (local && !used.has(name)) {
          used.set(name, local)
          queue.push(local.pkg)
        }
      }
    }
    return [...used.values()]
  }

  /** A path as the protocol writes it: relative to the app, with forward slashes. */
  relative(absolute: string): string {
    return relative(this.app, absolute).split(sep).join("/")
  }
}

/** Folder names inside a folder, or none when it can't be read. */
export function folders(dir: string): string[] {
  try {
    return readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory() || (entry.isSymbolicLink() && isFolder(join(dir, entry.name)))).map((entry) => entry.name)
  } catch {
    return []
  }
}

/** True when a path is a folder, following links. */
export function isFolder(path: string): boolean {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

/** True when a path is a file, following links. */
export function isFile(path: string): boolean {
  try {
    return statSync(path).isFile()
  } catch {
    return false
  }
}
