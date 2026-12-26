import { expect, test } from "./studio"

test("deals every screen, live, and leaves nothing face down", async ({ studio, page }) => {
  await studio.open()
  await expect(studio.inside("/").getByText("The water is good until 9:40")).toBeVisible()
  await expect(page.getByRole("tree")).toBeVisible()
})

test("says why an app didn't start, and starts it on the second try", async ({ page }) => {
  await page.goto("/?boot=fail")
  await page.getByRole("button", { name: "Try the sample" }).click()
  await expect(page.getByRole("alert")).toContainText("Unable to resolve “expo-blur”")
  await page.getByRole("button", { name: "Try again" }).click()
  await expect(page.locator(".board[data-up]")).toHaveCount(13, { timeout: 15_000 })
})

test("explains a project it can't open and offers another", async ({ page }) => {
  await page.goto("/")
  await page.getByRole("button", { name: /Field Notes/ }).click()
  await expect(page.getByRole("alert")).toContainText("Expo Router")
  await page.getByRole("button", { name: "Choose another folder" }).click()
  await expect(page.getByRole("dialog")).toContainText("Open your app")
})

test("with reduced motion everything still arrives", async ({ studio, page }) => { await page.emulateMedia({ reducedMotion: "reduce" }); await studio.open() })

test("in a small window the panels open over the canvas, one at a time", async ({ studio, page }) => {
  await page.setViewportSize({ width: 480, height: 800 })
  await studio.open()
  await expect(page.getByRole("tree")).toBeHidden()
  await page.getByRole("button", { name: "Show screens" }).click()
  await expect(page.getByRole("tree")).toBeVisible()
  // The shade fills the canvas and its middle is under the panel, so press the part that shows.
  await page.getByRole("button", { name: "Close panel" }).click({ position: { x: 430, y: 400 } })
  await expect(page.getByRole("tree")).toBeHidden()
  await page.getByRole("button", { name: "Show settings" }).click()
  await expect(studio.heading).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test("works from the keyboard alone: open, find a layer, change it, undo", async ({ studio, page }) => {
  await page.goto("/")
  const press = async (key: string, times = 1) => { for (let i = 0; i < times; i++) await page.keyboard.press(key) }
  await page.getByRole("button", { name: "Try the sample" }).waitFor()
  await press("Tab", 2)
  await expect(page.getByRole("button", { name: "Try the sample" })).toBeFocused()
  await press("Enter")
  await expect(page.locator(".board[data-up]")).toHaveCount(13, { timeout: 15_000 })
  await press("Meta+k")
  await page.keyboard.type("you")
  await press("Enter")
  await expect(studio.heading).toHaveText("You")
  await page.getByRole("tree").getByRole("treeitem", { selected: true }).first().focus()
  await press("ArrowRight")
  await press("ArrowDown", 3)
  await press("Enter")
  const picked = await studio.heading.textContent()
  expect(picked).not.toBe("You")
  await page.evaluate(() => (document.activeElement as HTMLElement).blur())
  await press("Meta+d")
  await expect(studio.changes).toHaveText("Changes1")
  await press("Meta+z")
  await expect(studio.changes).toHaveText("Changes")
})

test("screens turn over in reading order, and it says how many are done", async ({ page }) => {
  await page.goto("/")
  await page.evaluate(() => {
    const seen: string[] = [], said: string[] = []
    Object.assign(window, { seen, said })
    new MutationObserver(() => {
      for (const b of document.querySelectorAll(".board[data-up]")) if (!seen.includes((b as HTMLElement).dataset.board!)) seen.push((b as HTMLElement).dataset.board!)
      const now = document.querySelector("[data-arriving]")?.textContent
      if (now && said.at(-1) !== now) said.push(now)
    }).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true })
  })
  await page.getByRole("button", { name: "Try the sample" }).click()
  await expect(page.locator(".board[data-up]")).toHaveCount(13, { timeout: 15_000 })
  await expect(page.locator("[data-arriving]")).toBeHidden()
  const { seen, said, placed } = await page.evaluate(() => ({ ...(window as unknown as { seen: string[]; said: string[] }), placed: [...document.querySelectorAll<HTMLElement>(".board")].sort((a, b) => a.offsetTop - b.offsetTop || a.offsetLeft - b.offsetLeft).map(b => b.dataset.board!) }))
  expect([...seen].sort()).toEqual([...placed].sort())
  expect(seen).toEqual(placed)
  expect(said[0]).toContain("Starting every screen")
})

