import { expect, test } from "./studio"

test("a screen can be used like the app it is, then designed again", async ({ studio, page }) => {
  await studio.open()
  await studio.zoomTo("/spots")
  await studio.click("/spots", 200, 300)
  await page.keyboard.press("p")
  await studio.click("/spots", 200, 350)
  await expect(page.locator('[data-board-label="/spots"]')).toContainText("now at /spot")
  await page.keyboard.press("Escape")
  await expect(page.getByRole("button", { name: "Design" })).toHaveAttribute("aria-pressed", "true")
})

test("one screen can stand beside itself in another state, in dark, on a bigger phone", async ({ studio, page }) => {
  await studio.open()
  await studio.zoomTo("/spot/[id]")
  await page.locator('[data-board-label="/spot/[id]"]').click()
  await page.getByRole("button", { name: "Show another state beside it" }).click()
  await page.getByLabel("Another example").fill("bronte")
  await page.getByLabel("Another example").press("Enter")
  await expect(page.locator(".board[data-up]")).toHaveCount(14)
  await page.getByRole("group", { name: "App theme" }).getByRole("button", { name: "Dark" }).click()
  await expect.poll(() => page.locator(".board iframe").count()).toBe(14)
})

test("compares with the simulator, and says so when there is none", async ({ studio, page }) => {
  await studio.open("?native=none")
  await page.locator('[data-board-label="/"]').click()
  await page.getByRole("button", { name: "Compare with the simulator" }).click()
  await expect(page.getByRole("dialog", { name: /web and iOS/ })).toContainText("Xcode isn't installed")
  await page.keyboard.press("Escape")
  await expect(page.getByRole("dialog", { name: /web and iOS/ })).toBeHidden()
})

test("Escape puts away the changes first, then the selection", async ({ studio, page }) => {
  await studio.open()
  await studio.selectBadge()
  await page.keyboard.press("c")
  await expect(page.getByRole("complementary", { name: "Changes" })).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(page.getByRole("complementary", { name: "Changes" })).toBeHidden()
  await expect(studio.heading).toHaveText("Badge")
  while (await page.locator(".mark[data-kind=selected]").count()) await page.keyboard.press("Escape")
  await expect(studio.heading).toHaveText("You")
})

test("search finds a screen by name and goes to it", async ({ studio, page }) => {
  await studio.open()
  await page.keyboard.press("Meta+k")
  await page.keyboard.type("settings")
  await page.keyboard.press("Enter")
  await expect(studio.heading).toHaveText("Settings")
})

test("search says so when nothing is called that", async ({ studio, page }) => {
  await studio.open()
  await page.keyboard.press("Meta+k")
  await page.keyboard.type("make the corners softer")
  await expect(page.getByRole("dialog", { name: "Find anything" })).toContainText("Nothing here is called that.")
})

test("code in the app can't press the studio's shortcuts", async ({ studio, page }) => {
  await studio.open()
  await studio.selectBadge()
  await page.keyboard.press("ArrowUp")
  await page.getByRole("dialog").getByRole("button", { name: /^All 6/ }).click()
  await expect(studio.changes).toHaveText("Changes1")
  const press = (key: string) => studio.inside("/you").locator("body").evaluate((_, key) => parent.postMessage({ splay: 1, type: "key", key, meta: true, ctrl: false, shift: false, alt: false }, "*"), key)

  // While designing, nothing it sends counts
  for (const key of ["z", "k", "Escape"]) await press(key)
  await page.waitForTimeout(300)
  await expect(studio.changes).toHaveText("Changes1")
  await expect(page.getByRole("dialog", { name: "Find anything" })).toBeHidden()

  // In use, with the keyboard in it, it can look around and still not undo
  await page.keyboard.press("p")
  await studio.click("/you", 200, 100)
  await press("z")
  await page.waitForTimeout(300)
  await expect(studio.changes).toHaveText("Changes1")
  await press("k")
  await expect(page.getByRole("dialog", { name: "Find anything" })).toBeVisible()
})

test("a screen can't take the studio's tab to another address", async ({ studio, page }) => {
  await studio.open()
  studio.expected.push(/^Unsafe attempt to initiate navigation/)
  const refused = await studio.inside("/you").locator("body").evaluate(() => { try { top!.location.href = "https://example.com/"; return "" } catch (e) { return (e as Error).name } })
  expect(refused).toBe("SecurityError")
  expect(new URL(page.url()).hostname).toBe("localhost")
})

test("news from every screen at once is drawn at once, however many there are", async ({ studio, page }) => {
  await studio.open()
  await page.locator('[data-screen-row="/"]').click()
  // As a save does in an app with a hundred screens. Drawn one by one, React gives up and the rest are never shown
  await Promise.all(page.frames().slice(1).map(f => f.evaluate(() => { for (let i = 0; i < 10; i++) parent.postMessage({ splay: 1, type: "updated" }, "*") })))
  await page.waitForTimeout(1500)
})
