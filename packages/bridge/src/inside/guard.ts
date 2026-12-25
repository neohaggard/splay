/**
 * Loaded with `--require` into the app's Expo process and every process it starts, before anything else runs.
 * It keeps three promises: nothing is written into the app's folder, the dev server only answers this machine's own pages
 * and tools, and the web target is on (as one page, without server rendering) whatever the app's config says.
 */
import { createHash } from "node:crypto"
import fs from "node:fs"
import http from "node:http"
import Module, { syncBuiltinESMExports } from "node:module"
import net from "node:net"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { isFromHere } from "../local.ts"
import { readInsideEnv, RUN_HEADER, type InsideEnv } from "./env.ts"

type AnyFunction = (...args: any[]) => any
type Patchable = Record<string, any>

// ---------- Writes ---------- //

/**
 * Sends every write under the app's folder to a parallel folder, and lets later reads of those paths see it.
 * The app's tools believe they wrote their caches and generated types; the app's folder never changes.
 */
class WriteGuard {
  readonly #root: string
  readonly #overlay: string
  /** The untouched functions, for use while the module itself is patched. */
  readonly #real = { existsSync: fs.existsSync, mkdirSync: fs.mkdirSync, copyFileSync: fs.copyFileSync, rmSync: fs.rmSync, statSync: fs.statSync }

  constructor(env: InsideEnv) {
    this.#root = env.guardRoot
    this.#overlay = env.overlay
  }

  /** Replaces the functions on `fs` and `fs.promises`, for both `require` and `import`. */
  install(): void {
    const targets: Patchable[] = [fs, fs.promises]
    for (const target of targets) {
      // Reads, which prefer the overlay's copy
      for (const name of ["readFile", "readFileSync", "stat", "statSync", "lstat", "lstatSync", "access", "accessSync", "exists", "existsSync", "readlink", "readlinkSync"]) {
        this.#patch(target, name, (args) => { args[0] = this.#forRead(args[0]) })
      }
      this.#patch(target, "realpath", (args) => { args[0] = this.#forRead(args[0]) })

      // Writes to one path
      for (const name of ["writeFile", "writeFileSync", "truncate", "truncateSync", "mkdtemp", "mkdtempSync"]) {
        this.#patch(target, name, (args) => { args[0] = this.#forWrite(args[0]) })
      }
      for (const name of ["appendFile", "appendFileSync", "chmod", "chmodSync", "utimes", "utimesSync", "lutimes", "lutimesSync", "chown", "chownSync"]) {
        this.#patch(target, name, (args) => { args[0] = this.#forWrite(args[0], true) })
      }
      for (const name of ["mkdir", "mkdirSync"]) {
        this.#patch(target, name, (args) => {
          // A folder that already exists for real must still say so
          const recursive = typeof args[1] === "object" && args[1]?.recursive
          if (recursive || !this.#real.existsSync(this.#text(args[0]) ?? "")) args[0] = this.#forWrite(args[0])
        })
      }

      // Opens, by flag
      for (const name of ["open", "openSync"]) {
        this.#patch(target, name, (args) => {
          const flags = typeof args[1] === "function" ? "r" : (args[1] ?? "r")
          args[0] = this.#writes(flags) ? this.#forWrite(args[0], !this.#truncates(flags)) : this.#forRead(args[0])
        })
      }

      // Two paths: the first is read, the second written
      for (const name of ["copyFile", "copyFileSync", "cp", "cpSync", "link", "linkSync"]) {
        this.#patch(target, name, (args) => { args[0] = this.#forRead(args[0]); args[1] = this.#forWrite(args[1]) })
      }
      for (const name of ["symlink", "symlinkSync"]) this.#patch(target, name, (args) => { args[1] = this.#forWrite(args[1]) })
      for (const name of ["rename", "renameSync"]) {
        this.#patch(target, name, (args) => { args[0] = this.#forWrite(args[0], true); args[1] = this.#forWrite(args[1]) })
      }

      // Removals only ever remove the overlay's copy
      for (const name of ["rm", "rmSync", "rmdir", "rmdirSync", "unlink", "unlinkSync"]) {
        this.#patch(target, name, (args) => {
          const overlaid = this.#overlaid(args[0])
          if (!overlaid) return
          if (!this.#real.existsSync(overlaid) && this.#real.existsSync(this.#text(args[0])!)) this.#standIn(overlaid, this.#text(args[0])!)
          args[0] = overlaid
        })
      }
    }
    syncBuiltinESMExports()
  }

  /** Wraps one function so its arguments are redirected first. Extra properties (`realpath.native`) are kept. */
  #patch(target: Patchable, name: string, redirect: (args: any[]) => void): void {
    const original = target[name] as AnyFunction | undefined
    if (typeof original !== "function") return
    const patched = function (this: unknown, ...args: any[]) {
      redirect(args)
      return original.apply(this, args)
    }
    target[name] = Object.assign(patched, original)
  }

  /** The path as text, or null for descriptors. */
  #text(value: unknown): string | null {
    if (typeof value === "string") return path.resolve(value)
    if (value instanceof URL && value.protocol === "file:") return fileURLToPath(value)
    if (Buffer.isBuffer(value)) return path.resolve(value.toString())
    return null
  }

  /** The overlay's path for one inside the app's folder, or null when it is somewhere else. */
  #overlaid(value: unknown): string | null {
    const text = this.#text(value)
    if (!text || (text !== this.#root && !text.startsWith(this.#root + path.sep))) return null
    return path.join(this.#overlay, path.relative(this.#root, text))
  }

  /** Where to read from: the overlay when it has a file there, since a folder there would hide the real one's contents. */
  #forRead<T>(value: T): T | string {
    const overlaid = this.#overlaid(value)
    if (!overlaid || !this.#real.existsSync(overlaid)) return value
    return this.#real.statSync(overlaid).isDirectory() && this.#real.existsSync(this.#text(value)!) ? value : overlaid
  }

  /** Where to write to. `keep` first copies the real file over, for writes that depend on what is there. */
  #forWrite<T>(value: T, keep = false): T | string {
    const overlaid = this.#overlaid(value)
    if (!overlaid) return value
    this.#real.mkdirSync(path.dirname(overlaid), { recursive: true })
    if (keep && !this.#real.existsSync(overlaid)) this.#standIn(overlaid, this.#text(value)!)
    return overlaid
  }

  /** Gives the overlay its own copy of a real file, or an empty folder for a real folder. */
  #standIn(overlaid: string, real: string): void {
    if (!this.#real.existsSync(real)) return
    this.#real.mkdirSync(path.dirname(overlaid), { recursive: true })
    if (this.#real.statSync(real).isDirectory()) this.#real.mkdirSync(overlaid, { recursive: true })
    else this.#real.copyFileSync(real, overlaid)
  }

  /** Whether open flags allow writing. */
  #writes(flags: string | number): boolean {
    if (typeof flags === "number") return (flags & (fs.constants.O_WRONLY | fs.constants.O_RDWR | fs.constants.O_CREAT | fs.constants.O_TRUNC)) !== 0
    return /[wa+]/.test(flags)
  }

  /** Whether open flags discard what was there. */
  #truncates(flags: string | number): boolean {
    return typeof flags === "number" ? (flags & fs.constants.O_TRUNC) !== 0 : flags.startsWith("w")
  }
}

