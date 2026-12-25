import { createHash } from "node:crypto"
import http from "node:http"

export interface BuiltBundle { status: number; type: string; etag: string; body: Buffer }

/**
 * Holds each bundle Metro has built until the code changes. Without it, twenty frames opening together would make Metro
 * write the same ten megabytes twenty times, and the browser could never reuse the compiled code.
 */
export class BundleStore {
  readonly #expo: { url: string; headers: Record<string, string> }
  readonly #built = new Map<string, Promise<BuiltBundle>>()

  #version = 1
  readonly #waiting = new Set<() => void>()

  /** `expo` is read at each build, since its port is only settled once it runs. */
  constructor(expo: { url: string; headers: Record<string, string> }) { this.#expo = expo }

  /** Goes up with every change to the code. */
  get version(): number { return this.#version }

  /** The bundle at a path, built at most once per change. `onProgress` hears from the build it starts. */
  get(path: string, onProgress?: (done: number, total: number) => void): Promise<BuiltBundle> {
    const known = this.#built.get(path)
    if (known) return known
    const building = this.#build(path, onProgress)
    this.#built.set(path, building)
    // A failure isn't kept: the next request tries again
    const forget = () => { if (this.#built.get(path) === building) this.#built.delete(path) }
    building.then((bundle) => { if (bundle.status !== 200) forget() }, forget)
    return building
  }

  /** Forgets everything, after a change. */
  clear(): void {
    this.#built.clear()
    this.#version++
    for (const tell of this.#waiting) tell()
    this.#waiting.clear()
  }

  /** Calls back once the version is past a number. Returns a function that gives up. */
  onceAfter(version: number, tell: () => void): () => void {
    if (this.#version > version) tell()
    else this.#waiting.add(tell)
    return () => this.#waiting.delete(tell)
  }

  /** Asks Metro for a multipart answer, which reports progress before the bundle itself. */
  #build(path: string, onProgress?: (done: number, total: number) => void): Promise<BuiltBundle> {
    return new Promise((resolve, reject) => {
      const request = http.get(this.#expo.url + path, { headers: { accept: "multipart/mixed", ...this.#expo.headers } }, (response) => {
        const chunks: Buffer[] = []
        response.on("data", (chunk: Buffer) => {
          chunks.push(chunk)
          if (onProgress && chunk.length < 2000) {
            const progress = /"done":(\d+),"total":(\d+)/.exec(chunk.toString("latin1"))
            if (progress) onProgress(Number(progress[1]), Number(progress[2]))
          }
        })
        response.on("error", reject)
        response.on("end", () => {
          const { status, type, body } = this.#lastPart(Buffer.concat(chunks), response)
          resolve({ status, type, body, etag: `"${createHash("sha1").update(body).digest("base64url")}"` })
        })
      })
      request.on("error", reject)
    })
  }

  /** The bundle out of a multipart answer, or the whole answer when Metro didn't send one. */
  #lastPart(all: Buffer, response: http.IncomingMessage): { status: number; type: string; body: Buffer } {
    const type = String(response.headers["content-type"] ?? "application/javascript")
    const boundary = /boundary="?([^";]+)"?/.exec(type)?.[1]
    if (!type.startsWith("multipart/") || !boundary) return { status: response.statusCode ?? 200, type, body: all }

    const end = all.lastIndexOf(`\r\n--${boundary}--`)
    const start = all.lastIndexOf(`--${boundary}\r\n`, end - 1)
    const split = all.indexOf("\r\n\r\n", start)
    const headers = all.subarray(start, split).toString("latin1")
    const header = (name: string) => new RegExp(`^${name}:\\s*(.+)$`, "im").exec(headers)?.[1]?.trim()
    return { status: Number(header("X-Http-Status") ?? 200), type: header("Content-Type") ?? "application/javascript", body: all.subarray(split + 4, end) }
  }
}
