import { existsSync, readFileSync, realpathSync, statSync } from "node:fs"
import { basename, dirname, join, resolve } from "node:path"
import { SplayError } from "../errors.ts"

/** The parts of a `package.json` Splay looks at. */
interface Manifest { name?: string; dependencies?: Record<string, string>; devDependencies?: Record<string, string>; workspaces?: unknown }

/** Decides whether a folder can be opened, and when it can't, says exactly what to do next. */
export class ProjectCheck {
  /** Returns the project's real root, or throws a `SplayError` with the next step. */
  static open(path: string): string {
    // It has to be a folder
    const wanted = resolve(path)
    if (!existsSync(wanted)) throw new SplayError(`There's no folder at ${wanted}.`, "Check the path, or run `splay` on its own to pick a project.")
    const root = realpathSync.native(wanted)
    if (!statSync(root).isDirectory()) throw new SplayError(`${basename(root)} is a file, not a folder.`, `Try \`splay ${dirname(path)}\`.`)

    // It has to be an Expo app that uses Expo Router
    const manifest = this.manifest(root)
    if (!manifest) throw new SplayError(`${basename(root)} isn't an Expo app: it has no package.json.`, "Open the folder that holds your app's package.json.")
    const packages = { ...manifest.devDependencies, ...manifest.dependencies }
    if (!packages.expo) {
      // A monorepo's root may hold one; the engine looks inside and says if it doesn't
      if (manifest.workspaces || existsSync(join(root, "pnpm-workspace.yaml"))) return root
      throw new SplayError(`${basename(root)} isn't an Expo app: its package.json doesn't list expo.`, "Splay opens Expo apps.")
    }
    if (!packages["expo-router"]) throw new SplayError(`${basename(root)} doesn't use Expo Router, which is how Splay finds every screen.`, "Apps on plain React Navigation aren't supported yet.")

    // And its packages have to be installed, here or higher up in a monorepo
    if (!this.installed(root, "expo")) throw new SplayError(`${basename(root)}'s packages aren't installed.`, `Run \`${this.inFolder(root, this.installCommand(root))}\`, then open it again.`)
    return root
  }

  /** Finds a package the way Node would: in this folder's `node_modules`, then each parent's. */
  static installed(root: string, name: string): string | undefined {
    for (let folder = root; ; folder = dirname(folder)) {
      const path = join(folder, "node_modules", name)
      if (existsSync(join(path, "package.json"))) return path
      if (dirname(folder) === folder) return undefined
    }
  }

  /** A command that works in whatever folder the terminal happens to be in. */
  static inFolder(root: string, command: string): string {
    return `cd ${/^[\w./-]+$/.test(root) ? root : `'${root.replaceAll("'", "'\\''")}'`} && ${command}`
  }

  /** The install command for the package manager this project uses, judged by its lockfile. */
  static installCommand(root: string): string {
    const lockfiles = [["bun.lock", "bun install"], ["bun.lockb", "bun install"], ["pnpm-lock.yaml", "pnpm install"], ["yarn.lock", "yarn"], ["package-lock.json", "npm install"]] as const
    for (let folder = root; ; folder = dirname(folder)) {
      const found = lockfiles.find(([file]) => existsSync(join(folder, file)))
      if (found) return found[1]
      if (dirname(folder) === folder || existsSync(join(folder, ".git"))) return "npm install"
    }
  }

  private static manifest(root: string): Manifest | undefined {
    try {
      return JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as Manifest
    } catch {
      return undefined
    }
  }
}
