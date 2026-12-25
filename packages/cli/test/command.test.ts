import { execFileSync, spawnSync } from "node:child_process"
import { createServer } from "node:net"
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { afterAll, describe, expect, test } from "vitest"
import { TinyApp } from "../../server/test/support/app.ts"
import { bin, Splay } from "./splay.ts"

const app = new TinyApp()
const { version } = JSON.parse(readFileSync(join(import.meta.dirname, "../package.json"), "utf8")) as { version: string }
afterAll(() => app.remove())

/** Runs `splay` to its end and returns what it said. */
async function ending(args: string[], cwd = app.base): Promise<{ code: number | null; output: string }> {
  const splay = new Splay(args, { cwd, home: app.home })
  return { code: await splay.ended, output: splay.output }
}

describe("a problem comes with the next step", () => {
  test("a path that isn't there", async () => {
    expect(await ending(["nope"])).toMatchObject({ code: 1, output: expect.stringMatching(/There's no folder at .*nope[\s\S]*Check the path/) })
  })

  test("a file", async () => {
    expect(await ending(["tiny/package.json"])).toMatchObject({ code: 1, output: expect.stringMatching(/is a file, not a folder[\s\S]*splay tiny/) })
  })

  test("a folder that isn't an Expo app", async () => {
    expect(await ending([app.home])).toMatchObject({ code: 1, output: expect.stringMatching(/isn't an Expo app[\s\S]*package\.json/) })
  })

  test("an app without Expo Router", async () => {
    const other = new TinyApp()
    other.write("package.json", JSON.stringify({ dependencies: { expo: "*" } }))
    expect(await ending([other.root])).toMatchObject({ code: 1, output: expect.stringMatching(/doesn't use Expo Router/) })
    other.remove()
  })

  test("packages that aren't installed, with the app's own package manager", async () => {
    const other = new TinyApp()
    rmSync(join(other.root, "node_modules"), { recursive: true })
    writeFileSync(join(other.root, "pnpm-lock.yaml"), "")
    expect(await ending([other.root])).toMatchObject({ code: 1, output: expect.stringMatching(/aren't installed[\s\S]*pnpm install/) })
    other.remove()
  })

  test("a busy port that was asked for", async () => {
    const busy = createServer()
    await new Promise<void>((done) => busy.listen(4538, "127.0.0.1", done))
    expect(await ending(["--port", "4538", "--no-open"], app.home)).toMatchObject({ code: 1, output: expect.stringMatching(/Port 4538 is already in use[\s\S]*--port 4539/) })
    busy.close()
  })

  test("a port that can't be one, and a flag it doesn't know", async () => {
    expect(await ending(["--port", "banana"])).toMatchObject({ code: 1, output: expect.stringContaining("1024 to 65535") })
    expect(await ending(["--colour"])).toMatchObject({ code: 1, output: expect.stringContaining("splay --help") })
  })

  test("an old Node", () => {
    // The launcher reads the version before anything newer is loaded
    const as = (version: string) => spawnSync(process.execPath, ["-e", `Object.defineProperty(process, "versions", { value: { ...process.versions, node: "${version}" } }); process.argv = [process.execPath, "splay", "--version"]; require(${JSON.stringify(bin)})`], { encoding: "utf8", timeout: 10_000, env: { ...process.env, SPLAY_HOME: app.home } })
    for (const old of ["16.20.2", "22.23.3", "22.9.10"]) expect(as(old), old).toMatchObject({ status: 1, stderr: expect.stringMatching(new RegExp(`needs Node 22\\.23\\.4 or newer, and this is Node ${old}[\\s\\S]*nodejs\\.org`)) })
    for (const fine of ["22.23.4", "24.0.0"]) expect(as(fine).stderr, fine).toBe("")
  })
})

test("help and version", async () => {
  expect(await ending(["--help"])).toMatchObject({ code: 0, output: expect.stringContaining("splay [path]") })
  expect(await ending(["--version"])).toMatchObject({ code: 0, output: `${version}\n` })
})

test("the page that opens the browser is there for it to read, then goes", { timeout: 40_000 }, async () => {
  // A stand-in for `open` that reads the file as slowly as a browser that has to start first
  const tools = join(app.base, "tools")
  mkdirSync(tools, { recursive: true })
  const read = join(app.base, "read.html")
  for (const name of ["open", "xdg-open"]) writeFileSync(join(tools, name), `#!/bin/sh\nsleep 3\ncat "$1" >> "${read}"\n`, { mode: 0o755 })
  const env = { PATH: `${tools}:${process.env.PATH}` }
  const splay = new Splay([], { cwd: app.home, home: app.home, env })
  const url = await splay.url()
  // The second `splay` ends at once, long before the browser gets to its file
  const again = new Splay([], { cwd: app.home, home: app.home, env })
  expect(await again.ended).toBe(0)
  splay.child.kill("SIGINT")
  await splay.ended
  await expect.poll(() => (existsSync(read) ? readFileSync(read, "utf8").split(JSON.stringify(url)).length - 1 : 0), { timeout: 10_000 }).toBe(2)
  await expect.poll(() => readdirSync(join(app.home, "run")), { timeout: 20_000 }).toEqual([])
})

test("without a project it opens to the picker, a second one finds it, and Ctrl+C ends it", async () => {
  const splay = new Splay(["--no-open"], { cwd: app.home, home: app.home })
  const url = await splay.url()
  expect((await fetch(new URL(url).origin)).status).toBe(200)

  const again = await ending(["--no-open"], app.home)
  expect(again).toMatchObject({ code: 0, output: expect.stringContaining("already running") })
  expect(again.output).not.toContain("#token=")

  splay.child.kill("SIGINT")
  expect(await splay.ended).toBe(0)
  await expect(fetch(new URL(url).origin)).rejects.toThrow()
  expect(execFileSync("ls", [join(app.home, "run")], { encoding: "utf8" })).toBe("")
})
