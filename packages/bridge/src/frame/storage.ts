import { config } from "./config.ts"

/** A value that JSON can't hold, written as `{ $: kind, v: data }`. */
type Packed = null | boolean | number | string | Packed[] | { $: string; v: Packed } | { [key: string]: Packed }

interface StoredDatabase { name: string; version: number; stores: { name: string; keyPath: string | string[] | null; autoIncrement: boolean; indexes: { name: string; keyPath: string | string[]; unique: boolean; multiEntry: boolean }[]; rows: { key: Packed; value: Packed }[] }[] }

/** Everything an app keeps in the browser. */
export interface Seed { path: string; local: Record<string, string>; session: Record<string, string>; cookies: string[]; databases: StoredDatabase[]; files: { path: string; data: string }[] }

/** Where a frame notes which seed it started from. */
const MARK = "splay:seed"
/** Where a tab keeps the sheet it was opened with. Not the app's, so never copied or cleared. */
export const SHEET_KEY = "__splay_sheet"

/**
 * Copies an app's saved state out of one frame and into the others: local and session storage, cookies, IndexedDB and
 * private files (where expo-sqlite keeps its databases). It knows nothing about any app, so whatever a person did to get
 * past onboarding or a sign-in is what gets copied.
 */
export class SavedState {
  /** Reads everything this frame has saved. */
  static async capture(): Promise<Seed> {
    await SavedState.#background()
    return {
      path: location.pathname + location.search,
      local: SavedState.#entries(localStorage), session: SavedState.#entries(sessionStorage),
      cookies: document.cookie ? document.cookie.split("; ") : [],
      databases: await SavedState.#readDatabases(), files: await SavedState.#readFiles(),
    }
  }

  /** Puts the app in the background for a moment, which is when many apps write what they hold in memory. */
  static async #background(): Promise<void> {
    const say = (state: "hidden" | "visible") => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state })
      Object.defineProperty(document, "hidden", { configurable: true, get: () => state === "hidden" })
      document.dispatchEvent(new Event("visibilitychange", { bubbles: true }))
    }
    say("hidden")
    await new Promise((resolve) => setTimeout(resolve, 400))
    say("visible")
    Reflect.deleteProperty(document, "visibilityState")
    Reflect.deleteProperty(document, "hidden")
  }

  /**
   * Lets the app keep cookies. The studio is another site than its frames, and a browser drops a framed page's cookies
   * unless they say they are meant for that.
   */
  static allowCookies(): void {
    const { get, set } = Object.getOwnPropertyDescriptor(Document.prototype, "cookie")!
    Object.defineProperty(document, "cookie", {
      configurable: true,
      get: () => get!.call(document) as string,
      set: (cookie: string) => set!.call(document, `${cookie.replace(/;\s*(samesite=\w+|secure)\b/gi, "")}; SameSite=None; Secure`),
    })
  }

  /** Before the app loads: replaces this frame's storage with the project's seed, once per version of it. */
  static async prepare(): Promise<void> {
    const wanted = config.seed ?? "none"
    if ((localStorage.getItem(MARK) ?? "none") === wanted) return
    const seed = config.seed ? ((await fetch(`${config.shared}/__splay/seed?v=${config.seed}`).then((r) => r.json())) as Seed) : null
    await SavedState.#clear()
    if (seed) {
      for (const [key, value] of Object.entries(seed.local)) localStorage.setItem(key, value)
      for (const [key, value] of Object.entries(seed.session)) sessionStorage.setItem(key, value)
      for (const cookie of seed.cookies) document.cookie = `${cookie}; path=/`
      for (const database of seed.databases) await SavedState.#writeDatabase(database)
      await SavedState.#writeFiles(seed.files)
    }
    localStorage.setItem(MARK, wanted)
  }

  static #entries(storage: Storage): Record<string, string> {
    return Object.fromEntries(Object.entries(storage).filter(([key]) => key !== MARK && key !== SHEET_KEY))
  }

  static async #clear(): Promise<void> {
    localStorage.clear()
    const sheet = sessionStorage.getItem(SHEET_KEY)
    sessionStorage.clear()
    if (sheet) sessionStorage.setItem(SHEET_KEY, sheet)
    for (const cookie of document.cookie.split("; ")) document.cookie = `${cookie.split("=")[0]}=; path=/; max-age=0`
    for (const { name } of (await indexedDB.databases?.()) ?? []) if (name) await done(indexedDB.deleteDatabase(name))
    const root = await navigator.storage?.getDirectory?.().catch(() => null)
    if (root) for await (const name of root.keys()) await root.removeEntry(name, { recursive: true }).catch(() => {})
  }

  // ---------- IndexedDB ---------- //

  static async #readDatabases(): Promise<StoredDatabase[]> {
    const found: StoredDatabase[] = []
    for (const { name, version } of (await indexedDB.databases?.()) ?? []) {
      if (!name) continue
      const database = await done(indexedDB.open(name))
      const stored: StoredDatabase = { name, version: version ?? 1, stores: [] }
      for (const storeName of database.objectStoreNames) {
        const store = database.transaction(storeName).objectStore(storeName)
        const [keys, values] = await Promise.all([done(store.getAllKeys()), done(store.getAll())])
        stored.stores.push({
          name: storeName, keyPath: store.keyPath as string | string[] | null, autoIncrement: store.autoIncrement,
          indexes: [...store.indexNames].map((index) => { const { name, keyPath, unique, multiEntry } = store.index(index); return { name, keyPath: keyPath as string | string[], unique, multiEntry } }),
          rows: await Promise.all(keys.map(async (key, at) => ({ key: await pack(key), value: await pack(values[at]) }))),
        })
      }
      database.close()
      found.push(stored)
    }
    return found
  }

  static async #writeDatabase({ name, version, stores }: StoredDatabase): Promise<void> {
    const request = indexedDB.open(name, version)
    request.onupgradeneeded = () => {
      for (const store of stores) {
        const made = request.result.createObjectStore(store.name, { keyPath: store.keyPath, autoIncrement: store.autoIncrement })
        for (const index of store.indexes) made.createIndex(index.name, index.keyPath, index)
        for (const { key, value } of store.rows) store.keyPath === null ? made.put(unpack(value), unpack(key) as IDBValidKey) : made.put(unpack(value))
      }
    }
    ;(await done(request)).close()
  }

  // ---------- Private files ---------- //

  static async #readFiles(): Promise<Seed["files"]> {
    const files: Seed["files"] = []
    const visit = async (folder: FileSystemDirectoryHandle, at: string): Promise<void> => {
      for await (const [name, handle] of folder.entries()) {
        const path = `${at}${name}`
        if (handle.kind === "directory") await visit(handle as FileSystemDirectoryHandle, `${path}/`)
        else files.push({ path, data: toBase64(await (await (handle as FileSystemFileHandle).getFile()).arrayBuffer()) })
      }
    }
    const root = await navigator.storage?.getDirectory?.().catch(() => null)
    if (root) await visit(root, "")
    return files
  }

  static async #writeFiles(files: Seed["files"]): Promise<void> {
    if (!files.length) return
    const root = await navigator.storage.getDirectory()
    for (const { path, data } of files) {
      const parts = path.split("/")
      let folder = root
      for (const part of parts.slice(0, -1)) folder = await folder.getDirectoryHandle(part, { create: true })
      const writer = await (await folder.getFileHandle(parts.at(-1)!, { create: true })).createWritable()
      await writer.write(fromBase64(data))
      await writer.close()
    }
  }
}

