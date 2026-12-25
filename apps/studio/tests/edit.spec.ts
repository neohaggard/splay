import { expect, test } from "./studio"

test.beforeEach(({ studio }) => studio.open())

test("a click picks the outer thing, a double-click goes inside it", async ({ studio, page }) => {
  await studio.zoomTo("/")
  await studio.click("/", 200, 330)
  await expect(studio.heading).toHaveText("Hero")
  await page.mouse.dblclick(...(await studio.at("/", 80, 408)))
  await expect(studio.heading).not.toHaveText("Hero")
  await page.keyboard.press("Escape")
  await expect(page.getByRole("navigation", { name: "Where this is" })).toContainText("Hero")
})

test("typing on the screen writes the words, and Escape doesn't", async ({ studio, page }) => {
  await studio.zoomTo("/you")
  await studio.clickDeep("/you", 70, 408)
  await expect(studio.heading).toHaveText("Ten in a row")
  await page.keyboard.press("Enter")
  await page.keyboard.type("Nine in a row")
  await expect(studio.inside("/you").getByText("Nine in a row")).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(studio.inside("/you").getByText("Ten in a row")).toBeVisible()
  await expect(studio.changes).toHaveText("Changes")
  await page.keyboard.press("Enter")
  await page.keyboard.type("Twelve in a row")
  await page.keyboard.press("Enter")
  await expect(studio.changes).toHaveText("Changes1")
  await expect(studio.inside("/you").getByText("Twelve in a row")).toBeVisible()
})

test("letters pressed on the canvas never write to the app", async ({ studio, page }) => {
  await studio.selectBadge()
  await page.keyboard.type("bt xyz")
  await expect(studio.changes).toHaveText("Changes")
})

test("asks about a shared style once, then remembers", async ({ studio, page }) => {
  await studio.selectBadge()
  await studio.drag(page.locator("[data-handle=radius]"), 14, 14)
  const card = page.getByRole("dialog", { name: "Which ones should change?" })
  await expect(card).toContainText("6 elements share “badge”")
  await card.getByRole("button", { name: /^All 6/ }).click()
  await expect(studio.changes).toHaveText("Changes1")
  // Two changes to one property within a second or so are one step
  await page.waitForTimeout(1300)
  await studio.drag(page.locator("[data-handle=radius]"), -10, -10)
  await expect(card).toBeHidden()
  await expect(studio.changes).toHaveText("Changes2")
})

test("“just this one” leaves the other five alone", async ({ studio, page }) => {
  await studio.selectBadge()
  await studio.drag(page.locator("[data-handle=height]"), 0, 30)
  await page.keyboard.press("1")
  await expect(studio.changes).toHaveText("Changes1")
  const heights = await studio.inside("/you").locator("body").evaluate(b => ["Ten in a row", "First light"].map(t => [...b.querySelectorAll("span")].find(s => s.textContent === t)!.parentElement!.offsetHeight))
  expect(heights[0]).toBeGreaterThan(heights[1]! + 20)
})

test("dragging space settles on the theme's own steps, and ⌘ lets go of them", async ({ studio, page }) => {
  await studio.zoomTo("/")
  await studio.click("/", 200, 330)
  await studio.drag(page.locator("[data-handle=padding-left]"), 6, 0)
  await expect(studio.changes).toHaveText("Changes1")
  await expect(studio.code()).toContainText("space.")
  await studio.drag(page.locator("[data-handle=padding-left]"), 4, 0, "Meta")
  await expect(studio.code()).toContainText(/padding\w*: \d+/)
})

test("undo and redo walk back and forward through what was done", async ({ studio, page }) => {
  await studio.selectBadge()
  await page.keyboard.press("ArrowUp")
  await page.keyboard.press("ArrowUp")
  await page.keyboard.press("ArrowUp")
  await page.getByRole("dialog").getByRole("button", { name: /^All 6/ }).click()
  await expect(studio.changes).toHaveText("Changes1")
  await page.keyboard.press("Meta+z")
  await expect(studio.changes).toHaveText("Changes")
  await page.keyboard.press("Meta+Shift+z")
  await expect(studio.changes).toHaveText("Changes1")
})

