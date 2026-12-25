import { createHash } from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { Preview, type PreviewOptions } from "../../src/index.ts"
import type { Screen } from "./Canvas.ts"

const repository = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..")

/** Something a person does to get past what an app shows first: a `testID` to tap, words to press or type, a pause, a path to arrive at. */
export type Step = { tap: string } | { press: string } | { type: string } | { wait: number } | { path: string }

/** An app the tests run. */
export interface TestApp {
  name: string
  /** Where it is copied from, and the app's own folder inside that. */
  from: string
  app?: string
  /** Screens to open, words that must be on each, and the screen a sheet belongs to. */
  screens: { path: string; over?: string; text: string }[]
  /** More paths, for measuring a fuller canvas. */
  more?: string[]
  /** A file most screens use, to measure a save. */
  save: string
  begin?: Step[]
}

/** The sample app everyone has. */
const SHOAL: TestApp = {
  name: "shoal", from: path.join(repository, "examples/shoal"), save: "src/components/text.tsx",
  screens: [
    { path: "/", text: "Get in" }, { path: "/tides", text: "1.4 m" }, { path: "/crew", text: "Merrin Coast crew" }, { path: "/seasons", text: "41 swims" }, { path: "/spots", text: "Spots" }, { path: "/welcome", text: "Choose your cap" },
    { path: "/cap", text: "Pick a cap" }, { path: "/settings", text: "Your cap" }, { path: "/log", text: "Where did you" }, { path: "/log/distance", text: "How far?" }, { path: "/log/water", text: "How was the" }, { path: "/check-in", over: "/", text: "Which group?" },
    { path: "/crew/marg", text: "Founder, since 1988" }, { path: "/meets/saturday", text: "The plan" }, { path: "/spots/pilot-beach", text: "How to swim it" }, { path: "/swims/1", text: "Pace along the way" },
  ],
}

/**
 * The sample, and any apps on this machine listed in `corpus.local.json` at the top of the repository, or the file
 * `SPLAY_CORPUS` names. It isn't committed: `{ "apps": { "<name>": { "from": "<folder>", "app": "<folder inside it>", "screens": […], "save": "<file>", "begin": […] } } }`.
 */
export function testApps(): TestApp[] {
  const file = process.env.SPLAY_CORPUS ?? path.join(repository, "corpus.local.json")
  const { apps } = fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, "utf8")) as { apps: Record<string, Partial<Omit<TestApp, "name">>> }) : { apps: {} }
  const own = Object.entries(apps).flatMap(([name, app]) => (app.from && app.screens && app.save && fs.existsSync(app.from) ? [{ ...app, name } as TestApp] : []))
  return [SHOAL, ...own]
}

/** Copies, never the originals. */
export const fixture = (name: string) => path.join(repository, ".fixtures", name)
/** An app's own folder in its copy. */
export const appFolder = ({ name, app = "" }: TestApp) => path.join(name, app)
export const home = fixture("splay-home")
export const artifacts = path.join(repository, ".artifacts/bridge")

/** Starts a preview of a copied app with its own Splay home, so tests never touch the real one. */
export function preview(name: string, port: number, options: Partial<PreviewOptions> = {}): Promise<Preview> {
  return Preview.start({ root: fixture(name), port, home, ...options })
}

/** Removes what an earlier run saved for one app, so a test starts from a new install. */
export function forgetSeed(folder: string): void {
  const projects = path.join(home, "projects")
  for (const project of fs.existsSync(projects) ? fs.readdirSync(projects) : []) if (project.startsWith(`${folder}-`)) fs.rmSync(path.join(projects, project, "seed.json"), { force: true })
}

/** Every file in a folder with its size, time and, outside `node_modules`, its contents. Two equal prints mean nothing was touched. */
export function fingerprint(folder: string): Map<string, string> {
  const print = new Map<string, string>()
  const visit = (at: string, inPackages: boolean) => {
    for (const entry of fs.readdirSync(at, { withFileTypes: true })) {
      const full = path.join(at, entry.name)
      if (entry.isDirectory()) visit(full, inPackages || entry.name === "node_modules")
      else if (entry.isFile()) {
        const { size, mtimeMs } = fs.statSync(full)
        const time = Math.floor(mtimeMs)
        print.set(path.relative(folder, full), inPackages ? `${size} ${time}` : `${size} ${time} ${createHash("sha1").update(fs.readFileSync(full)).digest("hex")}`)
      }
    }
    // Folders count too: an empty one left behind is still a trace
    print.set(`${path.relative(folder, at)}/`, "folder")
  }
  visit(folder, false)
  return print
}

/** What differs between two fingerprints. */
export function changes(before: Map<string, string>, after: Map<string, string>): string[] {
  return [...new Set([...before.keys(), ...after.keys()])].filter((file) => before.get(file) !== after.get(file))
}

/** Does what a person would to get past an app's first screens, in use mode. */
export async function follow(screen: Screen, steps: Step[]): Promise<void> {
  await screen.setMode("use")
  for (const step of steps) {
    if ("tap" in step) await screen.app.locator(`[data-testid="${step.tap}"]`).last().click({ timeout: 6000 })
    else if ("press" in step) await screen.app.getByText(step.press).click({ timeout: 6000 })
    else if ("type" in step) await screen.app.page().keyboard.type(step.type, { delay: 30 })
    else if ("wait" in step) await screen.app.waitForTimeout(step.wait)
    else await screen.app.waitForURL((url) => url.pathname === step.path, { timeout: 8000 })
  }
}
