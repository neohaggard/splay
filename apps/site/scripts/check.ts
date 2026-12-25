/**
 * Checks the built site the way a visitor meets it: in a real browser, from plain files. Build first, then `bun run test`.
 */
import assert from "node:assert/strict"
import { existsSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { after, before, describe, test } from "node:test"
import { fileURLToPath } from "node:url"
import { chromium, type Browser, type BrowserContextOptions, type Page } from "playwright"
import { DMG, INSTALL, REPO, SAMPLE } from "../src/data/commands.ts"
import { StaticServer } from "./serve.ts"

const site = join(dirname(fileURLToPath(import.meta.url)), ".."), repo = join(site, "../.."), dist = join(site, "dist")
const PAGES = ["/", "/docs/", "/404.html"]
/** The folder the site was built for, when it isn't the top of its host. */
const BASE = (process.env.SITE_BASE ?? "").replace(/\/$/, "")
let server: StaticServer, browser: Browser

before(async () => {
  assert.ok(existsSync(join(dist, "index.html")), "Build the site first: bun run build")
  server = await StaticServer.start(dist, 4643, BASE)
  browser = await chromium.launch()
})
after(async () => { await browser.close(); await server.close() })

/** Opens a page, and fails the test at the end if anything broke on the way. */
async function visit(path: string, options: BrowserContextOptions, work: (page: Page) => Promise<void>): Promise<void> {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, ...options }), problems: string[] = []
  page.on("pageerror", (error) => problems.push(error.message))
  page.on("console", (message) => { if (message.type() === "error") problems.push(message.text()) })
  page.on("requestfailed", (request) => problems.push(`${request.url()} ${request.failure()?.errorText}`))
  page.on("request", (request) => { if (!request.url().startsWith(server.url) && !/^(data|blob|about):/.test(request.url())) problems.push(`Asked another site: ${request.url()}`) })
  await page.goto(server.url + path, { waitUntil: "load" })
  await work(page)
  assert.deepEqual(problems, [])
  await page.close()
}

/** Goes to the live screen and waits until the card is selected. */
async function toLive(page: Page): Promise<void> {
  await page.evaluate(() => document.getElementById("edit")!.scrollIntoView({ behavior: "instant" }))
  await page.locator(".stage[data-live][data-step='2'] .band").first().waitFor({ timeout: 20_000 })
  await page.locator(".panel .line").first().waitFor()
  await page.waitForTimeout(1200)
}

describe("what the site says", () => {
  test("its colours are the studio's", () => {
    const read = (file: string, selector: string) => {
      const css = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, ""), found = new Map<string, string>()
      for (const block of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) if (block[1]!.trim().split(/\s*,\s*/).some((one) => one.endsWith(selector))) for (const [, name, value] of block[2]!.matchAll(/(--[\w-]+):\s*([^;]+);/g)) found.set(name!, value!.replace(/\s+/g, " ").trim())
      return found
    }
    const theme = readFileSync(join(repo, "apps/studio/src/styles/theme.css"), "utf8")
    for (const [ours, theirs] of [[":root", /@theme[^{]*$|:root/], ['[data-theme="dark"]', /dark/]] as const) {
      const colours = [...read(join(site, "src/styles/base.css"), ours)].filter(([name, value]) => /^--(desk|sheet|raise|well|line|ink|pick|good|bad|fan)/.test(name) && value.startsWith("oklch"))
      assert.ok(colours.length > 25)
      for (const [name, value] of colours) assert.ok(theme.replace(/\s+/g, " ").includes(value), `${name} (${ours}) is ${value} here and something else in the studio (${theirs})`)
    }
  })

  test("the README gives the same commands and download", () => {
    const readme = readFileSync(join(repo, "README.md"), "utf8")
    for (const line of [INSTALL, SAMPLE]) assert.ok(readme.includes(`\n${line}\n`), line)
    assert.ok(readme.includes(`(${DMG})`), DMG)
  })

  test("the engine still accepts the edit the page starts with", () => {
    const source = JSON.parse(readFileSync(join(dist, "sample/source.json"), "utf8")) as Record<string, string>
    for (const [file, text] of Object.entries(source)) assert.equal(text, readFileSync(join(repo, "examples/shoal", file), "utf8"), `${file} changed in the sample. Run: bun run sample`)
  })
})