test("one theme colour changes on every screen at once", async ({ studio, page }) => {
  const sea = () => studio.inside("/log").locator("body").evaluate(b => [...b.querySelectorAll("div")].some(d => getComputedStyle(d).backgroundColor === "rgb(107, 45, 143)"))
  expect(await sea()).toBe(false)
  await page.getByRole("tab", { name: "Theme" }).click()
  await page.locator('[data-token="colors.sea"]').click()
  await page.getByLabel("Hex").fill("#6B2D8F")
  await page.getByLabel("Hex").press("Enter")
  await expect.poll(sea).toBe(true)
  await expect(studio.changes).toHaveText("Changes1")
})

test("changes can be read in code and taken back one by one", async ({ studio, page }) => {
  await studio.selectBadge()
  await page.keyboard.press("Meta+d")
  await expect(studio.changes).toHaveText("Changes1")
  await page.keyboard.press("Backspace")
  await expect(studio.changes).toHaveText("Changes2")
  await page.keyboard.press("c")
  const list = page.getByRole("complementary", { name: "Changes" })
  await list.getByRole("listitem").last().getByRole("button").first().click()
  await expect(list.locator("pre")).toContainText("badge")
  await list.getByRole("button", { name: /^Take back/ }).last().click()
  await expect(list).toContainText("Taken back")
  await expect(studio.changes).toHaveText("Changes1")
})

test("⌘⇧ click adds a second element, and one edit and one undo cover both", async ({ studio, page }) => {
  await studio.zoomTo("/you")
  await studio.clickDeep("/you", 70, 408)
  await page.keyboard.down("Meta")
  await page.keyboard.down("Shift")
  await studio.click("/you", 190, 408)
  await page.keyboard.up("Shift")
  await page.keyboard.up("Meta")
  await expect(studio.heading).toHaveText("2 elements")
  await page.getByRole("button", { name: "Weight 400" }).click()
  const weights = () => studio.inside("/you").locator("body").evaluate(b => ["Ten in a row", "First light", "Under 15°"].map(t => getComputedStyle([...b.querySelectorAll("span")].find(s => s.textContent === t)!).fontWeight))
  await expect.poll(weights).toEqual(["400", "400", "700"])
  await expect(studio.changes).toHaveText("Changes1")
  await page.keyboard.press("Meta+z")
  await expect.poll(weights).toEqual(["700", "700", "700"])
  await expect(studio.changes).toHaveText("Changes")
})

test("what's selected is drawn in the selection colour and nothing else", async ({ studio, page }) => {
  await studio.selectBadge()
  const mark = page.locator('.mark[data-kind="selected"]')
  await expect(mark).toHaveCSS("outline-style", "none")
  expect(await mark.evaluate(e => getComputedStyle(e).boxShadow)).toContain("oklch(0.53 0.235 263)")
})

test("no line of code is cut off", async ({ studio, page }) => {
  await studio.selectBadge()
  const cut = () => page.evaluate(() => [...document.querySelectorAll("pre")].filter(p => p.scrollWidth > p.clientWidth + 1).length)
  expect(await cut()).toBe(0)
  await page.keyboard.press("Meta+d")
  await page.keyboard.press("c")
  await page.getByRole("complementary", { name: "Changes" }).getByRole("listitem").first().getByRole("button").first().click()
  await page.getByRole("complementary", { name: "Changes" }).locator("pre").waitFor()
  expect(await cut()).toBe(0)
})

test("a message never blocks what is under it, and older news makes way", async ({ studio, page }) => {
  await studio.selectBadge()
  for (let i = 0; i < 2; i++) {
    // Two changes to one property within a second or so are one step
    if (i) await page.waitForTimeout(1300)
    await studio.drag(page.locator("[data-handle=radius]"), 10, 10)
    if (!i) await page.getByRole("dialog").getByRole("button", { name: /^All 6/ }).click()
    await expect(studio.changes).toHaveText(`Changes${i + 1}`)
  }
  await page.keyboard.press("Meta+z")
  await page.keyboard.press("Meta+z")
  await expect(studio.changes).toHaveText("Changes")
  const message = page.getByRole("status").getByText(/^Undone/)
  await expect(message).toHaveCount(1)
  const r = (await message.boundingBox())!
  expect(await page.evaluate(([x, y]) => !!document.elementFromPoint(x!, y!)?.closest("[role=status]"), [r.x + 4, r.y + r.height / 2])).toBe(false)
})

