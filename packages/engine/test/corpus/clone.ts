import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const HERE = dirname(fileURLToPath(import.meta.url))
const SPLAY = join(HERE, "../../../..")

/** An app to try edits on: where it is, and the app's own folder inside that when it is part of a monorepo. */
export interface CorpusApp { from: string; app?: string }

/**
 * The sample, and any apps on this machine listed in `corpus.local.json` at the top of the repository, or in the file
 * `SPLAY_CORPUS` names. That file isn't committed: `{ "apps": { "<name>": { "from": "<folder>", "app": "<folder inside it>" } } }`.
 * The apps are only ever read.
 */
export const APPS: Record<string, CorpusApp> = { shoal: { from: join(SPLAY, "examples/shoal") }, ...listed() }

/** Never copied: secrets, native builds, and anything heavy that the engine doesn't read. */
const SKIP = /^(\.env.*|\.git|\.expo|\.turbo|\.next|ios|android|node_modules|dist|build|Pods|\.DS_Store)$/

/** The apps in the local list. */
function listed(): Record<string, CorpusApp> {
  const file = process.env.SPLAY_CORPUS ?? join(SPLAY, "corpus.local.json")
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as { apps: Record<string, CorpusApp> }).apps : {}
}

/** Where a copy goes. Each use has its own, so two can run side by side. */
export function copyOf(name: string, use = ""): string {
  return join(SPLAY, ".fixtures/engine", use ? `${name}-${use}` : name)
}

/** Copies with the system's own `cp`. On a Mac `-c` shares storage, so even `node_modules` takes a moment. */
function cp(how: "-R" | "-RL", from: string, to: string): void {
  execFileSync("cp", [process.platform === "darwin" ? `${how}c` : how, from, to])
}

/** Makes a fresh copy of an app and returns its folder, or null when the app isn't on this machine. */
export function clone(name: string, use = ""): string | null {
  const from = APPS[name]?.from
  if (!from || !existsSync(from)) return null
  const to = copyOf(name, use)
  rmSync(to, { recursive: true, force: true })
  copy(from, to, 0)
  // Tailwind's palette is read from the installed package
  const inner = APPS[name]?.app
  const tailwind = ["node_modules/tailwindcss", ...(inner ? [join(inner, "node_modules/tailwindcss")] : [])].find((path) => existsSync(join(from, path)))
  if (tailwind) {
    mkdirSync(join(to, dirname(tailwind)), { recursive: true })
    cp("-RL", join(from, tailwind), join(to, tailwind))
  }
  return to
}

/** Clones an app together with its installed packages, for checking types. Null when it isn't here or isn't installed. */
export function cloneInstalled(name: string, use: string): string | null {
  const from = APPS[name]?.from
  if (!from || !existsSync(join(from, "node_modules"))) return null
  const to = copyOf(name, use)
  rmSync(to, { recursive: true, force: true })
  copy(from, to, 0)
  for (const folder of ["", ...inside(from), ...inside(from).flatMap((name) => inside(join(from, name)).map((inner) => join(name, inner)))]) {
    if (existsSync(join(from, folder, "node_modules")) && existsSync(join(to, folder))) cp("-R", join(from, folder, "node_modules"), join(to, folder, "node_modules"))
  }
  return to
}

/** The folders in a folder that can hold a package. */
function inside(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).filter((entry) => entry.isDirectory() && !SKIP.test(entry.name)).map((entry) => entry.name)
}

/** Copies a folder, looking for things to leave out three levels deep, which covers monorepos. */
function copy(from: string, to: string, depth: number): void {
  mkdirSync(to, { recursive: true })
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    if (SKIP.test(entry.name) || entry.isSymbolicLink()) continue
    if (entry.isDirectory() && depth < 3) copy(join(from, entry.name), join(to, entry.name), depth + 1)
    else cp("-R", join(from, entry.name), join(to, entry.name))
  }
}