describe("every page", () => {
  test("links go somewhere", async () => {
    for (const path of PAGES) await visit(path, {}, async (page) => {
      for (const href of await page.locator("a[href]").evaluateAll((links) => links.map((link) => (link as HTMLAnchorElement).href))) {
        if (href === REPO || href === DMG) continue
        assert.ok(href.startsWith(`${server.url}/`), href)
        const url = new URL(href), path = url.pathname.slice(BASE.length), file = join(dist, path.endsWith("/") ? `${path}index.html` : path)
        assert.ok(existsSync(file), href)
        if (url.hash) assert.match(readFileSync(file, "utf8"), new RegExp(`id="${url.hash.slice(1)}"`), href)
      }
      // A picture has its own words, or is part of a drawing that has them
      assert.equal(await page.locator("img:not([alt]), img[alt='']").evaluateAll((images) => images.filter((one) => !one.closest("[role=img][aria-label]")).length), 0)
      assert.equal(await page.locator("h1").count(), 1)
    })
  })

  test("nothing is wider than the window", async () => {
    for (const path of PAGES) for (const width of [320, 390, 768, 1024, 1440, 1920, 2560]) await visit(path, { viewport: { width, height: 900 } }, async (page) => {
      await page.waitForTimeout(300)
      assert.ok((await page.evaluate(() => document.documentElement.scrollWidth)) <= width, `${path} at ${width}`)
      // The bar is fixed, so what sticks out of it doesn't widen the page. Long commands go on below, clear of the button
      const out = await page.locator(".bar a, .bar button, .command span").evaluateAll((all) => all.filter((one) => one.getBoundingClientRect().right > innerWidth || one.scrollWidth > one.clientWidth + 1 && one.matches("span")).map((one) => one.textContent))
      assert.deepEqual(out, [], `${path} at ${width}`)
    })
  })

  test("it starts light on a computer set to dark, and the button's choice is kept", async () => {
    await visit("/docs/", { colorScheme: "dark" }, async (page) => {
      const picture = page.locator("img[src*='typing-light']"), theme = () => page.evaluate(() => document.documentElement.dataset.theme)
      const shown = async () => { await picture.scrollIntoViewIfNeeded(); await page.waitForTimeout(300); return picture.evaluate((image) => (image as HTMLImageElement).currentSrc) }
      assert.equal(await theme(), "light")
      assert.match(await shown(), /typing-light/)
      // The bar leaves while you read down, and comes back at the top
      await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }))
      await page.locator(".theme").click()
      assert.match(await shown(), /typing-dark/)
      await page.reload()
      assert.equal(await theme(), "dark")
    })
  })

  test("the card and the icon are there", async () => {
    for (const file of ["card.png", "favicon.svg"]) assert.ok(existsSync(join(dist, file)), file)
  })
})

describe("the first screen", () => {
  test("a card that is still face down has its part's colour", async () => {
    await visit("/", {}, async (page) => {
      const colours = await page.locator(".board .back").evaluateAll((backs) => new Set(backs.map((back) => getComputedStyle(back).backgroundColor)).size)
      // Six parts with a colour of their own, and the leftover screens in neutral ink
      assert.equal(colours, 7)
    })
  })
})

