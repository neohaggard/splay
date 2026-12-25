import { createHash } from "node:crypto"
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import type { ElementInfo, ElementRef, Project } from "@splay/protocol"
import { afterAll, beforeAll, describe, expect, test } from "vitest"
import { StudioClient } from "../../server/test/support/client.ts"
import { commandsWith, Splay } from "./splay.ts"

/*
 * Everything real: the built command, engine, preview and Metro, on the sample app. What it looks like is for the
 * end-to-end test, which has a browser.
 */
const sample = resolve(import.meta.dirname, "../../../examples/shoal")
const base = realpathSync(mkdtempSync(join(tmpdir(), "splay-real-")))
const home = join(base, "home")

let splay: Splay
let studio: StudioClient
let project: Project

/** A fingerprint of all of the app's own files, to prove what did and didn't change. */
function fingerprint(root = project.root): Record<string, string> {
  const skip = new Set(["node_modules", ".expo", ".git"])
  const walk = (folder: string): string[] => readdirSync(folder, { withFileTypes: true }).flatMap((entry) => (skip.has(entry.name) || entry.isSymbolicLink() ? [] : entry.isDirectory() ? walk(join(folder, entry.name)) : [join(folder, entry.name)]))
  return Object.fromEntries(walk(root).sort().map((file) => [file.slice(root.length + 1), createHash("sha256").update(readFileSync(file)).digest("hex")]))
}

/** The first element, walking down from a screen's root, that passes a test. */
async function findElement(file: string, matches: (info: ElementInfo) => boolean): Promise<ElementInfo> {
  const queue: ElementRef[] = [{ file, index: 0 }]
  for (let ref = queue.shift(); ref; ref = queue.shift()) {
    const info = await studio.call("element.get", { ref })
    if (matches(info)) return info
    queue.push(...info.children)
  }
  throw new Error(`Nothing like that in ${file}`)
}

/** A piece of plain text that can be edited. */
async function editableText(): Promise<ElementInfo> {
  for (const screen of project.screens) {
    const info = await findElement(screen.file, (one) => one.text?.editable === true && one.text.value.length > 3 && !one.repeated).catch(() => undefined)
    if (info) return info
  }
  throw new Error("The sample has no editable text")
}

beforeAll(async () => {
  splay = new Splay(["--sample", "--no-open", "--port", "4530"], { home })
  studio = await new StudioClient(await splay.url()).connect()
  await studio.event((event) => event.type === "boot" && (event.stage === "ready" || event.stage === "failed"), 170_000)
  project = (await studio.call("project.get", {}))!
})

afterAll(async () => {
  studio?.close()
  splay?.child.kill("SIGTERM")
  await splay?.ended
  rmSync(base, { recursive: true, force: true, maxRetries: 5 })
})

describe("the sample app, for real", () => {
  test("opens with its screens and theme, and adds nothing to the app", async () => {
    expect(splay.output).toContain("Ready in")
    expect(project.screens.length).toBeGreaterThan(5)
    expect(project.tokens.length).toBeGreaterThan(5)
    const original = fingerprint(sample)
    const copy = fingerprint()
    expect(copy).toEqual(original)
  })

  test("an edit changes one file, and undo puts back every byte", async () => {
    const before = fingerprint()
    const info = await editableText()
    const { change } = await studio.call("edit.apply", { edit: { type: "text", ref: info.ref, value: "Changed by Splay" } })
    expect(change.undone).toBe(false)
    expect(readFileSync(join(project.root, info.ref.file), "utf8")).toContain("Changed by Splay")
    expect(Object.entries(fingerprint()).filter(([file, sum]) => before[file] !== sum).map(([file]) => file)).toEqual([info.ref.file])
    await studio.event((event) => event.type === "change" && event.change.id === change.id && event.canUndo)

    await studio.call("history.undo", {})
    expect(fingerprint()).toEqual(before)
  })

  test("work done in the same file by an editor or a coding agent is noticed, and undo leaves it alone", async () => {
    const info = await editableText()
    const file = join(project.root, info.ref.file)
    const original = readFileSync(file, "utf8")
    await studio.call("edit.apply", { edit: { type: "text", ref: info.ref, value: "Changed by Splay" } })
    const seen = studio.events.length
    writeFileSync(file, `// Theirs\n${readFileSync(file, "utf8")}`)
    await studio.event((event) => event.type === "files" && event.files.includes(info.ref.file) && studio.events.indexOf(event) >= seen)
    await studio.call("history.undo", {})
    expect(readFileSync(file, "utf8")).toBe(`// Theirs\n${original}`)
    writeFileSync(file, original)
  })

  test("a request can't reach outside the app", async () => {
    // A secret beside the app, a link to it, and private files inside
    writeFileSync(join(base, "outside.tsx"), "export const A = () => <View><Text>SECRET</Text></View>")
    symlinkSync(join(base, "outside.tsx"), join(project.root, "link.tsx"))
    symlinkSync(base, join(project.root, "way-out"))
    writeFileSync(join(project.root, ".env.tsx"), "export const A = () => <Text>SECRET</Text>")
    try {
      const files = ["../../../outside.tsx", join(base, "outside.tsx"), "link.tsx", "way-out/outside.tsx", ".env.tsx", "node_modules/expo-router/entry.js", ".git/config", "src/\0x.tsx"]
      for (const file of files) {
        const ref = { file, index: 0 }
        await expect(studio.call("element.get", { ref }), file).rejects.toThrow()
        await expect(studio.call("element.source", { ref }), file).rejects.toThrow()
        await expect(studio.call("element.open", { ref }), file).rejects.toThrow()
        await expect(studio.call("edit.apply", { edit: { type: "remove", ref } }), file).rejects.toThrow()
      }
      expect(readFileSync(join(base, "outside.tsx"), "utf8")).toContain("SECRET")
    } finally {
      for (const file of ["link.tsx", "way-out", ".env.tsx"]) rmSync(join(project.root, file))
    }
  })

  test("the previewed app can't call the API", async () => {
    const boot = await studio.event((event) => event.type === "boot" && event.stage === "ready")
    const preview = new URL((boot as { previewUrl: string }).previewUrl)
    const answer = await fetch(`${studio.base}/api/project.get`, { method: "POST", headers: { origin: preview.origin, "content-type": "application/json", "x-splay-token": studio.token }, body: "{}" })
    expect(answer.status).toBe(403)
    expect(answer.headers.get("access-control-allow-origin")).toBeNull()
    expect(preview.port).not.toBe(new URL(studio.base).port)
  })

  test("ending it, even with kill -9, leaves no process behind", async () => {
    // Everything it runs mentions Splay's folder or the app's
    expect(commandsWith(home).length).toBeGreaterThan(0)
    splay.child.kill("SIGKILL")
    for (const deadline = Date.now() + 6000; commandsWith(home).length && Date.now() < deadline; ) await new Promise((done) => setTimeout(done, 100))
    expect(commandsWith(home)).toEqual([])

    // A normal start and stop does the same, and only this one goes: the next Splay works
    const next = new Splay(["--sample", "--no-open", "--port", "4531"], { home })
    await next.says(/Ready in|didn't start/, 60_000)
    next.child.kill("SIGTERM")
    expect(await next.ended).toBe(0)
    expect(commandsWith(home)).toEqual([])
    expect(existsSync(join(home, "run", `${next.child.pid}.json`))).toBe(false)
  }, 120_000)
})
