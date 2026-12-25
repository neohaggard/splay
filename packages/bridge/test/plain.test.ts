import type { ChildProcess } from "node:child_process"
import fs from "node:fs"
import http from "node:http"
import path from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import type { BuildError, Preview } from "../src/index.ts"
import { Canvas, type Screen } from "./support/Canvas.ts"
import { changes, fingerprint, fixture, forgetSeed, preview } from "./support/fixtures.ts"

const root = fixture("plain")
const processes: ChildProcess[] = []
const updates: (BuildError | null)[] = []
const stages: string[] = []
let before: Map<string, string>
let app: Preview
let canvas: Canvas
let home: Screen

/** Changes a file for the length of a test, then puts it back. */
async function edited(file: string, change: (source: string) => string, during: () => Promise<void>): Promise<void> {
  const full = path.join(root, file)
  const source = fs.readFileSync(full, "utf8")
  const { atime, mtime } = fs.statSync(full)
  fs.writeFileSync(full, change(source))
  try { await during() } finally {
    fs.writeFileSync(full, source)
    fs.utimesSync(full, atime, mtime)
  }
}

/** Waits for something to become true. */
async function until(check: () => Promise<boolean> | boolean, what: string, time = 10_000): Promise<void> {
  for (const end = Date.now() + time; Date.now() < end; await new Promise((resolve) => setTimeout(resolve, 25))) if (await check()) return
  throw new Error(`Waited too long for ${what}.`)
}

const node = async (screen: Screen, text: string) => (await screen.nodes()).find((node) => node.text === text)!
const style = (screen: Screen, id: string, property: string) => screen.app.locator(`[data-testid="${id}"]`).first().evaluate((element, property) => getComputedStyle(element).getPropertyValue(property), property)

beforeAll(async () => {
  forgetSeed("plain")
  // Whole seconds, so putting an edited file's time back is exact. The size counts too: Metro keeps what it knows of a file from
  // an earlier run for as long as the time is the same
  for (const file of fs.readdirSync(path.join(root, "src"), { recursive: true, encoding: "utf8" })) {
    const full = path.join(root, "src", file), time = 1_700_000_000 + fs.statSync(full).size
    fs.utimesSync(full, time, time)
  }
  before = fingerprint(root)
  ;[app, canvas] = await Promise.all([
    preview("plain", 4110, { onProcess: (child) => processes.push(child), onUpdate: (error) => updates.push(error), onBoot: (stage) => stages.push(stage) }),
    Canvas.open({ width: 1600, height: 852 }),
  ])
  home = await canvas.add(app.previewUrl, "home", "/")
})

afterAll(async () => {
  await canvas?.close()
  await app?.stop()
})

// ---------- Reading ---------- //

describe("reading a screen", () => {
  it("reports each stage of starting", () => expect([...new Set(stages)]).toEqual(["reading", "starting", "bundling", "ready"]))

  it("finds one element of the source in every place it appears, with the components around it", async () => {
    const cards = (await home.nodes()).filter((node) => node.id.startsWith("src/card.tsx#0@"))
    expect(cards.map(({ name }) => name)).toEqual(["View", "View", "View"])
    expect(new Set(cards.map(({ id }) => id)).size).toBe(1)
    expect(new Set(cards.map(({ key }) => key)).size).toBe(3)
    expect(cards[0]!.radius).toBe(12)
    expect(cards[0]!.owners.map(({ name, id }) => [name, id.split("#")[0]])).toEqual([["Card", "src/app/index.tsx"]])
  })

  it("answers what is under a point, outermost first, at the element's real place", async () => {
    const box = (await home.app.locator(`[data-testid="heading"]`).boundingBox())!
    const stack = await home.hitTest(box.x + 20, box.y + 10)
    expect(stack.at(-1)).toMatchObject({ name: "Text", text: "Morning swims", rect: { x: box.x, y: box.y, width: box.width, height: box.height } })
    expect(stack.map(({ name }) => name).slice(-2)).toEqual(["ScrollView", "Text"])
  })

  it("gives the values the browser worked out", async () => {
    expect(await home.inspect((await node(home, "Morning swims")).key)).toMatchObject({ fontSize: 32 })
  })

  it("lists the colours an element really puts on screen, with a drawing inside it but not its children's", async () => {
    const screen = await canvas.add(app.previewUrl, "colours", "/quiet?show=colours", { x: 400 })
    const words = await node(screen, "Mine")
    expect((await screen.inspect(words.key)).paints).toBe("#334455")
    const box = (await screen.nodes()).find(({ rect, name }) => name === "View" && rect.height < 200)!
    expect((await screen.inspect(box.key)).paints).toBe("#d92d10 #00000080 #0a7f3f")
  })

  it("keeps clear of the status bar the way iOS does", async () => {
    expect((await node(home, "Morning swims")).rect.y).toBeGreaterThan(59 + 44)
  })

  it("has the island and the room of the device it is sized as, and no other's", async () => {
    const look = () => home.app.locator(":root").evaluate((root) => {
      const [phone] = [...root.children].filter((child) => child.hasAttribute("data-splay-phone"))
      const drawn = (name: string) => getComputedStyle(phone!.shadowRoot!.querySelector(name)!)
      return { top: getComputedStyle(root).getPropertyValue("--splay-inset-top"), island: drawn(".island").display === "none" ? 0 : parseFloat(drawn(".island").width), home: drawn(".home").display !== "none" }
    })
    const seen: unknown[] = []
    for (const [width, height] of [[402, 874], [375, 667], [412, 923], [744, 1133], [393, 852]] as const) { await home.resize(width, height); seen.push(await look()) }
    expect(seen).toEqual([{ top: "59px", island: 126, home: true }, { top: "20px", island: 0, home: false }, { top: "46px", island: 22, home: true }, { top: "24px", island: 0, home: true }, { top: "59px", island: 126, home: true }])
  })
})

