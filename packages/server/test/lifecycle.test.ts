import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, test } from "vitest"
import { Memory, SplayServer } from "../src/index.ts"
import { Sample } from "../src/system/sample.ts"
import { TinyApp } from "./support/app.ts"
import { StudioClient } from "./support/client.ts"
import { start } from "./support/node.ts"
import { FakeParts, groupAlive, until } from "./support/fakeParts.ts"

let nextPort = 4570
let app: TinyApp
beforeEach(() => void (app = new TinyApp()))
afterEach(() => app.remove())

describe("one server, one project at a time", () => {
  test("opening another project ends the first one's processes", async () => {
    const other = new TinyApp()
    const parts = new FakeParts()
    const server = new SplayServer({ parts, studioDir: app.base, home: app.home, port: nextPort++ })
    const studio = await new StudioClient(await server.start()).connect()
    try {
      // Open two in a row without waiting: the second wins
      const [first, second] = await Promise.all([studio.call("projects.open", { root: app.root }), studio.call("projects.open", { root: other.root })])
      expect([first.root, second.root]).toEqual([app.root, other.root])
      expect((await studio.call("project.get", {}))!.root).toBe(other.root)
      await until(() => !groupAlive(parts.started[0]!))
      expect(groupAlive(parts.started[1]!)).toBe(true)

      // A mistake leaves the open one alone
      await expect(studio.call("projects.open", { root: join(app.base, "nope") })).rejects.toMatchObject({ status: 400 })
      expect((await studio.call("project.get", {}))!.root).toBe(other.root)

      // Both are remembered, and closing leaves nothing
      expect((await studio.call("projects.recent", {})).map((project) => project.root)).toEqual([other.root, app.root])
      await studio.call("projects.close", {})
      expect(await studio.call("project.get", {})).toBeNull()
      await until(() => !groupAlive(parts.started[1]!))
      await expect(studio.call("history.list", {})).rejects.toMatchObject({ message: "No project is open." })
    } finally {
      studio.close()
      await server.close()
      other.remove()
    }
  })

  test("a studio that connects late is told where things stand", async () => {
    const server = new SplayServer({ parts: new FakeParts(), studioDir: app.base, home: app.home, port: nextPort++ })
    const url = await server.start()
    await server.open(app.root)
    const studio = await new StudioClient(url).connect()
    await studio.event((event) => event.type === "project" && event.project.root === app.root)
    await studio.event((event) => event.type === "boot" && event.stage === "ready" && event.previewUrl !== undefined)
    studio.close()
    await server.close()
  })
})

describe("code that doesn't compile", () => {
  test("is said once in plain words, also to a studio that comes later, and taken back once it does", async () => {
    const parts = new FakeParts()
    const server = new SplayServer({ parts, studioDir: app.base, home: app.home, port: nextPort++ })
    const url = await server.start()
    await server.open(app.root)
    const studio = await new StudioClient(url).connect()
    const problems = (client: StudioClient) => client.events.flatMap((event) => (event.type === "build" ? [event.problem] : []))
    const file = join(app.root, "src/app/index.tsx")
    try {
      await studio.event((event) => event.type === "boot" && event.stage === "ready")
      parts.onSave(null)
      parts.onSave({ message: `SyntaxError: ${file}: Unexpected token, expected "," (80:3)\n\n  78 | </View>`, file: "src/app/index.tsx", line: 80 })
      const expected = { message: 'Unexpected token, expected ","', file: "src/app/index.tsx", line: 80 }
      await until(() => problems(studio).length > 0)
      expect(problems(studio)).toEqual([expected])

      // Someone reloads while it's broken
      const later = await new StudioClient(url).connect()
      await later.event((event) => event.type === "build")
      expect(problems(later)).toEqual([expected])
      later.close()

      parts.onSave({ message: `error: ${file}: Unterminated string (3:1)`, file, line: 3 })
      parts.onSave(null)
      await until(() => problems(studio).length === 3)
      expect(problems(studio).slice(1)).toEqual([{ message: "Unterminated string", file: "src/app/index.tsx", line: 3 }, null])
      await expect(studio.call("build.open", {})).rejects.toMatchObject({ status: 409 })
    } finally {
      studio.close()
      await server.close()
    }
  })
})

describe("an app that stops by itself", () => {
  test("is started again once, and explained when it won't stay up", async () => {
    const parts = new FakeParts()
    const server = new SplayServer({ parts, studioDir: app.base, home: app.home, port: nextPort++ })
    const url = await server.start()
    try {
      await server.open(app.root)
      const studio = await new StudioClient(url).connect()
      const stages = () => studio.events.flatMap((event) => (event.type === "boot" ? [event.stage] : []))
      await until(() => stages().includes("ready"))

      const at = stages().length
      parts.onEnd()
      await until(() => stages().slice(at).includes("ready"))
      expect(stages().slice(at)[0]).toBe("starting")
      expect(parts.started).toHaveLength(2)
      await until(() => !groupAlive(parts.started[0]!))

      // The new one ends at once
      parts.onEnd()
      const { detail } = (await studio.event((event) => event.type === "boot" && event.stage === "failed")) as { detail?: string }
      expect(detail).toContain("keeps stopping")
      expect(parts.started).toHaveLength(2)
      studio.close()
    } finally {
      await server.close()
    }
  })
})