describe("scrolling through the tour", () => {
  /** Where three cards are, and how big a label is, in every frame until the page has been still for a while. */
  const record = (page: Page, scroll: () => Promise<void>) => page.evaluate(() => {
    const all: number[][] = ((window as unknown as { frames: number[][] }).frames = []), boards = document.querySelectorAll(".board"), label = document.querySelector(".part span")!
    const look = () => {
      all.push([performance.now(), scrollY, label.getBoundingClientRect().height, ...[0, 7, 15].flatMap((i) => { const box = boards[i]!.getBoundingClientRect(); return [box.x + box.width / 2, box.y + box.height / 2] })])
      requestAnimationFrame(look)
    }
    look()
  }).then(scroll).then(() => page.waitForTimeout(1400)).then(() => page.evaluate(() => (window as unknown as { frames: number[][] }).frames))
  const wheel = async (page: Page, times: number, by: number) => { for (let i = 0; i < times; i++) { await page.mouse.wheel(0, by); await page.waitForTimeout(25) } }
  const step = (page: Page) => page.locator(".stage").getAttribute("data-step")

  test("the first turn of the wheel already moves the cards, and stopping there finishes the move", async () => {
    await visit("/", {}, async (page) => {
      await page.waitForTimeout(2500)
      const frames = await record(page, async () => { await wheel(page, 2, 100) })
      const moved = frames.find((frame) => Math.hypot(frame[3]! - frames[0]![3]!, frame[4]! - frames[0]![4]!) > 4)
      assert.ok(moved && moved[1]! <= 200, `the first card moved at ${moved?.[1]} px`)
      assert.equal(await step(page), "1")
      assert.equal(await page.locator(".stage[data-moving]").count(), 0)
      // Going on from there never takes back what already happened
      const on = await record(page, async () => { await wheel(page, 1, 100) })
      assert.ok(on.every((frame) => Math.abs(frame[3]! - on[0]![3]!) < 1), "the cards went back")
    })
  })

  test("hurrying and turning round never makes anything jump", async () => {
    await visit("/", {}, async (page) => {
      await page.waitForTimeout(2500)
      const frames = await record(page, async () => { await wheel(page, 9, 120); await wheel(page, 7, -120); await wheel(page, 14, 140); await wheel(page, 20, -160) })
      for (let i = 1; i < frames.length; i++) {
        const [was, is] = [frames[i - 1]!, frames[i]!], time = Math.max(16, is[0]! - was[0]!) / 1000
        for (const at of [3, 5, 7]) assert.ok(Math.hypot(is[at]! - was[at]!, is[at + 1]! - was[at + 1]!) < 9000 * time + 160, `a card leapt, ${JSON.stringify([was, is])}`)
        assert.ok(Math.abs(is[2]! / was[2]! - 1) < 0.1, `a label went from ${was[2]} to ${is[2]} high at once`)
      }
      assert.equal(await step(page), "0")
      assert.ok(Math.hypot(frames.at(-1)![3]! - frames[0]![3]!, frames.at(-1)![4]! - frames[0]![4]!) < 1, "the hand came back somewhere else")
    })
  })

  test("a swipe that starts on a slider scrolls, and leaves its value alone", async () => {
    await visit("/", { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }, async (page) => {
      await toLive(page)
      const touch = await page.context().newCDPSession(page), slider = page.locator(".panel [role=slider]").first(), box = (await slider.boundingBox())!, value = await slider.getAttribute("aria-valuenow"), from = await page.evaluate(() => scrollY)
      const at = (type: string, y?: number) => touch.send("Input.dispatchTouchEvent", { type: type as "touchStart", touchPoints: y === undefined ? [] : [{ x: box.x + 20, y }] })
      await at("touchStart", box.y + 20)
      for (let i = 1; i <= 12; i++) { await at("touchMove", box.y + 20 - i * 18); await page.waitForTimeout(16) }
      await at("touchEnd")
      await page.waitForTimeout(600)
      assert.ok((await page.evaluate(() => scrollY)) > from + 80)
      assert.equal(await slider.getAttribute("aria-valuenow"), value)
    })
  })
})