// ---------- Blank screens ---------- //

describe("a screen with nothing on it", () => {
  it("says so once it has settled, and takes it back when something appears", async () => {
    // Answers long after a quiet screen would have been called blank
    const slow = http.createServer((_, response) => { setTimeout(() => response.writeHead(200, { "access-control-allow-origin": "*" }).end("Slow words"), 16_000) })
    await new Promise<void>((resolve) => slow.listen(0, "127.0.0.1", resolve))
    const from = `http://127.0.0.1:${(slow.address() as { port: number }).port}/`
    try {
      const open = (show: string, x: number, more = "") => canvas.add(app.previewUrl, `quiet-${show}`, `/quiet?show=${show}${more}`, { x })
      const [nothing, faded, parked, later, picture, drawing, box, waiting] = await Promise.all([open("null", 400), open("faded", 500), open("parked", 550), open("later", 600), open("picture", 700), open("canvas", 800), open("box", 900), open("slow", 1000, `&from=${encodeURIComponent(from)}`)])
      // The layout around them was drawn, so the app itself works
      for (const screen of [nothing, faded, parked, later]) expect(await screen.next("blank"), screen.name).toEqual({ splay: 1, type: "blank", blank: true })
      await later.app.evaluate(() => (window as unknown as { appear(): void }).appear())
      expect((await later.next("blank", 2)).blank).toBe(false)

      // Nothing about the ones that show little, or that are still waiting for an answer
      await waiting.app.getByText("Slow words").waitFor()
      for (const screen of [picture, drawing, box, waiting, home]) expect(await screen.events("blank")).toEqual([])
      expect(await nothing.events("blank")).toHaveLength(1)
    } finally {
      slow.close()
    }
  })
})

// ---------- Design and use ---------- //

describe("design mode", () => {
  const presses = () => home.app.locator(`[data-testid="counter"]`).innerText()

  it("selects without firing anything in the app", async () => {
    await home.app.locator(`[data-testid="counter"]`).click({ force: true })
    await home.app.locator(`[data-testid="name"]`).click({ force: true })
    await canvas.page.keyboard.type("abc")
    expect(await presses()).toBe("Pressed 0")
    expect(await home.app.locator(`[data-testid="name"]`).inputValue()).toBe("")
    expect(await home.events("path")).toEqual([])
  })

  it("scrolls when the studio asks, and follows the elements it tracks", async () => {
    const heading = await node(home, "Morning swims")
    await home.track([heading.id])
    await home.next("rects")
    await home.scroll(196, 400, 0, 120)
    await until(async () => (await home.events("rects")).at(-1)!.nodes[0]!.rect.y < heading.rect.y - 100, "the heading to move")
    await home.scroll(196, 400, 0, -120)
    await until(async () => (await home.events("rects")).at(-1)!.nodes[0]!.rect.y === heading.rect.y, "the heading to come back")
    await home.track([])
  })
})

describe("use mode", () => {
  it("lets the app work: pressing, typing and going to another screen", async () => {
    const screen = await canvas.add(app.previewUrl, "use", "/", { x: 400 })
    await screen.setMode("use")
    await screen.app.locator(`[data-testid="counter"]`).click()
    await screen.app.locator(`[data-testid="counter"]`).click()
    expect(await screen.app.locator(`[data-testid="counter"]`).innerText()).toBe("Pressed 2")

    // Typing stays in the app. Escape and shortcuts go to the studio, except those that edit text
    await screen.app.locator(`[data-testid="name"]`).click()
    await canvas.page.keyboard.type("Billie")
    expect(await screen.app.locator(`[data-testid="name"]`).inputValue()).toBe("Billie")
    expect(await screen.events("key")).toEqual([])
    await canvas.page.keyboard.press("Meta+a")
    expect(await screen.events("key")).toEqual([])
    await canvas.page.keyboard.press("Meta+k")
    await canvas.page.keyboard.press("Escape")
    await screen.next("key", 2)
    expect((await screen.events("key")).map(({ key, meta }) => [key, meta])).toEqual([["k", true], ["Escape", false]])

    // A pinch belongs to the canvas
    await canvas.page.keyboard.down("Control")
    await canvas.page.mouse.move(600, 300)
    await canvas.page.mouse.wheel(0, -40)
    await canvas.page.keyboard.up("Control")
    expect((await screen.next("pinch")).delta).toBeLessThan(0)

    await screen.app.locator(`[data-testid="open"]`).click()
    expect((await screen.next("path")).path).toBe("/details/7")
    await until(async () => (await screen.nodes()).some(({ text }) => text === "Swim 7"), "the details screen")
  })

  it("goes to a path the studio gives it", async () => {
    const screen = await canvas.add(app.previewUrl, "navigate", "/", { x: 400 })
    await screen.navigate("/details/42")
    expect((await screen.next("path")).path).toBe("/details/42")

    // Going back finds the screen that is still open instead of adding a second one
    await screen.navigate("/")
    await until(async () => new URL(screen.app.url()).pathname === "/", "the way back")
    await until(async () => (await screen.app.getByText("Morning swims").count()) === 1, "one first screen")
  })
})

