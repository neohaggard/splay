import fs from "node:fs"
import path from "node:path"
import type { LiveNode } from "@splay/protocol"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import type { Preview } from "../src/index.ts"
import { Canvas, type Screen } from "./support/Canvas.ts"
import { appFolder, artifacts, changes, fingerprint, fixture, follow, forgetSeed, preview, testApps } from "./support/fixtures.ts"

describe.each(testApps().map((app, index) => ({ ...app, port: 4130 + index * 10 })))("$name", (testApp) => {
  const { name, port, screens, begin } = testApp
  const folder = appFolder(testApp)
  const root = fixture(folder)
  // A monorepo's packages and lockfile are outside the app's own folder
  const watched = fixture(name)
  let before: Map<string, string>
  let app: Preview
  let canvas: Canvas
  const open: Screen[] = []

  beforeAll(async () => {
    forgetSeed(path.basename(folder))
    before = fingerprint(watched)
    ;[app, canvas] = await Promise.all([preview(folder, port), Canvas.open({ width: 393 * 6, height: 852 * Math.ceil(screens.length / 6), scale: 1 })])
    if (begin) {
      const first = await canvas.add(app.previewUrl, "first", "/")
      await follow(first, begin)
      app.setSeed(await first.capture())
      await canvas.page.evaluate(() => document.querySelector("iframe")!.remove())
    }
    open.push(...(await Promise.all(screens.map(({ path, over }, index) => canvas.add(app.previewUrl, `s${index}`, path, { ...(over ? { over } : {}), x: (index % 6) * 393, y: Math.floor(index / 6) * 852 })))))
  })

  afterAll(async () => {
    await canvas?.close()
    await app?.stop()
  })

  it("draws every screen, on the path that was asked for, without errors", async () => {
    await canvas.page.waitForTimeout(1200)
    for (const [index, screen] of open.entries()) {
      const { path, text } = screens[index]!
      expect((await screen.next("ready")).path, path).toBe(path)
      await screen.app.getByText(text).filter({ visible: true }).first().waitFor({ timeout: 5000 })
      expect(await screen.events("error"), path).toEqual([])
    }
    fs.mkdirSync(artifacts, { recursive: true })
    await canvas.page.screenshot({ path: `${artifacts}/${name}-screens.png` })
  })

  it("traces what is on screen to the app's own files, on every screen", async () => {
    for (const screen of open) {
      const nodes = await screen.nodes()
      expect(nodes.length, screen.name).toBeGreaterThan(10)
      for (const { id } of nodes) expect(fs.existsSync(`${root}/${id.split("#")[0]}`), id).toBe(true)
    }
    const deep = (await open[0]!.nodes()).filter(({ owners }) => owners.length > 0)
    expect(deep.length).toBeGreaterThan(5)
  })

  it("changes any words on screen, in the copy that was meant", async () => {
    const screen = open[0]!
    const changed = () => screen.app.getByText("Changed by hand").count()
    const words: LiveNode[] = []
    for (const node of await screen.nodes()) {
      // Some parts, such as a tab bar, draw several texts that aren't words anyone gave them, and have no caret
      if (node.text && node.text.length > 3 && words.length < 12 && (await screen.caret(node.key, 0)).length) words.push(node)
    }
    expect(words.length).toBeGreaterThan(2)
    for (const { id, key, text } of words) {
      await screen.previewText(id, "Changed by hand", { key })
      expect(await changed(), text).toBe(1)
      expect((await screen.caret(key, 0, 4)).length, text).toBe(1)
      await screen.previewText(id, null, { key })
      expect(await changed(), text).toBe(0)
    }
  })

  // The sample wraps `Text`, as most apps do
  it.runIf(name === "shoal")("changes words given to the app's own text component", async () => {
    const heading = (await open[0]!.nodes()).find(({ text }) => text?.startsWith("Get in"))!
    await open[0]!.previewText(heading.owners.at(-1)!.id, "Sleep in")
    expect(await open[0]!.app.getByText("Sleep in").count()).toBe(1)
    await open[0]!.previewText(heading.owners.at(-1)!.id, null)
    expect(await open[0]!.app.getByText("Get in").first().isVisible()).toBe(true)
  })

  it("draws nothing of Expo's over the app", async () => {
    for (const screen of open) expect(await screen.strangers(), screen.name).toEqual([])
  })

  it("changes nothing in the folder", async () => {
    await app.stop()
    expect(changes(before, fingerprint(watched))).toEqual([])
  })
})