test("a nudge is written to its own element, whatever is pressed straight after it", async ({ studio, page }) => {
  await studio.zoomTo("/")
  await studio.click("/", 200, 330)
  const first = (await studio.heading.textContent())!

  // Undo at once takes it back, and it doesn't come after all
  await page.keyboard.press("ArrowUp")
  await page.keyboard.press("Meta+z")
  await page.waitForTimeout(700)
  await expect(studio.changes).toHaveText("Changes")

  // Another element at once
  await page.keyboard.press("ArrowUp")
  await page.locator('[data-screen-row="/you"]').click()
  await expect(studio.changes).toHaveText("Changes1")
  await studio.changes.click()
  await expect(page.getByText(new RegExp(`^${first} .*padding`)).first()).toBeVisible()
})

test("choosing something else while being asked puts the screen back", async ({ studio, page }) => {
  await studio.selectBadge()
  const badge = studio.inside("/you").getByText("First").first(), size = () => badge.evaluate(e => [e, e.parentElement!].map(x => getComputedStyle(x).padding).join())
  const before = await size()
  await page.keyboard.press("ArrowUp")
  await expect(page.getByRole("dialog")).toContainText("Change which?")
  expect(await size()).not.toBe(before)
  await page.locator('[data-screen-row="/"]').click()
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await expect.poll(size).toBe(before)
  await expect(studio.changes).toHaveText("Changes")
})

test("a question stays beside its whole screen, and the view comes back", async ({ studio, page }) => {
  await studio.selectBadge()
  const box = async () => (await studio.screen("/you").boundingBox())!, was = await box()
  await page.keyboard.press("ArrowUp")
  const card = page.getByRole("dialog", { name: "Which ones should change?" })
  await expect(card).toBeVisible()
  await page.waitForTimeout(600)
  const beside = (await card.boundingBox())!, screen = await box()
  expect(beside.x).toBeGreaterThanOrEqual(screen.x + screen.width)
  expect(beside.x + beside.width).toBeLessThanOrEqual(page.viewportSize()!.width - 296)
  await page.keyboard.press("Escape")
  await page.waitForTimeout(600)
  const now = await box()
  for (const k of ["x", "y", "width"] as const) expect(Math.abs(now[k] - was[k]), k).toBeLessThan(2)
})

test("someone who moves the canvas while being asked keeps their own view", async ({ studio, page }) => {
  await studio.selectBadge()
  await page.keyboard.press("ArrowUp")
  await expect(page.getByRole("dialog")).toBeVisible()
  await page.waitForTimeout(500)
  await page.mouse.move(400, 500)
  await page.mouse.wheel(0, 90)
  await page.waitForTimeout(200)
  const was = (await studio.screen("/you").boundingBox())!
  await page.keyboard.press("Escape")
  await page.waitForTimeout(600)
  expect(Math.abs((await studio.screen("/you").boundingBox())!.y - was.y)).toBeLessThan(2)
})

test("a quick double-click on words starts typing, on a slow machine too", async ({ studio, page }) => {
  await studio.open("?slow")
  await studio.zoomTo("/you")
  await page.mouse.dblclick(...(await studio.at("/you", 70, 408)))
  await expect(page.getByRole("textbox", { name: "Words on the screen" })).toBeFocused()
  await page.keyboard.type("Nine in a row")
  await page.keyboard.press("Enter")
  await expect(studio.inside("/you").getByText("Nine in a row")).toBeVisible()
  await expect(studio.changes).toHaveText("Changes1")
})

test("a key pressed straight after a click is for what was clicked", async ({ studio, page }) => {
  await studio.open("?slow")
  await studio.zoomTo("/you")
  await studio.clickDeep("/you", 70, 408)
  await expect(page.getByRole("textbox", { name: "Words", exact: true })).toHaveValue("Ten in a row")
  await page.keyboard.down("Meta")
  await page.mouse.click(...(await studio.at("/you", 200, 408)))
  await page.keyboard.up("Meta")
  await expect(studio.heading).not.toHaveText("Ten in a row")
  const second = (await studio.heading.textContent())!
  await page.keyboard.press("Backspace")
  await expect(studio.inside("/you").getByText(second, { exact: true })).toHaveCount(0)
  await expect(studio.inside("/you").getByText("Ten in a row")).toBeVisible()
})

