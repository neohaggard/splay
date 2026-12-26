import type { Page } from "@playwright/test"

import { expect, test } from "./studio"

const palette = (page: Page) => page.locator("[data-palette] button")
/** What doesn't fit where it is written. */
const cut = (page: Page, within: string) => page.locator(within).evaluateAll(all => all.flatMap(e => [e, ...e.querySelectorAll("*")]).filter(e => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== "visible" && e.clientWidth > 0).map(e => e.textContent))
const zoom = (page: Page, z: number) => page.evaluate(async to => { const path = "/src/canvas/camera.ts", { camera } = await import(path); camera.set({ ...camera.view, z: to }) }, z)

test("theme colours have their whole name, and are the dark ones when the screens are dark", async ({ studio, page }) => {
  await studio.open()
  expect(await cut(page, "[data-palette]")).toEqual([])
  const ink = palette(page).filter({ hasText: "ink" }).first(), light = await ink.evaluate(e => getComputedStyle(e).backgroundColor)
  await page.getByRole("group", { name: "App theme for every screen" }).getByRole("button", { name: "Dark" }).click()
  await expect.poll(() => palette(page).filter({ hasText: "ink" }).first().evaluate(e => getComputedStyle(e).backgroundColor)).not.toBe(light)
  expect(await cut(page, "[data-palette]")).toEqual([])
  // What is edited is what is shown: the dark value, on the dark screens
  const words = studio.inside("/you").getByText("Badges", { exact: true }), was = await words.evaluate(e => getComputedStyle(e).color)
  await palette(page).filter({ hasText: "ink" }).first().click()
  await page.getByLabel("Hex").fill("#ff00aa")
  await page.keyboard.press("Enter")
  await expect.poll(() => words.evaluate(e => getComputedStyle(e).color)).toBe("rgb(255, 0, 170)")
  await page.keyboard.press("Escape")
  await page.getByRole("group", { name: "App theme for every screen" }).getByRole("button", { name: "Light" }).click()
  await expect.poll(() => words.evaluate(e => getComputedStyle(e).color)).not.toBe("rgb(255, 0, 170)")
  expect(was).not.toBe("rgb(255, 0, 170)")
})

test("lighting up a colour marks only what is drawn in it, and counts the same", async ({ studio, page }) => {
  await studio.open()
  await palette(page).filter({ hasText: "coral" }).first().hover()
  const marks = page.locator(".mark[data-kind=ghost]")
  await expect.poll(() => marks.count()).toBeGreaterThan(0)
  const lit = await page.evaluate(async () => {
    const [store, frames] = await Promise.all(["/src/state/store.ts", "/src/state/frames.ts"].map(path => import(path))), { ghosts } = store.get(), colour = document.createElement("i")
    document.body.append(colour)
    colour.style.color = String(store.get().project.tokens.find((t: { name: string }) => t.name === "colors.coral").value)
    const coral = getComputedStyle(colour).color.replaceAll(" ", "")
    colour.remove()
    return Promise.all(ghosts.map(async (g: { board: string; level: { key: string } }) => String((await frames.frames.get(g.board).inspect(g.level.key)).paints).split(" ").includes(coral)))
  })
  expect(lit.length).toBe(await marks.count())
  expect(lit.every(Boolean)).toBe(true)
  await palette(page).filter({ hasText: "coral" }).first().click()
  await expect(page.locator("[data-reach]")).toContainText(lit.length === 1 ? "one place" : `${lit.length} places`)
})

test("the theme's first group has no second heading saying the same", async ({ studio, page }) => {
  await studio.open()
  await page.getByRole("tab", { name: "Theme" }).click()
  await expect(page.getByRole("tabpanel").getByText(/^Colours$/)).toHaveCount(1)
  await expect(page.getByRole("tabpanel").getByText(/^Colors$/i)).toHaveCount(0)
})

test("a long path keeps its end", async ({ studio, page }) => {
  await studio.open()
  await page.evaluate(async () => { const path = "/src/state/store.ts", { get, set } = await import(path); set({ project: { ...get().project, root: "/Volumes/Work/Projects/A client with a long name/mobile/apps/shoal" } }) })
  await page.locator("header [aria-haspopup]").first().click()
  const path = page.getByTitle(/apps\/shoal$/)
  const { end, right } = await path.evaluate(e => { const range = document.createRange(), text = e.querySelector("bdi")!.firstChild!; range.setStart(text, text.textContent!.length - 5); range.setEnd(text, text.textContent!.length); return { end: range.getBoundingClientRect(), right: e.getBoundingClientRect() } })
  expect(end.width).toBeGreaterThan(10)
  expect(end.right).toBeLessThanOrEqual(right.right + 1)
  expect(end.left).toBeGreaterThanOrEqual(right.left)
})

test("undo is only offered when there is something to undo", async ({ studio, page }) => {
  await studio.open()
  await page.keyboard.press("Meta+k")
  await expect(page.getByRole("option", { name: /See what changed/ })).toBeVisible()
  await expect(page.getByRole("option", { name: /^Undo/ })).toHaveCount(0)
  await page.keyboard.press("Escape")
  await studio.selectBadge()
  await page.keyboard.press("Meta+d")
  await expect(studio.changes).toHaveText("Changes1")
  await page.keyboard.press("Meta+k")
  await expect(page.getByRole("option", { name: /^Undo/ })).toHaveCount(1)
})