test("a save that doesn't compile is said once, and every screen keeps what it showed", async ({ studio, page }) => {
  await studio.open("?broken")
  const note = page.getByRole("alert")
  await expect(note).toContainText("index.tsx doesn’t compile, line 80")
  await expect(studio.inside("/").getByText("The water is good until 9:40")).toBeVisible()
  await expect(page.getByText("This screen stopped")).toHaveCount(0)
  await note.getByRole("button", { name: "Open it" }).click()
  await expect(note).toBeHidden()
})

test("an app that stops by itself is said and started again, with the screens left in place", async ({ studio, page }) => {
  await studio.open("?stops")
  await page.evaluate(() => dispatchEvent(new Event("mock-stop")))
  await expect(page.getByText("Shoal stopped by itself.")).toBeVisible()
  await expect(studio.inside("/").getByText("The water is good until 9:40")).toBeVisible()
  await expect(page.getByText("Shoal stopped by itself.")).toBeHidden()
  await expect(studio.inside("/").getByText("The water is good until 9:40")).toBeVisible()
  await expect(page.getByRole("alert")).toContainText("keeps stopping by itself")
  await page.getByRole("button", { name: "Start again" }).click()
  await expect(page.getByRole("alert")).toBeHidden()
  await expect(page.locator(".board[data-up]")).toHaveCount(13, { timeout: 15_000 })
})

test("a mistake of ours says so and offers a way on, instead of an empty page", async ({ studio, page }) => {
  studio.expected.push(/not iterable|undefined|null|The above error/)
  await studio.open()
  await page.evaluate(async () => { const { set } = await import("/src/state/store.ts" as string); set({ changes: null }) })
  await expect(page.getByRole("alert")).toContainText("Splay ran into a problem")
  await page.getByRole("button", { name: "Load again" }).click()
  await expect(page.getByRole("button", { name: "Try the sample" })).toBeVisible()
})

test("something can be selected before its screen has said what is on it", async ({ studio, page }) => {
  await page.addInitScript(() => { if (window === top) addEventListener("message", e => { if (e.data?.type === "tree") e.stopImmediatePropagation() }) })
  await studio.open()
  await studio.zoomTo("/")
  await studio.click("/", 200, 330)
  await expect(studio.heading).toHaveText("Hero")
  await expect(page.locator("[data-handle=radius]")).toBeVisible()
  await expect(studio.layer("Hero")).toHaveCount(0)
})

test("a folder that takes long to read doesn't get in the way of what is typed", async ({ page }) => {
  await page.goto("/")
  await page.evaluate(async () => {
    const { client } = await import("/src/client/index.ts" as string), call = client.call.bind(client)
    client.call = async (method: string, input: { path?: string }) => { if (method === "projects.browse" && !input.path?.endsWith("tideline-site")) await new Promise(r => setTimeout(r, 800)); return call(method, input) }
  })
  await page.getByRole("button", { name: "Open your app" }).click()
  const dialog = page.getByRole("dialog"), folder = dialog.getByRole("textbox", { name: "Folder" })
  await expect(folder).toBeDisabled()
  await expect(folder).toHaveValue("/Users/noor/Code")
  await dialog.getByRole("button", { name: "harbour-api" }).click()
  await folder.fill("/Users/noor/Code/tideline-site")
  await folder.press("Enter")
  await expect(dialog.getByRole("button", { name: "app", exact: true })).toBeVisible()
  await page.waitForTimeout(1200)
  await expect(folder).toHaveValue("/Users/noor/Code/tideline-site")
})
