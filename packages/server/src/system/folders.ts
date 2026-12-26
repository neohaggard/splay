import { readdirSync, readFileSync, realpathSync, statSync } from "node:fs"
import { homedir } from "node:os"
import { basename, dirname, join } from "node:path"
import type { Api } from "@splay/protocol"
import { SplayError } from "../errors.ts"

type Listing = Api["projects.browse"]["out"]

/** Lists folder names for the "open a project" dialog. It never lists files or reads anything but `package.json`. */
export class FolderBrowser {
  /** One folder's visible subfolders, Expo apps first. Starts at the home folder. */
  list(path = homedir()): Listing {
    const folder = this.folder(path)
    let names: string[]
    try {
      names = readdirSync(folder, { withFileTypes: true })
        .filter((entry) => !entry.name.startsWith(".") && entry.name !== "node_modules" && (entry.isDirectory() || entry.isSymbolicLink()))
        .map((entry) => entry.name)
    } catch {
      throw new SplayError(`Your Mac didn't let Splay look in ${basename(folder)}.`, "Allow Splay, or the terminal you started it from, under System Settings → Privacy & Security → Files and Folders.", 403)
    }

    const entries = names
      .map((name) => ({ name, path: join(folder, name) }))
      .filter((entry) => FolderBrowser.isFolder(entry.path))
      .map((entry) => ({ ...entry, isExpo: FolderBrowser.isExpo(entry.path) }))
      .sort((a, b) => Number(b.isExpo) - Number(a.isExpo) || a.name.localeCompare(b.name))
    const parent = dirname(folder)
    return { path: folder, parent: parent === folder ? undefined : parent, entries }
  }

  /** Whether a folder's `package.json` depends on Expo. */
  static isExpo(path: string): boolean {
    try {
      const manifest = JSON.parse(readFileSync(join(path, "package.json"), "utf8"))
      return Boolean(manifest.dependencies?.expo ?? manifest.devDependencies?.expo)
    } catch {
      return false
    }
  }

  private static isFolder(path: string): boolean {
    try {
      return statSync(path).isDirectory()
    } catch {
      return false
    }
  }

  private folder(path: string): string {
    try {
      const real = realpathSync(path)
      if (statSync(real).isDirectory()) return real
    } catch {}
    throw new SplayError(`There's no folder at ${path}.`, undefined, 404)
  }
}