describe("nothing is left behind", () => {
  test.each(["SIGKILL", "SIGTERM"] as const)("after %s", async (signal) => {
    // A Splay in its own process, with a preview that has a child of its own
    const { child: splay, said: { preview } } = await start<{ preview: number }>(join(import.meta.dirname, "support/hostage.ts"), [app.root, app.home, String(nextPort++)])
    expect(groupAlive(preview)).toBe(true)

    splay.kill(signal)
    await until(() => !groupAlive(preview), 5000)

    // The note it left is ignored and removed by the next one
    const server = new SplayServer({ parts: new FakeParts(), studioDir: app.base, home: app.home, port: nextPort++ })
    await server.start()
    const { Launches, Memory } = await import("../src/index.ts")
    expect(new Launches(new Memory(app.home)).running().map((one) => one.pid)).toEqual([process.pid])
    await server.close()
    expect(readdirSync(join(app.home, "run"))).toEqual([])
  })
})

test("two Splays that run at once keep each other's recent projects and example params", () => {
  const [one, two] = [new Memory(app.home), new Memory(app.home)]
  one.remember(app.root, "Tiny")
  two.remember(app.base, "Other")
  one.setParams(app.root, "/a", { id: "1" })
  two.setParams(app.root, "/b", { id: "2" })
  expect(one.recent().map((project) => project.name)).toEqual(["Other", "Tiny"])
  expect(one.params(app.root)).toEqual({ "/a": { id: "1" }, "/b": { id: "2" } })
})

describe("the sample", () => {
  test("is remade when Splay ships another, and a copy someone edited is kept", async () => {
    const memory = new Memory(app.home)
    const sample = new Sample(app.root, memory)
    const copy = await sample.open()

    // The same sample, installed again: nothing to do
    writeFileSync(join(copy, "src/theme.ts"), "// mine\n")
    utimesSync(join(app.root, "package.json"), new Date(), new Date())
    expect(await sample.open()).toBe(copy)
    expect(readFileSync(join(copy, "src/theme.ts"), "utf8")).toBe("// mine\n")

    // A newer sample: the edited copy moves aside, where it can be opened again
    app.write("src/new.ts", "export {}\n")
    await sample.open()
    expect(existsSync(join(copy, "src/new.ts"))).toBe(true)
    const [kept] = memory.recent()
    expect(readFileSync(join(kept!.root, "src/theme.ts"), "utf8")).toBe("// mine\n")

    // An untouched copy is just replaced
    app.write("src/new.ts", "export const next = 1\n")
    await sample.open()
    expect(readFileSync(join(copy, "src/new.ts"), "utf8")).toContain("next")
    expect(memory.recent()).toHaveLength(1)
  })

  test("says when its packages are being installed, does it once, and picks up after a failure", async () => {
    // A stand-in for npm: slow, writes down each run, and fails the first time
    rmSync(join(app.root, "node_modules"), { recursive: true })
    const tools = join(app.base, "tools"), runs = join(app.base, "runs")
    mkdirSync(tools)
    writeFileSync(join(tools, "npm"), `#!/bin/sh\necho run >> "${runs}"\nsleep 1\n[ "$(wc -l < "${runs}")" -gt 1 ] || exit 1\nmkdir -p node_modules/expo && echo '{"name":"expo","version":"58.0.0"}' > node_modules/expo/package.json\n`, { mode: 0o755 })
    const path = process.env.PATH
    process.env.PATH = `${tools}:${path}`
    const parts = new FakeParts()
    const server = new SplayServer({ parts, studioDir: app.base, home: app.home, sampleDir: app.root, port: nextPort++ })
    const url = await server.start()
    try {
      const failed = expect(server.openSample()).rejects.toThrow(/couldn't be installed/)
      const studio = await new StudioClient(url).connect()
      await studio.event((event) => event.type === "boot" && event.stage === "installing")
      await failed
      await studio.event((event) => event.type === "boot" && event.stage === "failed" && /couldn't be installed/.test(event.detail!))

      // The command line and an impatient click, together
      await Promise.all([server.openSample(), studio.call("projects.open", { sample: true })])
      expect(readFileSync(runs, "utf8")).toBe("run\nrun\n")
      expect(parts.started).toHaveLength(1)
      expect(new Memory(app.home).recent()).toEqual([])
      studio.close()
    } finally {
      process.env.PATH = path
      await server.close()
    }
  })
})
