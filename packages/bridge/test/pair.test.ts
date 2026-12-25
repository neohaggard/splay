import fs from "node:fs"
import net from "node:net"
import path from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { Preview } from "../src/index.ts"
import { Canvas } from "./support/Canvas.ts"
import { fixture } from "./support/fixtures.ts"

// Two apps that share their packages and look alike, as two copies of one do
const names = ["pair-one", "pair-two"] as const
const roots = names.map(fixture)
const canvases: Canvas[] = []
let apps: Preview[] = []

beforeAll(() => {
  for (const [index, root] of roots.entries()) {
    fs.rmSync(root, { recursive: true, force: true })
    fs.cpSync(path.join(import.meta.dirname, "plain"), root, { recursive: true })
    fs.symlinkSync(path.join(fixture("plain"), "node_modules"), path.join(root, "node_modules"))
    const screen = path.join(root, "src/app/index.tsx")
    fs.writeFileSync(screen, fs.readFileSync(screen, "utf8").replaceAll("Morning swims", `Swims of ${names[index]}`))
  }
})

afterAll(async () => {
  await Promise.all([...canvases.map((canvas) => canvas.close()), ...apps.map((app) => app.stop())])
  for (const name of names) for (const folder of [fixture(name), `${fixture(name)}-home`]) fs.rmSync(folder, { recursive: true, force: true })
})

describe("two at the same moment", () => {
  it("start on ports of their own, and each shows its own app", async () => {
    apps = await Promise.all(roots.map((root) => Preview.start({ root, home: `${root}-home` })))
    const ports = apps.flatMap(({ previewUrl, metroUrl }) => [previewUrl, metroUrl].map((url) => new URL(url).port))
    expect(new Set(ports).size).toBe(4)

    const canvas = await Canvas.open({ width: 800, height: 852 })
    canvases.push(canvas)
    const screens = await Promise.all(apps.map((app, index) => canvas.add(app.previewUrl, names[index]!, "/", { x: index * 400 })))
    for (const [index, screen] of screens.entries()) expect(await screen.app.locator(`[data-testid="heading"]`).innerText()).toBe(`Swims of ${names[index]}`)
  }, 120_000)

  it("never answer for each other, even when asked", async () => {
    const [one] = apps
    const ask = (headers: Record<string, string>) => fetch(`${one!.metroUrl}/status`, { headers }).then((response) => response.status)
    expect(await ask({ "x-splay-run": "another" })).toBe(403)
    // The simulator and the phone have no name to give
    expect(await ask({})).toBe(200)
  })
})

describe("a port someone else has", () => {
  it("isn't used, also when they only have this machine's other address, where a browser looks first", async () => {
    const other = net.createServer()
    await new Promise<void>((resolve) => other.listen(4160, "::1", resolve))
    try {
      await expect(Preview.start({ root: roots[0]!, home: `${roots[0]}-home`, port: 4160 })).rejects.toThrow("Port 4160 is already in use.")
    } finally {
      other.close()
    }
  })
})

describe("an app that draws nothing at all", () => {
  it("is told apart from a screen that waits for another", async () => {
    const [one] = apps
    const layout = path.join(roots[0]!, "src/app/_layout.tsx")
    fs.writeFileSync(layout, "export default function Layout() {\n  return null\n}\n")
    const canvas = await Canvas.open({ width: 800, height: 852 })
    canvases.push(canvas)
    await expect.poll(() => fetch(`${one!.previewUrl.replace("app.localhost", "127.0.0.1")}/__splay/version`).then((response) => response.text()), { timeout: 15_000 }).not.toBe("1")
    const screen = await canvas.add(one!.previewUrl, "empty", "/")
    expect(await screen.next("blank")).toEqual({ splay: 1, type: "blank", blank: true, app: true })
  }, 60_000)
})
