/**
 * The few parts of `node:fs` that Splay's engine uses, over files held in memory. The engine itself is unchanged: it
 * reads, checks and writes the way it does on a disk, and the disk is this page.
 */

interface File { bytes: Uint8Array; changed: bigint; id: bigint }

const files = new Map<string, File>()
let count = 0n

const missing = (path: string): never => { throw Object.assign(new Error(`ENOENT: no such file or directory, '${path}'`), { code: "ENOENT" }) }
const isFolder = (path: string): boolean => path === "/" || [...files.keys()].some((file) => file.startsWith(`${path}/`))
const put = (path: string, bytes: Uint8Array): void => { files.set(path, { bytes, changed: ++count, id: files.get(path)?.id ?? ++count }) }

/** The part of Node's `Buffer` the engine compares files with. */
class Bytes extends Uint8Array {
  equals(other: Uint8Array): boolean { return this.length === other.length && this.every((byte, index) => byte === other[index]) }
  override toString(): string { return new TextDecoder().decode(this) }
}
Object.assign(globalThis, { Buffer: { from: (text: string) => new Bytes(new TextEncoder().encode(text)) } })
;(globalThis as { process?: unknown }).process ??= { pid: 1, env: {}, platform: "browser" }

/** Fills the disk. */
export const mount = (root: string, texts: Record<string, string>): void => { for (const [file, text] of Object.entries(texts)) put(`${root}/${file}`, new TextEncoder().encode(text)) }

export const existsSync = (path: string): boolean => files.has(path) || isFolder(path)
export const realpathSync = Object.assign((path: string): string => (existsSync(path) ? path : missing(path)), { native: (path: string): string => realpathSync(path) })
export function readFileSync(path: string, encoding?: string): string | Bytes {
  const file = files.get(path) ?? missing(path)
  return encoding ? new TextDecoder().decode(file.bytes) : new Bytes(file.bytes)
}
export const writeFileSync = (path: string, data: string | Uint8Array): void => put(path, typeof data === "string" ? new TextEncoder().encode(data) : data)
export const renameSync = (from: string, to: string): void => { put(to, (files.get(from) ?? missing(from)).bytes); files.delete(from) }
export const rmSync = (path: string): void => { files.delete(path) }
export const mkdirSync = (): void => {}
export const chmodSync = (): void => {}

export function statSync(path: string, { throwIfNoEntry = true }: { bigint?: boolean; throwIfNoEntry?: boolean } = {}) {
  const file = files.get(path)
  if (!file && !isFolder(path)) { if (throwIfNoEntry) missing(path); return undefined }
  return { isFile: () => !!file, isDirectory: () => !file, isSymbolicLink: () => false, mode: 0o644, mtimeNs: file?.changed ?? 0n, size: BigInt(file?.bytes.length ?? 0), ino: file?.id ?? 0n }
}
export const lstatSync = statSync

export function readdirSync(path: string) {
  const inside = new Map<string, boolean>()
  for (const file of files.keys()) {
    if (!file.startsWith(`${path}/`)) continue
    const [name, ...rest] = file.slice(path.length + 1).split("/")
    inside.set(name!, rest.length > 0)
  }
  return [...inside].map(([name, folder]) => ({ name, isDirectory: () => folder, isFile: () => !folder, isSymbolicLink: () => false }))
}

/** The page changes files only through the engine, so there is nothing to watch. */
export const watch = () => ({ close() {}, on() {} })