test("undoing something that was added selects what was selected before", async ({ studio, page }) => {
  await studio.open()
  await studio.selectBadge()
  const row = page.locator("[role=treeitem][aria-selected=true]"), was = await row.first().innerText()
  await page.getByRole("button", { name: "Insert" }).click()
  await page.getByRole("menuitem", { name: "Box" }).click()
  await expect(studio.changes).toHaveText("Changes1")
  await expect(studio.heading).not.toHaveText("Badge")
  await page.keyboard.press("Meta+z")
  await expect(studio.heading).toHaveText("Badge")
  expect(await row.first().innerText()).toBe(was)
})

test("a message lies clear of the map in a small window", async ({ studio, page }) => {
  await page.setViewportSize({ width: 1024, height: 700 })
  await studio.open()
  await studio.zoomTo("/you")
  await page.evaluate(async () => { const path = "/src/state/store.ts", { toast } = await import(path); toast("Undone: “The water is good until 9:40” text size 53") })
  const map = (await page.locator("[data-map]").boundingBox())!, note = (await page.locator("[data-toast]").boundingBox())!
  expect(note.x + note.width < map.x || note.y + note.height < map.y, "beside or above").toBe(true)
  expect(note.x).toBeGreaterThan(255)
})

test("every name can be read from far away", async ({ studio, page }) => {
  await studio.open()
  for (const z of [0.12, 0.16, 0.23]) {
    await zoom(page, z)
    await page.waitForTimeout(150)
    expect(await cut(page, "[data-board-label]"), `${z}`).toEqual([])
    const over = await page.locator("[data-board-label]").evaluateAll(all => { const r = all.map(e => e.getBoundingClientRect()); return r.filter((a, i) => r.some((b, j) => i < j && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1)).length })
    expect(over, `overlapping at ${z}`).toBe(0)
  }
})

test("a screen that draws nothing says so, and leads to the one that opens it", async ({ studio, page }) => {
  await studio.open("?blank")
  const note = studio.screen("/spot/[id]").locator("[data-blank]")
  await expect(note).toContainText("Spot shows nothing until")
  await expect(page.locator("[data-blank]")).toHaveCount(1)
  await note.getByRole("button", { name: /^Use / }).click()
  await expect(page.getByRole("group", { name: "Mode" }).getByRole("button", { name: "Use" })).toHaveAttribute("aria-pressed", "true")
})

test("? works straight after Escape closes a menu", async ({ studio, page }) => {
  await studio.open()
  await studio.selectBadge()
  await page.getByRole("button", { name: "More", exact: true }).click()
  await expect(page.getByRole("menu")).toBeVisible()
  await page.keyboard.press("Escape")
  await page.keyboard.press("?")
  await expect(page.getByRole("dialog").getByText("Shortcuts").first()).toBeVisible()
})

test("the corner handle never lies on the words", async ({ studio, page }) => {
  await studio.open()
  await studio.selectBadge()
  await page.getByRole("treeitem", { name: "Column", exact: true }).first().click()
  const handle = page.locator("[data-handle=radius]")
  await expect(handle).toHaveCount(1)
  // The column's first words start right at its corner, so there the handle has to stand outside
  const h = (await handle.boundingBox())!, words = (await studio.inside("/you").getByText("Badges", { exact: true }).boundingBox())!
  expect(h.x + h.width <= words.x + 2 || h.y + h.height <= words.y + 2, "clear of the words").toBe(true)
})

test("a change that was taken back isn't counted, and doesn't become another", async ({ studio, page }) => {
  await studio.open()
  await studio.selectBadge()
  await page.keyboard.press("Meta+d")
  await expect(studio.changes).toHaveText("Changes1")
  await page.keyboard.press("c")
  const list = page.getByRole("complementary", { name: "Changes" })
  await list.getByRole("button", { name: /^(Take back|Revert)/ }).first().click()
  await expect(studio.changes).toHaveText("Changes")
  await expect(list.getByRole("listitem")).toHaveCount(1)
  await expect(list.getByRole("button", { name: /diff/ })).toHaveCount(0)
})

test("an app that draws nothing is said once, and not as screens waiting for each other", async ({ studio, page }) => {
  await studio.open("?blank=all")
  await expect(page.locator("[data-empty]")).toContainText("Shoal didn’t draw anything")
  await expect(page.locator("[data-blank]")).toHaveCount(0)
  // It really starts over: the screens are loaded anew, and are judged again
  const first = await page.locator("[data-board] iframe").first().elementHandle()
  await page.locator("[data-empty]").getByRole("button", { name: "Start again" }).click()
  await expect.poll(() => first!.evaluate(e => e.isConnected)).toBe(false)
  await expect(page.locator(".board[data-up]")).toHaveCount(13, { timeout: 15_000 })
})

test("the window's own buttons get room in the app, and none in a tab", async ({ studio, page }) => {
  await studio.open()
  const menu = page.getByRole("button", { name: "Shoal, menu" }), left = async () => (await menu.boundingBox())!.x
  expect(await left()).toBe(8)
  await page.evaluate(() => { const { style } = document.documentElement; style.setProperty("--titlebar-x", "76px"); style.setProperty("--titlebar-height", "44px") })
  expect(await left()).toBe(84)
  await page.setViewportSize({ width: 800, height: 600 })
  const boxes = await page.locator("header").first().getByRole("button").evaluateAll(all => all.map(b => b.getBoundingClientRect()).filter(r => r.width).map(r => [r.left, r.right] as const).sort((a, b) => a[0] - b[0]))
  boxes.slice(1).forEach(([start], i) => expect(start).toBeGreaterThanOrEqual(boxes[i]![1]))
})