// ---------- Network ---------- //

/** Makes every server that would listen on all interfaces listen on this machine only. */
class LoopbackOnly {
  /** Patches `listen`, which every HTTP and WebSocket server goes through. */
  static install(): void {
    const listen = net.Server.prototype.listen as AnyFunction
    const open = (host: unknown) => host === undefined || host === null || host === "" || ["::", "::1", "0.0.0.0", "localhost"].includes(host as string)
    net.Server.prototype.listen = function (this: net.Server, ...args: any[]) {
      if (typeof args[0] === "object" && args[0] && args[0].port !== undefined && open(args[0].host)) {
        args[0] = { ...args[0], host: "127.0.0.1" }
      } else if (typeof args[0] === "number" || (typeof args[0] === "string" && /^\d+$/.test(args[0]))) {
        if (typeof args[1] === "string") args[1] = open(args[1]) ? "127.0.0.1" : args[1]
        else args.splice(1, args[1] === undefined ? 1 : 0, "127.0.0.1")
      }
      return listen.apply(this, args)
    } as typeof net.Server.prototype.listen
  }
}

/**
 * Turns away websites that call Expo's own port. Metro sends the source of every save to any page that opens its socket.
 * Turns away another Splay as well, which can happen to have the wrong port, and would show this app as its own.
 */