test("a copy is what gets selected, however late its screen shows it", async ({ studio, page }) => {
  test.slow()
  await studio.open("?late")
  await studio.zoomTo("/you")
  await studio.clickDeep("/you", 70, 408)
  await expect(page.getByRole("textbox", { name: "Words", exact: true })).toHaveValue("Ten in a row")
  await page.evaluate(() => {
    const names = ((window as unknown as { names: string[] }).names = [] as string[]), heading = () => document.querySelector('[aria-label="Settings"] h2')?.textContent ?? "nothing"
    setInterval(() => { if (names.at(-1) !== heading()) names.push(heading()) }, 5)
  })
  const words = studio.inside("/you").getByText("Ten in a row", { exact: true })
  await page.keyboard.press("Meta+d")
  await expect(words).toHaveCount(2)
  await page.waitForTimeout(400)
  expect(await page.evaluate(() => (window as unknown as { names: string[] }).names)).toEqual(["Ten in a row"])
  await page.keyboard.press("Backspace")
  await expect(words).toHaveCount(1)
})

test("a key pressed straight after copying is for the copy", async ({ studio, page }) => {
  await studio.open("?slow")
  await studio.zoomTo("/you")
  await studio.clickDeep("/you", 70, 408)
  await expect(page.getByRole("textbox", { name: "Words", exact: true })).toHaveValue("Ten in a row")
  const words = studio.inside("/you").getByText("Ten in a row", { exact: true })
  await page.keyboard.press("Meta+d")
  await expect(words).toHaveCount(2)
  await page.keyboard.press("Backspace")
  await expect(words).toHaveCount(1)

  // Without waiting to see the copy at all
  await expect(studio.heading).not.toHaveText("Ten in a row")
  await studio.clickDeep("/you", 70, 408)
  await expect(page.getByRole("textbox", { name: "Words", exact: true })).toHaveValue("Ten in a row")
  await page.keyboard.press("Meta+d")
  await page.keyboard.press("Backspace")
  await expect(studio.changes).toHaveText(/4$/)
  await expect(words).toHaveCount(1)
})

test("the newest change is at the top of the list", async ({ studio, page }) => {
  await studio.zoomTo("/you")
  await studio.clickDeep("/you", 70, 408)
  await page.keyboard.press("Enter")
  await page.keyboard.type("Nine in a row")
  await page.keyboard.press("Enter")
  await expect(studio.changes).toHaveText("Changes1")
  await page.keyboard.press("Meta+d")
  await expect(studio.changes).toHaveText("Changes2")
  await studio.changes.click()
  await expect(page.locator("ol > li").first()).toContainText("duplicated")
  await expect(page.locator("ol > li").nth(1)).toContainText("Ten in a row” → “Nine in a row")
})

test("several things are copied and deleted together, and each comes back with one undo", async ({ studio, page }) => {
  await studio.zoomTo("/you")
  await studio.clickDeep("/you", 70, 408)
  await page.keyboard.down("Meta")
  await page.keyboard.down("Shift")
  await studio.click("/you", 190, 408)
  await page.keyboard.up("Shift")
  await page.keyboard.up("Meta")
  await expect(studio.heading).toHaveText("2 elements")
  const count = () => Promise.all(["Ten in a row", "First light"].map(words => studio.inside("/you").getByText(words, { exact: true }).count()))
  await page.keyboard.press("Meta+d")
  await expect.poll(count).toEqual([2, 2])
  await page.keyboard.press("Meta+z")
  await expect.poll(count).toEqual([1, 1])
  await expect(studio.changes).toHaveText("Changes")
})

test("⌘Z takes a colour back while its picker is still open", async ({ studio, page }) => {
  await page.getByRole("tab", { name: "Theme" }).click()
  await page.locator('[data-token="colors.sea"]').click()
  const hex = page.getByLabel("Hex"), was = await hex.inputValue()
  await page.getByRole("slider", { name: "Hue" }).press("Shift+ArrowRight")
  await expect(hex).not.toHaveValue(was)
  await expect(studio.changes).toHaveText("Changes1")
  await page.keyboard.press("Meta+z")
  await expect(studio.changes).toHaveText("Changes")
  await expect(hex).toHaveValue(was)
})