// ---------- Values ---------- //

/** Waits for an IndexedDB request. */
function done<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
    if (request instanceof IDBOpenDBRequest) request.onblocked = () => reject(new Error("The app is still using its database."))
  })
}

function toBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer)
  let text = ""
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(text)
}

const fromBase64 = (text: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(text), (c) => c.charCodeAt(0))

/** Makes a stored value safe for JSON, keeping the kinds apps really store. Anything else is dropped. */
async function pack(value: unknown): Promise<Packed> {
  if (value === null || typeof value === "string" || typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value))) return value
  if (value === undefined) return { $: "undefined", v: null }
  if (typeof value === "number" || typeof value === "bigint") return { $: typeof value, v: String(value) }
  if (value instanceof Date) return { $: "date", v: value.getTime() }
  if (value instanceof ArrayBuffer) return { $: "buffer", v: toBase64(value) }
  if (ArrayBuffer.isView(value)) return { $: value.constructor.name, v: toBase64(value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength) as ArrayBuffer) }
  if (value instanceof Blob) return { $: "blob", v: [value.type, toBase64(await value.arrayBuffer())] }
  if (value instanceof Map) return { $: "map", v: await pack([...value]) }
  if (value instanceof Set) return { $: "set", v: await pack([...value]) }
  if (Array.isArray(value)) return Promise.all(value.map(pack))
  if (typeof value !== "object") return null
  const entries = await Promise.all(Object.entries(value).map(async ([key, item]) => [key, await pack(item)] as const))
  const packed = Object.fromEntries(entries)
  return "$" in packed ? { $: "object", v: Object.entries(packed) as unknown as Packed } : packed
}

function unpack(value: Packed): unknown {
  if (value === null || typeof value !== "object") return value
  if (Array.isArray(value)) return value.map(unpack)
  if (!("$" in value) || typeof value.$ !== "string") return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, unpack(item as Packed)]))
  const { $: kind, v } = value as { $: string; v: any }
  switch (kind) {
    case "undefined": return undefined
    case "number": return Number(v)
    case "bigint": return BigInt(v)
    case "date": return new Date(v)
    case "buffer": return fromBase64(v).buffer
    case "blob": return new Blob([fromBase64(v[1])], { type: v[0] })
    case "map": return new Map(unpack(v) as [unknown, unknown][])
    case "set": return new Set(unpack(v) as unknown[])
    case "object": return Object.fromEntries((v as [string, Packed][]).map(([key, item]) => [key, unpack(item)]))
    default: {
      const View = (globalThis as any)[kind] as (new (buffer: ArrayBuffer) => unknown) | undefined
      return View ? new View(fromBase64(v).buffer) : null
    }
  }
}
