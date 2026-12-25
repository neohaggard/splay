import { createHash } from "node:crypto"
import fs from "node:fs"
import path from "node:path"

/**
 * What an app has saved in the browser, captured from one frame and given to all of them, so screens behind onboarding
 * or a sign-in open directly. It stays on this machine, readable only by its owner, because it can hold a session.
 */
export class SeedStore {
  readonly #file: string
  #text = "null"

  constructor(folder: string) {
    this.#file = path.join(folder, "seed.json")
    if (fs.existsSync(this.#file)) this.#text = fs.readFileSync(this.#file, "utf8")
  }

  /** The capture as JSON, or `null`. */
  get text(): string { return this.#text }
  /** Changes whenever the capture does, so each frame knows whether it has the latest. */
  get version(): string | null { return this.#text === "null" ? null : createHash("sha1").update(this.#text).digest("hex").slice(0, 12) }

  /** Saves a capture made by a frame. `null` goes back to empty storage. */
  save(seed: unknown): void {
    this.#text = JSON.stringify(seed ?? null)
    fs.mkdirSync(path.dirname(this.#file), { recursive: true })
    if (seed == null) fs.rmSync(this.#file, { force: true })
    else fs.writeFileSync(this.#file, this.#text, { mode: 0o600 })
  }
}