// ---------- Previews and saves ---------- //

describe("previews", () => {
  it("shows a value on every copy at once, and takes it back", async () => {
    const card = (await home.nodes()).find(({ id }) => id.startsWith("src/card.tsx#0@"))!
    await home.preview(card.id, { backgroundColor: "#ff0000", paddingHorizontal: 40 })
    const shown = () => home.app.locator(`[data-testid="card"]`).evaluateAll((cards) => cards.map((card) => [getComputedStyle(card).backgroundColor, getComputedStyle(card).paddingLeft]))
    await until(async () => (await shown()).every(([color, padding]) => color === "rgb(255, 0, 0)" && padding === "40px"), "the preview")
    await home.preview(card.id, {})
    await until(async () => (await shown()).every(([color, padding]) => color === "rgb(238, 242, 255)" && padding === "16px"), "the preview to go")
  })

  it("shows a value on one copy when only that one will change", async () => {
    const cards = (await home.nodes()).filter(({ id }) => id.startsWith("src/card.tsx#0@"))
    const colors = () => home.app.locator(`[data-testid="card"]`).evaluateAll((all) => all.map((card) => getComputedStyle(card).backgroundColor))
    const usual = "rgb(238, 242, 255)"
    await home.preview(cards[1]!.id, { backgroundColor: "#ff0000" }, { key: cards[1]!.key })
    await until(async () => (await colors()).join() === [usual, "rgb(255, 0, 0)", usual].join(), "one card to change")
    await home.preview(cards[1]!.id, {}, { key: cards[1]!.key })
    await until(async () => (await colors()).every((color) => color === usual), "the card to go back")
  })

  it("shows words before they are written, and takes them back", async () => {
    const heading = await node(home, "Morning swims")
    const words = () => home.app.locator(`[data-testid="heading"]`).innerText()
    await home.previewText(heading.id, "Evening swims")
    await until(async () => (await words()) === "Evening swims", "the words")
    await home.previewText(heading.id, null)
    await until(async () => (await words()) === "Morning swims", "the words to go")
  })

  it("says where the caret goes while words change", async () => {
    const { id, key, rect } = await node(home, "Morning swims")
    const line = (await home.caret(key, 0, 13))[0]!
    expect(await home.caret(key, 0)).toEqual([{ ...line, width: 0 }])
    expect((await home.caret(key, 13))[0]!.x).toBeCloseTo(line.x + line.width, 0)
    const middle = (await home.caret(key, 7))[0]!
    expect(middle.x).toBeGreaterThan(line.x + 20)
    expect(middle.x).toBeLessThan(line.x + line.width)

    // Words that wrap have a box a line, and words split over two pieces of text have one
    await home.previewText(id, "Morning swims at the beach before nine")
    await until(async () => (await home.caret(key, 0, 38)).length === 2, "two lines")
    expect((await home.caret(key, 38))[0]!.y).toBeGreaterThan(line.y + 20)
    const swims = (await home.nodes()).find(({ text }) => text === "2 swims")!
    expect(await home.caret(swims.key, 0, 7)).toHaveLength(1)

    // No words left
    await home.previewText(id, "")
    await until(async () => (await home.caret(key, 0))[0]?.x === rect.x, "the empty line")
    await home.previewText(id, null)
    await until(async () => (await home.nodes()).some(({ text }) => text === "Morning swims"), "the words to go back")
    expect(await home.caret("nothing", 0)).toEqual([])
  })

  it("changes the words of an app's own text components, whoever draws them", async () => {
    const screen = await canvas.add(app.previewUrl, "words", "/words", { x: 400 })
    const shown = async () => (await screen.app.evaluate(() => document.querySelector("#root")!.textContent))!
    const tagged = async (name: string, at = 0) => (await screen.nodes()).filter((node) => node.name === name && node.id.startsWith("src/app/words.tsx#"))[at]!
    const start = await shown()

    /** Shows a value, reads the screen, and checks that taking it back leaves no trace. */
    const trying = async (id: string, value: string, only?: { item?: number; key?: string }) => {
      await screen.previewText(id, value, only)
      const during = await shown()
      await screen.previewText(id, null, only)
      expect(await shown()).toBe(start)
      return during
    }

    // Only the title that was meant changes, though every title is drawn by the same element
    const first = await tagged("Title")
    expect(await trying(first.id, "Hello")).toBe(start.replace("First", "Hello"))
    expect((await screen.caret(first.key, 0, 5))[0]!.width).toBeGreaterThan(20)
    expect(await trying((await tagged("Big")).id, "Through both")).toBe(start.replace("Two levels", "Through both"))

    // Nothing is guessed
    expect(await trying((await tagged("Stat")).id, "Nope")).toBe(start)
    expect(await trying((await tagged("Echo")).id, "Nope")).toBe(start)

    // Computed parts show what they show, and the caret counts them as they are written
    const count = await tagged("Title", 2)
    expect(await trying(count.id, "Did {count} laps")).toBe(start.replace("3 swims today", "Did 3 laps"))
    const [whole, after] = [(await screen.caret(count.key, 0, 19))[0]!, (await screen.caret(count.key, 7))[0]!]
    expect(after.x).toBeGreaterThan(whole.x)
    expect(after.x).toBeLessThan(whole.x + 20)

    // Words on both sides of an inner element
    const restore = await tagged("Title", 3)
    expect(await trying(restore.id, "Lost? <Title>Restore</Title> it")).toBe(start.replace("New here? Restore your swims", "Lost? Restore it"))

    // Every row keeps its own part, or one row changes alone
    const rows = (await screen.nodes()).filter(({ text }) => text?.endsWith("is in"))
    const row = (await screen.nodes()).find(({ name, item }) => name === "Title" && item === 1)!
    expect(rows).toHaveLength(3)
    expect(await trying(row.id, "{name} is out")).toBe(start.replaceAll("is in", "is out"))
    expect(await trying(row.id, "Someone", { item: 1 })).toBe(start.replace("Teo is in", "Someone"))
    expect(await trying(row.id, "Someone", { key: row.key })).toBe(start.replace("Teo is in", "Someone"))

    // A shared component's own text, in the copy that was clicked
    const label = (await screen.nodes()).find(({ text }) => text === "Swims")!
    expect(await trying(label.id, "Laps", { key: label.key })).toBe(start.replace("Swims3", "Laps3"))
  })

  it("numbers the rows of a list, and nothing else", async () => {
    const screen = await canvas.add(app.previewUrl, "rows", "/words", { x: 400 })
    const titles = (await screen.nodes()).filter(({ name, id }) => name === "Title" && id.startsWith("src/app/words.tsx#"))
    expect(titles.map(({ item }) => item)).toEqual([undefined, undefined, undefined, undefined, undefined, 0, 1, 2, 0, 1, 2])
    const inner = (await screen.nodes()).filter(({ name, id }) => name === "NativeText" && id.startsWith("src/title.tsx#0"))
    expect(inner.map(({ owners }) => owners.at(-1)?.item)).toEqual(expect.arrayContaining([undefined, 0, 1, 2]))
    const cards = (await home.nodes()).filter(({ id }) => id.startsWith("src/card.tsx#0@"))
    expect(cards.map(({ owners }) => owners[0]!.item)).toEqual([0, 1, 2])
  })

  it("changes one row's words when they are inside the row's component", async () => {
    const title = (await home.nodes()).find(({ text }) => text === "Tuesday")!
    await home.previewText(title.id, "Midweek", { item: 1 })
    await until(async () => (await home.app.locator(`[data-testid="card"]`).allInnerTexts()).join().replaceAll("\n", " ") === "Monday 1 swims,Midweek 2 swims,Wednesday 3 swims", "one row")
    await home.previewText(title.id, null, { item: 1 })
    await until(async () => await home.app.getByText("Tuesday").isVisible(), "the row's own words")
  })

  it("gives way to the saved file without a flash of the old value", async () => {
    const card = (await home.nodes()).find(({ id }) => id.startsWith("src/card.tsx#0@"))!
    await home.preview(card.id, { backgroundColor: "#00ff00" })
    await until(async () => (await style(home, "card", "background-color")) === "rgb(0, 255, 0)", "the preview")
    await home.app.evaluate(() => {
      const seen = new Set<string>()
      Object.assign(window, { seen })
      const look = () => { seen.add(getComputedStyle(document.querySelector(`[data-testid="card"]`)!).backgroundColor); requestAnimationFrame(look) }
      look()
    })
    const count = (await home.events("updated")).length
    await edited("src/card.tsx", (source) => source.replace("#eef2ff", "#00fe00"), async () => {
      await home.next("updated", count + 1)
      await until(async () => (await style(home, "card", "background-color")) === "rgb(0, 254, 0)", "the saved colour")
      await canvas.page.waitForTimeout(700)
      expect(await home.app.evaluate(() => [...(window as any).seen])).toEqual(["rgb(0, 255, 0)", "rgb(0, 254, 0)"])
    })
    await until(async () => (await style(home, "card", "background-color")) === "rgb(238, 242, 255)", "the original colour")
  })

  it("keeps the app's state through a save", async () => {
    const screen = await canvas.add(app.previewUrl, "state", "/", { x: 400 })
    await screen.setMode("use")
    await screen.app.locator(`[data-testid="counter"]`).click()
    await edited("src/app/index.tsx", (source) => source.replace("Morning swims", "Dawn swims"), async () => {
      await until(async () => (await screen.app.locator(`[data-testid="heading"]`).innerText()) === "Dawn swims", "the new words")
      expect(await screen.app.locator(`[data-testid="counter"]`).innerText()).toBe("Pressed 1")
    })
    await until(async () => (await screen.app.locator(`[data-testid="heading"]`).innerText()) === "Morning swims", "the old words")
  })

  it("stays on its page, and a sheet over its screen, when a save starts the whole app again", async () => {
    // The root layout reads a file that isn't a component, and draws nothing until it is ready, as one that loads fonts does
    const label = path.join(root, "src/label.ts")
    let details!: Screen
    let note!: Screen
    const restarting = (source: string) => `import { useEffect, useState } from "react"
import { Text } from "react-native"
import { label } from "../label"
export const named = label
${source.replace("  return (\n", `  const [ready, setReady] = useState(false)
  useEffect(() => { setTimeout(() => setReady(true), 40) }, [])
  if (!ready) return null
  return (<><Text testID="label">{label}</Text>
`).replace("</Stack>\n", "</Stack></>\n")}`
    fs.writeFileSync(label, `export const label = "One"\n`)
    try {
      await edited("src/app/_layout.tsx", restarting, async () => {
        ;[details, note] = await Promise.all([canvas.add(app.previewUrl, "stay-details", "/details/7", { x: 400 }), canvas.add(app.previewUrl, "stay-note", "/note", { x: 800, over: "/" })])
        const pages = () => Promise.all([details, note].map((screen) => screen.app.locator(":root").evaluate(() => location.pathname)))
        const reports = async () => (await details.events("path")).length + (await note.events("path")).length
        const before = await reports()
        fs.writeFileSync(label, `export const label = "Two"\n`)
        for (const screen of [details, note]) await until(async () => (await screen.app.locator(`[data-testid="label"]`).textContent({ timeout: 500 }).catch(() => "")) === "Two", "the new label")
        await until(async () => (await pages()).join() === "/details/7,/note", "both pages")
        await canvas.page.waitForTimeout(1700)
        expect(await pages()).toEqual(["/details/7", "/note"])
        expect(await note.app.locator("[data-splay-sheet]").count()).toBe(1)
        // The studio never hears of the detour, or it would think every screen leads to the first one
        expect(await reports()).toBe(before)

        // And when the page is loaded again, whoever asked for it
        await note.app.evaluate(() => location.reload())
        await until(async () => (await note.app.locator("[data-splay-sheet]").count().catch(() => 0)) === 1 && (await pages())[1] === "/note", "the sheet after loading again")
      })
      // The file may only go once nothing reads it
      await until(async () => (await details.app.locator(`[data-testid="label"]`).count().catch(() => 1)) === 0, "the layout as it was")
      await canvas.page.waitForTimeout(500)
    } finally {
      fs.rmSync(label)
      await canvas.page.waitForTimeout(1000)
    }
  })
})

// ---------- Missed updates ---------- //

describe("a frame that misses an update", () => {
  it("notices and reloads itself, and no other frame", async () => {
    const [deaf, fine] = await Promise.all([canvas.add(app.previewUrl, "deaf", "/", { x: 400 }), canvas.add(app.previewUrl, "fine", "/", { x: 800 })])
    // This frame's socket goes quiet without closing, the way a lost message would look
    await deaf.app.evaluate(() => { const real = JSON.parse; JSON.parse = (text, ...rest) => { const value = real(text, ...rest); return value && typeof value === "object" && /^update|^error/.test(value.type) ? { type: "lost" } : value } })
    await edited("src/card.tsx", (source) => source.replace("swims</Text>", "dips</Text>"), async () => {
      await until(async () => (await fine.nodes()).some(({ text }) => text === "1 dips"), "the other frame")
      expect(await deaf.app.getByText("1 swims").count()).toBe(1)
      await deaf.next("ready", 2)
      await until(async () => (await deaf.nodes()).some(({ text }) => text === "1 dips"), "the frame to catch up")
      expect(await fine.events("ready")).toHaveLength(1)
    })
    await until(async () => (await deaf.nodes()).some(({ text }) => text === "1 swims"), "the original words")
  })
})

// ---------- Look ---------- //

describe("look", () => {
  it("follows the browser's light or dark when it is opened on its own, as for a picture", async () => {
    const page = await canvas.page.context().browser()!.newPage({ colorScheme: "dark" })
    await page.goto(app.frameUrl("alone", "/"))
    await page.getByText("Morning swims").waitFor()
    expect(await page.locator('[data-testid="page"]').evaluate((element) => getComputedStyle(element).backgroundColor)).toBe("rgb(11, 16, 32)")
    await page.close()
  })

  it("switches one frame between light and dark, and the app's own hook hears it", async () => {
    const screen = await canvas.add(app.previewUrl, "dark", "/", { x: 400 })
    await screen.setScheme("dark")
    await until(async () => (await style(screen, "page", "background-color")) === "rgb(11, 16, 32)", "dark mode")
    expect(await style(home, "page", "background-color")).toBe("rgb(255, 255, 255)")
    await screen.setScheme("light")
    await until(async () => (await style(screen, "page", "background-color")) === "rgb(255, 255, 255)", "light mode")
  })

  it("presents a sheet over the screen it belongs to", async () => {
    const screen = await canvas.add(app.previewUrl, "note", "/note", { over: "/", x: 400 })
    expect((await screen.next("ready")).path).toBe("/note")
    const note = await node(screen, "A note about the water")
    expect(note.rect.y).toBeGreaterThan(380)
    expect((await screen.hitTest(196, 160)).length).toBeGreaterThan(0)
    expect(await screen.app.getByText("Morning swims").isVisible()).toBe(true)
  })

  it("marks parts that only exist on a phone, and draws the rest", async () => {
    const screen = await canvas.add(app.previewUrl, "native", "/native", { x: 400 })
    const { parts } = await screen.next("nativeOnly")
    expect(parts.map(({ name }) => name)).toContain("PretendMap")
    expect(await screen.app.getByText("Above the map").isVisible()).toBe(true)
    expect((await screen.nodes()).find(({ name }) => name === "PretendMap")!.rect.height).toBe(200)
  })

  it("draws a picture of itself that matches the screen", async () => {
    const image = (await home.snapshot(1))!
    expect(image).toMatch(/^data:image\/webp/)
    const real = `data:image/png;base64,${(await canvas.page.screenshot({ clip: { x: 0, y: 0, width: 393, height: 852 } })).toString("base64")}`
    const difference = await canvas.page.evaluate(async (images) => {
      const [one, two] = await Promise.all(images.map(async (src) => {
        const image = new Image(); image.src = src; await image.decode()
        const context = Object.assign(document.createElement("canvas"), { width: 393, height: 852 }).getContext("2d")!
        context.drawImage(image, 0, 0, 393, 852)
        return context.getImageData(0, 0, 393, 852).data
      }))
      let far = 0
      for (let i = 0; i < one!.length; i += 4) if (Math.abs(one![i]! - two![i]!) + Math.abs(one![i + 1]! - two![i + 1]!) + Math.abs(one![i + 2]! - two![i + 2]!) > 90) far++
      return far / (one!.length / 4)
    }, [image, real])
    expect(difference).toBeLessThan(0.02)
  })
})

// ---------- Mistakes ---------- //

describe("mistakes", () => {
  it("explains code that doesn't compile, keeps the last good screen, and recovers", async () => {
    const at = updates.length, errors = (await home.events("error")).length
    let late!: Screen
    await edited("src/card.tsx", (source) => source.replace("return (", "return ( <"), async () => {
      await until(() => updates.slice(at).some(Boolean), "the build error")
      expect(updates.slice(at).find(Boolean)).toMatchObject({ file: expect.stringContaining("src/card.tsx"), line: expect.any(Number) })
      expect(await home.app.getByText("Morning swims").isVisible()).toBe(true)
      expect(await home.strangers()).toEqual([])
      // The studio says it once, so the screens don't each say it too
      expect((await home.events("error")).length).toBe(errors)
      late = await canvas.add(app.previewUrl, "late", "/", { x: 400 })
      await late.next("error")
    })
    await until(() => updates.at(-1) === null, "the fix")
    // A page that opened meanwhile had nothing to show, and comes to life by itself
    await late.app.getByText("Morning swims").waitFor({ timeout: 10_000 })
  })

  // Metro looks up the source lines of what an app logs, and that lookup used to swallow a save made at the same moment
  it("shows a save made while the app is logging, without reloading", async () => {
    const readies = (await home.events("ready")).length
    for (const heading of ["Noisy one", "Noisy two", "Noisy three"]) {
      await edited("src/app/index.tsx", (source) => source.replace("Morning swims", heading), async () => {
        // What Expo sends for each message
        const logging = home.app.evaluate(async () => {
          const file = performance.getEntriesByType("resource").find(({ name }) => name.includes(".bundle"))!.name
          const body = JSON.stringify({ stack: [{ file, lineNumber: 5000, column: 10, methodName: "log" }] })
          for (let i = 0; i < 40; i++) {
            void fetch("/symbolicate", { method: "POST", headers: { "content-type": "application/json" }, body })
            await new Promise((resolve) => setTimeout(resolve, 10))
          }
        })
        await home.app.getByText(heading).first().waitFor({ timeout: 2000 })
        await logging
      })
      await home.app.getByText("Morning swims").first().waitFor({ timeout: 2000 })
    }
    expect((await home.events("ready")).length).toBe(readies)
  })

  it("shows a save made while another page is loading, without reloading", async () => {
    const readies = (await home.events("ready")).length
    const bundle = await home.app.evaluate(() => performance.getEntriesByType("resource").find(({ name }) => name.includes(".bundle"))!.name)
    for (const heading of ["Early one", "Early two", "Early three"]) {
      await edited("src/app/index.tsx", (source) => source.replace("Morning swims", heading), async () => {
        // Pages asking for the code before Metro has told the open ones about the change
        for (let i = 0; i < 12; i++) { void fetch(bundle).then((response) => response.arrayBuffer(), () => null); await new Promise((resolve) => setTimeout(resolve, 8)) }
        await home.app.getByText(heading).first().waitFor({ timeout: 2000 })
      })
      await home.app.getByText("Morning swims").first().waitFor({ timeout: 2000 })
    }
    expect((await home.events("ready")).length).toBe(readies)
  })

  it("reports an error in the app with the line it came from, and draws nothing over the app", async () => {
    const screen = await canvas.add(app.previewUrl, "error", "/", { x: 400 })
    await screen.setMode("use")
    const line = fs.readFileSync(path.join(root, "src/app/index.tsx"), "utf8").split("\n").findIndex((text) => text.includes("setCount(count + 1)")) + 1
    await edited("src/app/index.tsx", (source) => source.replace("setCount(count + 1)", `{ throw new Error("The tide went out") }`), async () => {
      await screen.next("updated")
      await screen.app.locator(`[data-testid="counter"]`).click()
      expect(await screen.next("error")).toMatchObject({ message: expect.stringContaining("The tide went out"), file: "src/app/index.tsx", line })
      expect(await screen.strangers()).toEqual([])
    })
  })

  it("reports a screen that fails while drawing, without Expo's own error page", async () => {
    await edited("src/app/note.tsx", (source) => source.replace("return (", `if (Date.now() > 0) throw new Error("No note")\n  return (`), async () => {
      const screen = await canvas.add(app.previewUrl, "failing", "/note", { x: 400 })
      expect(await screen.next("error")).toMatchObject({ message: expect.stringContaining("No note"), file: "src/app/note.tsx" })
      expect(await screen.strangers()).toEqual([])
    })
  })

  it("draws nothing of Expo's over the app", async () => {
    // The button and banners arrive a little after the app
    await new Promise((resolve) => setTimeout(resolve, 1500))
    expect(await home.strangers()).toEqual([])
  })
})

// ---------- Saved state ---------- //

describe("saved state", () => {
  it("gives every frame its own storage, and shares one frame's when asked", async () => {
    const [one, two] = await Promise.all([canvas.add(app.previewUrl, "one", "/", { x: 400 }), canvas.add(app.previewUrl, "two", "/", { x: 800 })])
    await one.app.evaluate(async () => {
      localStorage.setItem("signed-in", "yes")
      document.cookie = "session=abc; path=/"
      const open = indexedDB.open("app", 3)
      open.onupgradeneeded = () => open.result.createObjectStore("things", { keyPath: "id" }).put({ id: 1, when: new Date(5), bytes: new Uint8Array([1, 2]), tags: new Set(["a"]) })
      await new Promise((resolve) => (open.onsuccess = resolve))
      open.result.close()
      const file = await (await (await navigator.storage.getDirectory()).getDirectoryHandle("db", { create: true })).getFileHandle("app.sqlite", { create: true })
      const writer = await file.createWritable(); await writer.write("rows"); await writer.close()
    })
    expect(await two.app.evaluate(() => localStorage.getItem("signed-in"))).toBeNull()

    // Many apps write only when the phone puts them in the background
    await one.app.evaluate(() => document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") localStorage.setItem("late", "saved") }))

    app.setSeed(await one.capture())
    expect(app.hasSeed).toBe(true)
    const three = await canvas.add(app.previewUrl, "three", "/", { x: 1200 })
    expect(await three.app.evaluate(async () => {
      const open = indexedDB.open("app")
      await new Promise((resolve) => (open.onsuccess = resolve))
      const get = open.result.transaction("things").objectStore("things").get(1)
      await new Promise((resolve) => (get.onsuccess = resolve))
      const file = await (await (await (await navigator.storage.getDirectory()).getDirectoryHandle("db")).getFileHandle("app.sqlite")).getFile()
      return { local: localStorage.getItem("signed-in"), late: localStorage.getItem("late"), cookie: document.cookie, when: get.result.when.getTime(), bytes: [...get.result.bytes], tags: [...get.result.tags], file: await file.text(), version: open.result.version }
    })).toEqual({ local: "yes", late: "saved", cookie: "session=abc", when: 5, bytes: [1, 2], tags: ["a"], file: "rows", version: 3 })
  })
})

// ---------- Safety ---------- //

describe("safety", () => {
  const ask = (host: string, origin?: string) => new Promise<http.IncomingMessage>((resolve, reject) => {
    http.get({ host: "127.0.0.1", port: 4110, path: "/", headers: { host, accept: "text/html", ...(origin ? { origin } : {}) } }, (response) => { response.resume(); resolve(response) }).on("error", reject)
  })

  it("answers only names of this machine, and lets only this machine's pages show or read it", async () => {
    expect((await ask("evil.example:4110")).statusCode).toBe(403)
    expect((await ask("home.app.localhost:4110", "https://evil.example")).statusCode).toBe(403)
    expect((await ask("home.app.localhost:4110", "http://localhost:3000")).statusCode).toBe(403)
    const page = await ask("home.app.localhost:4110")
    expect(page.statusCode).toBe(200)
    expect(page.headers["content-security-policy"]).toBe("frame-ancestors http://localhost:* http://*.localhost:* http://127.0.0.1:*")
  })

  // Safari sends "cross-site" between two names under localhost, so what is shared has to be asked for with an origin
  it("gives its own pages what they share in Safari too, and no one else", async () => {
    const get = (url: string, headers: Record<string, string>) => new Promise<{ status: number; text: string }>((resolve, reject) => {
      const { pathname, search } = new URL(url)
      http.get({ host: "127.0.0.1", port: 4110, path: pathname + search, headers: { host: new URL(url).host, ...headers } }, (response) => {
        let text = ""
        response.on("data", (chunk) => (text += chunk)).on("end", () => resolve({ status: response.statusCode!, text }))
      }).on("error", reject)
    })
    const safari = { "sec-fetch-site": "cross-site", "sec-fetch-mode": "cors", "sec-fetch-dest": "script" }
    const page = await get("http://home.app.localhost:4110/", { "sec-fetch-dest": "iframe", "sec-fetch-mode": "navigate", "sec-fetch-site": "cross-site" })
    const shared = [...page.text.matchAll(/<script src="([^"]+)"([^>]*)>/g)]
    expect(shared).toHaveLength(1)
    for (const [, src, rest] of shared) {
      expect(rest).toContain("crossorigin")
      expect((await get(src!, { ...safari, origin: "http://home.app.localhost:4110" })).status).toBe(200)
      expect((await get(src!, { ...safari, origin: "https://evil.example" })).status).toBe(403)
      expect((await get(src!, { ...safari, "sec-fetch-mode": "no-cors" })).status).toBe(403)
    }
  })

  it("tells no other site about a save, on its own port or on Expo's", async () => {
    const expo = Number(new URL(app.metroUrl).port)
    const connect = (port: number, headers: Record<string, string>, path = "/hot") => new Promise<number>((resolve, reject) => {
      const request = http.get({ host: "127.0.0.1", port, path, headers: { connection: "Upgrade", upgrade: "websocket", "sec-websocket-version": "13", "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==", ...headers } }, (response) => { response.resume(); resolve(response.statusCode!) })
      request.on("upgrade", (_, socket) => { socket.destroy(); resolve(101) }).on("error", reject)
    })
    const script = (port: number, host: string) => new Promise<number>((resolve, reject) => {
      http.get({ host: "127.0.0.1", port, path: "/node_modules/expo-router/entry.bundle?platform=web", headers: { host, "sec-fetch-site": "cross-site", "sec-fetch-mode": "no-cors", "sec-fetch-dest": "script" } }, (response) => { response.destroy(); resolve(response.statusCode!) }).on("error", reject)
    })
    for (const [port, host, own] of [[4110, "home.app.localhost:4110", "http://home.app.localhost:4110"], [expo, `127.0.0.1:${expo}`, `http://localhost:${expo}`]] as const) {
      expect(await connect(port, { host, origin: own })).toBe(101)
      expect(await connect(port, { host, origin: "https://evil.example" })).toBe(403)
      expect(await connect(port, { host, origin: "null" })).toBe(403)
      expect(await connect(port, { host: `evil.example:${port}` })).toBe(403)
      expect(await script(port, host)).toBe(403)
    }
  })

  it("leaves the phone's own bundle free of stamps", async () => {
    const url = new URL((await (await fetch(app.metroUrl, { headers: { "expo-platform": "ios", accept: "application/json" } })).json()).launchAsset.url)
    const bundle = await (await fetch(`${app.metroUrl}${url.pathname}${url.search}`)).text()
    expect(bundle).toContain("Morning swims")
    expect(bundle).not.toContain("data-splay")
  })

  it("changes nothing in the app's folder, and ends every process it started", async () => {
    await app.stop()
    expect(changes(before, fingerprint(root))).toEqual([])
    expect(processes.length).toBeGreaterThan(0)
    for (const { pid } of processes) expect(() => process.kill(-pid!, 0)).toThrow()
    await expect(fetch("http://127.0.0.1:4110/")).rejects.toThrow()
  })
})
