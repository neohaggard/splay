import { chmodSync, existsSync, lstatSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import { basename, dirname, isAbsolute, join, sep } from "node:path"
import { hashSource } from "@splay/protocol"
import { EngineError } from "../errors.ts"
import { Layout } from "./layout.ts"
import { Resolver } from "./resolver.ts"
import { SourceFile } from "./source-file.ts"

/** Folders that never hold the app's own source. */
const SKIPPED = new Set(["node_modules", "ios", "android", "dist", "build", "web-build", "coverage", "Pods", "vendor", "__tests__", "__mocks__", "e2e"])

/** Files the engine reads as source. */
const SOURCE = /\.([cm]?[jt]sx?|css)$/
/** Source-like files that aren't part of the running app. */
const NOT_APP = /\.d\.ts$|\.(test|spec|stories)\.[jt]sx?$/

/** Places an edit may never touch, even inside the project. */
const FORBIDDEN = /(^|\/)(node_modules|\.git)(\/|$)|(^|\/)\.env[^/]*$/i

/** What a file looked like when it was last read, so a cheap `stat` tells whether to read it again. */
interface Stamp { mtime: bigint; size: bigint; inode: bigint }

/** A cached read. `parsed` stays empty until someone needs the tree. */
interface Entry { stamp: Stamp; text: string; hash: string; parsed?: SourceFile | EngineError }

/** One file of a write. Splay only changes files that exist: it never adds or deletes one. */
export interface TextChange { file: string; before: string; after: string }

/**
 * The project's files. Reads are cached and re-checked against the disk; edits are built up in memory
 * with `stage`, and reach the disk only through `write`, all together or not at all.
 */
export class Workspace {
  readonly layout: Layout
  readonly resolver: Resolver
  private readonly cache = new Map<string, Entry>()
  /** Edited files not yet on disk. Null marks a file about to be removed. */
  private staged: Map<string, Entry> | null = null
  private known: string[] | null = null
  /** Called with the old version of a parsed file when a newer one takes its place, and whether Splay wrote that one. */
  onReplace: ((old: SourceFile, bySplay: boolean) => void) | null = null
  private saving = false
  /** Files touched by the last draft, kept or not. */
  drafted: string[] = []
  /** Files already checked against the disk since `tick`. */
  private checked = new Set<string>()

  /** Opens the project at `root`. */
  constructor(root: string) {
    this.layout = new Layout(root)
    this.resolver = new Resolver(this.layout, (file) => this.source(file))
  }

  // ---------- Reading ---------- //

  /** Starts a new look at the disk. Within one tick each file is checked only once. */
  tick(): void {
    this.checked.clear()
  }

  /** A file's text, or null when it doesn't exist. */
  text(file: string): string | null {
    return this.entry(file)?.text ?? null
  }

  /** The hash of a file's text, or null when it doesn't exist. */
  hash(file: string): string | null {
    return this.entry(file)?.hash ?? null
  }

  /** A parsed file, or null when it's missing or isn't JavaScript. Broken files are null too; see `require`. */
  source(file: string): SourceFile | null {
    const parsed = this.parsed(file)
    return parsed instanceof SourceFile ? parsed : null
  }

  /** Whether a file that was read has a syntax error now. */
  hasBroken(): boolean {
    return [...this.cache.values()].some((entry) => entry.parsed instanceof EngineError)
  }

  /** A parsed file that has to be there. Throws a readable refusal otherwise. */
  require(file: string): SourceFile {
    this.locate(file)
    const parsed = this.parsed(file)
    if (parsed instanceof EngineError) throw parsed
    if (!parsed) throw new EngineError("missing", `${file} isn't there any more.`)
    return parsed
  }

  /** Every source file of the app and the local packages it uses, sorted. */
  files(): string[] {
    if (this.known) return this.known
    const found: string[] = []
    const visit = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.name.startsWith(".") || SKIPPED.has(entry.name)) continue
        const path = join(dir, entry.name)
        if (entry.isDirectory()) visit(path)
        else if (entry.isFile() && SOURCE.test(entry.name) && !NOT_APP.test(entry.name)) found.push(this.layout.relative(path))
      }
    }
    for (const dir of [this.layout.app, ...this.layout.packages.map((local) => local.dir)]) if (existsSync(dir)) visit(dir)
    return (this.known = [...new Set(found)].sort())
  }

  /** Source files that can hold components and logic. */
  scripts(): string[] {
    return this.files().filter((file) => !file.endsWith(".css"))
  }

  /** Forgets the list of files, after some appeared or went. */
  relist(): void {
    this.known = null
    this.resolver.reset()
  }

  /** True when the engine would read this file as part of the app. */
  isSource(file: string): boolean {
    return SOURCE.test(file) && !NOT_APP.test(file) && !file.split("/").some((part) => SKIPPED.has(part) || (part.startsWith(".") && part !== ".."))
  }

  /**
   * Compares the cache with the disk and drops what is out of date.
   * Returns the files whose content really changed, so the engine's own writes don't show up.
   */
  refresh(files: string[]): string[] {
    const changed: string[] = []
    for (const file of files) {
      const before = this.cache.get(file)
      this.checked.delete(file)
      const after = this.entry(file)
      if (before?.hash === after?.hash) continue
      changed.push(file)
      // A file that came or went changes what imports resolve to
      if (!before !== !after) this.relist()
    }
    return changed
  }

  /** The current cache entry for a file, read again if the disk moved on. */
  private entry(file: string): Entry | null {
    const staged = this.staged?.get(file)
    if (staged !== undefined) return staged
    const cached = this.cache.get(file)
    if (cached && this.checked.has(file)) return cached

    const path = join(this.layout.app, file)
    const stamp = stampOf(path)
    if (!stamp) {
      this.cache.delete(file)
      return null
    }
    this.checked.add(file)
    if (cached && cached.stamp.mtime === stamp.mtime && cached.stamp.size === stamp.size && cached.stamp.inode === stamp.inode) return cached
    const text = readFileSync(path, "utf8")
    const hash = hashSource(text)
    // Saving without changing anything keeps the parsed tree
    const entry: Entry = cached?.hash === hash ? { ...cached, stamp } : { stamp, text, hash }
    if (cached && cached.hash !== hash && cached.parsed instanceof SourceFile) this.onReplace?.(cached.parsed, this.saving)
    this.cache.set(file, entry)
    return entry
  }

  /** Parses an entry once and remembers the outcome, good or bad. */
  private parsed(file: string): SourceFile | EngineError | null {
    if (!/\.[cm]?[jt]sx?$/.test(file)) return null
    const entry = this.entry(file)
    if (!entry) return null
    if (!entry.parsed) {
      try {
        entry.parsed = new SourceFile(file, entry.text)
      } catch (error) {
        if (!(error instanceof EngineError)) throw error
        entry.parsed = error
      }
    }
    return entry.parsed
  }

  // ---------- Staging ---------- //

  /**
   * Runs `work` with edits kept in memory, and returns what it changed. Reads inside see the edits.
   * Whether it succeeds or throws, the project is back as it was; pass the result to `write` to keep it.
   */
  draft<T>(work: () => T): { result: T; changes: TextChange[] } {
    this.staged = new Map()
    try {
      const result = work()
      const changes: TextChange[] = []
      for (const [file, entry] of this.staged) {
        const before = this.disk(file)
        if (before === null) throw new EngineError("missing", `${file} isn't there any more.`)
        if (before !== entry.text) changes.push({ file, before, after: entry.text })
      }
      return { result, changes }
    } finally {
      this.drafted = [...this.staged.keys()]
      this.staged = null
    }
  }

  /** Changes a file in the current draft. Code that no longer parses is refused here, before it can go any further. */
  stage(file: string, text: string): void {
    if (!this.staged) throw new Error("stage() outside a draft")
    this.locate(file)
    const entry: Entry = { stamp: { mtime: 0n, size: 0n, inode: 0n }, text, hash: hashSource(text) }
    if (/\.[cm]?[jt]sx?$/.test(file)) entry.parsed = new SourceFile(file, entry.text)
    this.staged.set(file, entry)
  }

  /** A file's text on disk, ignoring the draft. */
  private disk(file: string): string | null {
    const staged = this.staged
    this.staged = null
    try {
      return this.text(file)
    } finally {
      this.staged = staged
    }
  }

  // ---------- Writing ---------- //

  /** The absolute path of a file, after checking that it is really inside the project and may be edited. */
  locate(file: string): string {
    const outside = (): never => {
      throw new EngineError("outside", `${file} is outside this project, so Splay won't touch it.`)
    }
    if (!file || file.includes("\0") || isAbsolute(file) || file.includes("\\")) outside()
    const path = join(this.layout.app, file)
    const inside = (absolute: string): boolean => absolute.startsWith(this.layout.workspace + sep)
    if (!inside(path)) outside()
    const relative = path.slice(this.layout.workspace.length + 1).split(sep).join("/")
    if (FORBIDDEN.test(relative)) throw new EngineError("outside", `Splay doesn't edit ${basename(file)}: it belongs to ${/\.env/.test(relative) ? "your secrets" : "your tools"}, not to your app's source.`)

    // Follow links on the part that exists, so a link can't lead out
    let existing = path
    while (!existsSync(existing) && !isLink(existing)) existing = dirname(existing)
    let real: string
    try {
      // The name as it is on disk: most Macs take NODE_MODULES for node_modules
      real = realpathSync.native(existing)
    } catch {
      return outside()
    }
    if (real !== this.layout.workspace && !inside(real)) outside()
    if (FORBIDDEN.test(real.slice(this.layout.workspace.length + 1).split(sep).join("/"))) outside()
    return existing === path ? real : path
  }

  /**
   * Writes a set of files, all or none. Each is written beside its target and renamed into place, so a reader
   * never sees half a file. Refuses when a file no longer holds the `before` the change was made from.
   */
  write(changes: TextChange[]): void {
    const ready: { file: string; path: string; temp: string; before: Buffer; mode: number; stamp: Stamp }[] = []
    const changed = (file: string): never => { throw new EngineError("conflict", `${file} changed while Splay was editing it.`, "Try again.") }
    let applied = 0
    try {
      // Check everything and write the new versions next to the old ones
      for (const change of changes) {
        const path = this.locate(change.file)
        const stamp = stampOf(path) ?? changed(change.file)
        const before = readFileSync(path)
        if (before.toString("utf8") !== change.before) changed(change.file)
        if (!before.equals(Buffer.from(change.before, "utf8"))) throw new EngineError("refused", `${change.file} isn't saved as UTF-8, so editing it could damage other characters.`, "Save it as UTF-8 in your editor first.")
        const mode = statSync(path).mode
        if (!(mode & 0o200)) throw new EngineError("refused", `${change.file} is read-only.`, "Make it writable first, if you meant to change it.")
        const temp = join(dirname(path), `.${basename(path)}.${process.pid}-${Math.random().toString(36).slice(2, 8)}.tmp`)
        ready.push({ file: change.file, path, temp, before, mode, stamp })
        writeFileSync(temp, change.after, { mode, encoding: "utf8" })
        chmodSync(temp, mode)
      }
      // Swap them in
      for (const item of ready) {
        // Someone may have saved while the others were being written, so look once more right before
        const now = stampOf(item.path)
        if (now?.mtime !== item.stamp.mtime || now.size !== item.stamp.size || now.inode !== item.stamp.inode) changed(item.file)
        renameSync(item.temp, item.path)
        applied++
      }
    } catch (error) {
      // Put back whatever was already swapped, and leave no temporary files
      for (const item of ready.slice(0, applied)) writeFileSync(item.path, item.before, { mode: item.mode })
      for (const item of ready.slice(applied)) rmSync(item.temp, { force: true })
      if (error instanceof EngineError) throw error
      throw new EngineError("refused", `Splay couldn't save: ${error instanceof Error ? error.message : String(error)}`, "Nothing was changed. Check the file's permissions and free space.")
    } finally {
      this.tick()
    }

    // Remember the new versions so they aren't mistaken for outside changes
    this.saving = true
    for (const change of changes) this.entry(change.file)
    this.saving = false
  }
}

/** What tells one version of a file from the next without reading it, or null when there is no such file. */
function stampOf(path: string): Stamp | null {
  const stat = statSync(path, { bigint: true, throwIfNoEntry: false })
  return stat?.isFile() ? { mtime: stat.mtimeNs, size: stat.size, inode: stat.ino } : null
}

/** True for a link, even one that points nowhere. */
function isLink(path: string): boolean {
  try {
    return lstatSync(path).isSymbolicLink()
  } catch {
    return false
  }
}
