/** What every run of the whole product needs: an app to open, and the studio as a person uses it. */
import { cpSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs"
import { join, relative, resolve } from "node:path"
import { expect as playwrightExpect, type Page } from "@playwright/test"

export const repo = resolve(import.meta.dirname, "../..")
export const TODAY = "src/app/(tabs)/(today)/index.tsx"
/** Saves show in about a second. This checks that they show at all, so it is patient with a busy computer. */
export const expect = playwrightExpect.configure({ timeout: 15_000 })
/** Lines that mean nothing here: Metro's own, and a question about an element that changed while it was asked (409), which is asked again. */
const USUAL = /Disconnected from Metro|net::ERR_|WebSocket connection to|status of 409/

/** A copy of the sample, as someone's own app. */
export class AppCopy {
  readonly folder: string

  constructor(folder: string) {
    this.folder = folder
    cpSync(join(repo, "examples/shoal"), folder, { recursive: true, filter: (from) => !/\/(node_modules|\.expo|dist)$/.test(from) })
    // Its packages are only read, so they needn't be copied. Every run also proves that apps sharing them don't mix
    symlinkSync(join(repo, "examples/shoal/node_modules"), join(folder, "node_modules"))
  }

  read(file: string): string { return readFileSync(join(this.folder, file), "utf8") }
  write(file: string, text: string): void { writeFileSync(join(this.folder, file), text) }

  /** Every file of the app with its text. */
  files(): Record<string, string> {
    const walk = (folder: string): string[] => readdirSync(folder, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? (entry.name === ".expo" ? [] : walk(join(folder, entry.name))) : entry.isSymbolicLink() ? [] : [join(folder, entry.name)]))
    // Splay saves into a file beside the real one and renames it, so that one can be gone by the time it is read
    const text = (file: string) => { try { return readFileSync(file, "base64") } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error } }
    return Object.fromEntries(walk(this.folder).sort().flatMap((file) => { const now = text(file); return now === undefined ? [] : [[relative(this.folder, file), now]] }))
  }
}

/** The studio in a browser or the app, used the way a person does. */
export class Studio {
  readonly problems: string[] = []
  readonly page: Page

  constructor(page: Page) {
    this.page = page
    page.on("pageerror", (error) => this.problems.push(error.message))
    page.on("console", (message) => { if (message.type() === "error" && !USUAL.test(message.text())) this.problems.push(message.text()) })
  }

  get settings() { return this.page.getByRole("complementary", { name: "Settings" }) }
  get heading() { return this.settings.getByRole("heading", { level: 2 }) }
  get changes() { return this.page.locator("[data-changes]") }
  screen(id: string) { return this.page.locator(`[data-board="${id}"]`) }
  /** What the running app draws in one screen. */
  inside(id: string) { return this.screen(id).locator("iframe").contentFrame() }

  async ready(): Promise<void> { await expect(this.page.locator(".board[data-up]")).toHaveCount(16, { timeout: 90_000 }) }
  async zoomTo(id: string): Promise<void> { await this.page.locator(`[data-screen-row="${id}"]`).dblclick(); await this.page.waitForTimeout(800) }

  /** Presses some words on a screen, wherever they are. */
  async press(id: string, words: string, how: "click" | "deep" | "double" = "click"): Promise<void> {
    const box = (await this.inside(id).getByText(words, { exact: true }).first().boundingBox())!
    const at = [box.x + Math.min(box.width / 2, 40), box.y + box.height / 2] as const
    if (how === "deep") await this.page.keyboard.down("Meta")
    await (how === "double" ? this.page.mouse.dblclick(...at) : this.page.mouse.click(...at))
    if (how === "deep") await this.page.keyboard.up("Meta")
  }

  async undo(): Promise<void> { await this.page.keyboard.press("Meta+z") }
}

/** Asks again until there is an answer. */
export async function until<T>(ask: () => T | undefined | false | null, what: string | (() => string), patience = 30_000): Promise<T> {
  for (const deadline = Date.now() + patience; Date.now() < deadline; await new Promise((done) => setTimeout(done, 50))) {
    const answer = ask()
    if (answer) return answer
  }
  throw new Error(`Waited for ${typeof what === "string" ? what : what()}`)
}