class LocalCallersOnly {
  /** Patches how a server hears of requests and WebSockets, so no handler sees the ones refused. */
  static install(run: string): void {
    const emit = http.Server.prototype.emit as AnyFunction
    http.Server.prototype.emit = function (this: http.Server, event: string, ...args: any[]) {
      const headers = event === "request" || event === "upgrade" ? (args[0] as http.IncomingMessage).headers : null
      const caller = headers?.[RUN_HEADER]
      if (headers && (!isFromHere(headers) || (caller !== undefined && caller !== run))) {
        if (event === "request") (args[1] as http.ServerResponse).writeHead(403).end()
        else (args[1] as net.Socket).end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n")
        return true
      }
      // Proof of whose Expo this is, for Splay to look for
      if (event === "request" && caller !== undefined) (args[1] as http.ServerResponse).setHeader(RUN_HEADER, run)
      return emit.call(this, event, ...args)
    } as typeof http.Server.prototype.emit
  }
}

// ---------- Module hooks ---------- //

/** Calls back with every CommonJS module as it is loaded, and hands on whatever the callback returns. */
class ModuleHooks {
  static onLoad(change: (request: string, loaded: any) => any): void {
    const loader = Module as unknown as { _load: (request: string, parent: unknown, main: boolean) => any }
    const load = loader._load
    loader._load = (request, parent, main) => change(request, load.call(Module, request, parent, main))
  }
}

/** Lets Metro use files Splay writes while it runs, which its file index only notices a moment later. */
class FreshFiles {
  readonly #folder: string
  readonly #patched = new WeakSet<object>()