describe("the live screen", () => {
  test("the corner handle never lies on the card's words", async () => {
    await visit("/", {}, async (page) => {
      await toLive(page)
      const knob = await page.locator(".knob").boundingBox(), words = await page.frameLocator('iframe[title="Shoal, Today, running"]').getByText(/^Tomorrow/).first().boundingBox()
      assert.ok(knob!.x + knob!.width <= words!.x + 1 || knob!.y + knob!.height <= words!.y + 1, JSON.stringify({ knob, words }))
    })
  })

  test("dragging changes the source, the diff follows, and undo puts it back", async () => {
    await visit("/", {}, async (page) => {
      await toLive(page)
      const band = await page.locator(".band").last().boundingBox(), line = page.locator(".panel pre")
      assert.match(await line.innerText(), /padding: space\.lg/)
      await page.mouse.move(band!.x + band!.width / 2, band!.y + band!.height / 2)
      await page.mouse.down()
      await page.mouse.move(band!.x + band!.width / 2 + 8, band!.y + band!.height / 2 + 8, { steps: 6 })
      await page.mouse.up()
      await page.waitForTimeout(700)
      const written = await line.innerText()
      assert.doesNotMatch(written, /padding: space\.lg,/)
      assert.match(await page.locator("[data-diff]").innerText(), /by you/)
      while (await page.locator(".undo").isEnabled()) { await page.locator(".undo").click(); await page.waitForTimeout(400) }
      assert.match(await line.innerText(), /padding: space\.lg/)
      assert.doesNotMatch(await page.locator("[data-diff]").innerText(), /by you/)
    })
  })

  test("words change where they are written, and a refusal says why", async () => {
    await visit("/", {}, async (page) => {
      await toLive(page)
      const screen = (await page.locator(".face iframe").boundingBox())!, scale = screen.width / 440, diff = page.locator("[data-diff]")
      const say = async (y: number, words: string) => {
        await page.mouse.click(screen.x + 120 * scale, screen.y + y * scale)
        await page.waitForTimeout(500)
        const field = page.locator(".panel .row.text input")
        await field.fill(words)
        await field.press("Enter")
        await page.waitForTimeout(500)
      }
      // The card's title is in the list of meets, not in the card
      await say(745, "Around the Bay")
      assert.match(await diff.innerText(), /src\/data\/meets\.ts[\s\S]*Around the Bay/)
      await page.locator(".undo").click()
      await page.waitForTimeout(400)
      assert.doesNotMatch(await diff.innerText(), /by you/)
      // Part of this one is worked out while the app runs
      await say(654, "High tide")
      assert.match(await page.locator(".panel footer").innerText(), /has to stay/)
      assert.doesNotMatch(await diff.innerText(), /by you/)
    })
  })

  test("it works with the keyboard alone", async () => {
    await visit("/", {}, async (page) => {
      await toLive(page)
      const slider = page.locator(".panel [role=slider]").first()
      await slider.focus()
      const before = await slider.getAttribute("aria-valuenow")
      await page.keyboard.press("ArrowRight")
      await page.waitForTimeout(500)
      assert.notEqual(await page.locator(".panel [role=slider]").first().getAttribute("aria-valuenow"), before)
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("role")), "slider")
    })
  })

  test("it works by touch on a phone", async () => {
    await visit("/", { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 }, async (page) => {
      await toLive(page)
      assert.match(await page.locator(".panel pre").innerText(), /padding: space\.lg/)
      const track = await page.locator(".panel .track").first().boundingBox()
      await page.touchscreen.tap(track!.x + track!.width - 4, track!.y + track!.height / 2)
      await page.waitForTimeout(700)
      assert.doesNotMatch(await page.locator(".panel pre").innerText(), /padding: space\.lg,/)
    })
  })

  test("it starts from the browser's cache too, every time", async () => {
    await visit("/", {}, async (page) => {
      for (let i = 0; i < 6; i++) { await page.goto(`${server.url}/?visit=${i}#edit`); await page.locator(".stage[data-live]").waitFor({ timeout: 20_000 }) }
    })
  })

  test("with less motion, the hand is open and the steps still work", async () => {
    await visit("/", { reducedMotion: "reduce" }, async (page) => {
      assert.equal(await page.locator(".board[data-up]").count() > 0, true)
      await toLive(page)
    })
  })

  test("with data saving on, the app loads only when it is reached", async () => {
    const page = await browser.newPage()
    await page.addInitScript(() => Object.defineProperty(navigator, "connection", { value: { saveData: true, effectiveType: "4g" } }))
    const asked: string[] = []
    page.on("request", (request) => asked.push(request.url()))
    await page.goto(server.url)
    await page.waitForTimeout(3500)
    assert.deepEqual(asked.filter((url) => /app\.js|source\.json|@2x/.test(url)), [])
    await page.close()
  })

  test("without scripts, the words and pictures are still there", async () => {
    await visit("/", { javaScriptEnabled: false }, async (page) => {
      for (const heading of ["See your whole Expo app at once", "Drag the card. Read the line.", "Try it on your app"]) assert.ok(await page.getByRole("heading", { name: heading }).isVisible(), heading)
      assert.equal(await page.locator(".board img").evaluateAll((all) => all.filter((one) => one.getBoundingClientRect().width > 80 && one.checkVisibility({ visibilityProperty: true })).length), 16)
    })
  })
})