  constructor(env: InsideEnv) { this.#folder = env.generated + path.sep }

  /** Patches the hash lookup, the one place Metro insists on its index. */
  apply(loaded: any): void {
    const prototype = (loaded?.default ?? loaded)?.prototype as Patchable | undefined
    if (!prototype || this.#patched.has(prototype)) return
    this.#patched.add(prototype)
    const hash = (file: string) => createHash("sha1").update(fs.readFileSync(file)).digest("hex")
    const own = (file: string) => file.startsWith(this.#folder) && fs.existsSync(file)
    const { getOrComputeSha1, getSha1 } = prototype
    if (getOrComputeSha1) prototype.getOrComputeSha1 = async function (file: string) { return own(file) ? { sha1: hash(file) } : getOrComputeSha1.call(this, file) }
    if (getSha1) prototype.getSha1 = function (file: string) { return own(file) ? hash(file) : getSha1.call(this, file) }
  }
}

/**
 * Tells Metro its file watcher is live from the start. Newer versions prove it by writing a file into the app and waiting
 * to see it. Splay keeps that file out of the app, so it would never be seen, and every start would wait ten seconds.
 */
function trustWatcher(loaded: any): void {
  const watcher = loaded?.default ?? loaded?.NativeWatcher ?? loaded?.FallbackWatcher ?? loaded
  if (typeof watcher?.isLiveOnStart === "function") watcher.isLiveOnStart = () => true
}

/**
 * Stops Metro losing a save while it looks up the source lines of a console message. The lookup asks for the newest graph,
 * which hands it the change the screens were about to get, and they are told that nothing changed. The message came from
 * the code already running, so the graph as it stands is also the right one to look in.
 */
function keepChangesForScreens(loaded: any): void {
  const prototype = (loaded?.default ?? loaded)?.prototype as Patchable | undefined
  const lookUp = prototype?._explodedSourceMapForBundleOptions
  if (!prototype || typeof lookUp !== "function" || lookUp.splay) return
  const patched = function (this: any, ...args: unknown[]) {
    const bundler = Object.create(this._bundler, { updateGraph: { value: async (revision: unknown) => ({ revision }) } })
    return lookUp.apply(Object.create(this, { _bundler: { value: bundler } }), args)
  }
  prototype._explodedSourceMapForBundleOptions = Object.assign(patched, { splay: true })
}

/** What changed between two versions of the code, as Metro keeps it. */
interface Delta { added: Map<string, unknown>; modified: Map<string, unknown>; deleted: Set<string>; reset: boolean }

/**
 * Stops a page that loads just after a save from taking the save away from the screens already open. Asking for the bundle
 * moves the code on to its next version, and Metro then tells every open screen that the version it has was not found, so
 * they all load again. Here a version that was moved on from is remembered with what changed, and whoever still has it gets
 * those changes.
 */
function keepOldVersions(loaded: any): void {
  const prototype = (loaded?.default ?? loaded)?.prototype as Patchable | undefined
  if (!prototype || typeof prototype.updateGraph !== "function" || typeof prototype.getRevision !== "function" || prototype.updateGraph.splay) return
  const { updateGraph, getRevision } = prototype
  /** Old version → the next one, and what is different in it. */
  const moved = new Map<string, { revision: Patchable; delta: Delta }>()

  prototype.getRevision = function (id: string) {
    const next = moved.get(id)
    return getRevision.call(this, id) ?? (next && Promise.resolve({ ...next.revision, id }))
  }
  prototype.updateGraph = Object.assign(async function (this: any, from: Patchable, reset: boolean) {
    const changes: Delta[] = []
    let revision = from
    for (;;) {
      // Follow the versions this one was left for, then see whether there is something newer still
      for (let next = moved.get(revision.id); next; next = moved.get(revision.id)) { changes.push(next.delta); revision = next.revision }
      const newest = await updateGraph.call(this, revision, reset) as { revision: Patchable; delta: Delta }
      if (newest.delta.reset) return newest
      if (newest.revision.id !== revision.id) {
        moved.set(revision.id, newest)
        if (moved.size > 30) moved.delete(moved.keys().next().value!)
      // Someone else asked at the same time and was given the change
      } else if (moved.has(revision.id)) continue
      return changes.length ? { ...newest, delta: join([...changes, newest.delta]) } : newest
    }
  }, { splay: true })
}

/** Several changes, one after another, as one. */
function join(deltas: Delta[]): Delta {
  const all: Delta = { added: new Map(), modified: new Map(), deleted: new Set(), reset: false }
  for (const { added, modified, deleted } of deltas) {
    for (const [file, module] of added) (all.deleted.delete(file) ? all.modified : all.added).set(file, module)
    for (const [file, module] of modified) (all.added.has(file) ? all.added : all.modified).set(file, module)
    for (const file of deleted) {
      all.modified.delete(file)
      if (!all.added.delete(file)) all.deleted.add(file)
    }
  }
  return all
}

// ---------- App config ---------- //

/** Adjusts the app's config as Expo reads it, so the web target exists and is a single client-rendered page. */
class ConfigPatch {
  readonly #wrapped = new WeakMap<object, object>()

  /** The same exports with `getConfig` replaced. A copy, because compiled exports are read-only. */
  apply(exports: Patchable): object {
    const known = this.#wrapped.get(exports)
    if (known) return known
    const wrapped = Object.create(exports, {
      getConfig: { enumerable: true, value: (...args: unknown[]) => this.#adjust(exports.getConfig(...args)) },
    })
    this.#wrapped.set(exports, wrapped)
    return wrapped
  }

  /** Web on, Metro, one page; no server components or per-route bundles, which each frame would download again. */
  #adjust(config: Patchable): Patchable {
    const adjust = (exp: Patchable | undefined): Patchable | undefined => {
      if (!exp) return exp
      const { reactServerComponentRoutes, reactServerFunctions, baseUrl, ...experiments } = exp.experiments ?? {}
      return {
        ...exp,
        ...(exp.platforms && !exp.platforms.includes("web") ? { platforms: [...exp.platforms, "web"] } : {}),
        web: { ...exp.web, bundler: "metro", output: "single" },
        experiments,
        extra: { ...exp.extra, router: { ...exp.extra?.router, asyncRoutes: false } },
      }
    }
    return { ...config, exp: adjust(config.exp), ...(config.rootConfig?.expo ? { rootConfig: { ...config.rootConfig, expo: adjust(config.rootConfig.expo) } } : {}) }
  }
}

const env = readInsideEnv()
if (env) {
  new WriteGuard(env).install()
  LoopbackOnly.install()
  LocalCallersOnly.install(env.run)
  const config = new ConfigPatch()
  const freshFiles = new FreshFiles(env)
  ModuleHooks.onLoad((request, loaded) => {
    if (request === "@expo/config" && loaded?.getConfig) return config.apply(loaded)
    if (/(^|\/)(Native|Fallback)Watcher(\.js)?$/.test(request)) trustWatcher(loaded)
    if (/(^|\/)Server(\.js)?$/.test(request)) keepChangesForScreens(loaded)
    if (/(^|\/)IncrementalBundler(\.js)?$/.test(request)) keepOldVersions(loaded)
    if (/(^|\/)DependencyGraph(\.js)?$/.test(request)) freshFiles.apply(loaded)
    return loaded
  })
}
