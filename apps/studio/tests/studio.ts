import { expect, test as base, type Locator, type Page } from "@playwright/test"

/** The studio as a person uses it: open, look, click, drag, type. */
export class Studio {
  /** What a test means to see in the console. */
  readonly expected: RegExp[] = []
  constructor(readonly page: Page) {}

  async open(flags = "", screens = 13) {
    await this.page.goto(`/${flags}`)
    await this.page.getByRole("button", { name: "Try the sample" }).click()
    await expect(this.page.locator(".board[data-up]")).toHaveCount(screens, { timeout: 15_000 })
    await this.page.waitForTimeout(400)
  }

  get heading() { return this.page.getByRole("complementary", { name: "Settings" }).getByRole("heading", { level: 2 }) }
  get changes() { return this.page.locator("[data-changes]") }
  screen(id: string) { return this.page.locator(`[data-board="${id}"]`) }
  /** What is drawn inside a screen. */
  inside(id: string) { return this.screen(id).locator("iframe").contentFrame() }
  layer(name: string) { return this.page.getByRole("treeitem", { name, exact: true }).first() }
  code() { return this.page.getByRole("complementary", { name: "Settings" }).locator("pre").first() }

  async zoomTo(id: string) { await this.page.locator(`[data-screen-row="${id}"]`).dblclick(); await this.page.waitForTimeout(650) }

  /** A point on a screen, in the app's own points. */
  async at(id: string, x: number, y: number) { const r = (await this.screen(id).boundingBox())!; return [r.x + (x * r.width) / 402, r.y + (y * r.width) / 402] as const }
  async click(id: string, x: number, y: number, options: Parameters<Page["mouse"]["click"]>[2] = {}) { await this.page.mouse.click(...(await this.at(id, x, y)), options); await this.page.waitForTimeout(150) }
  async clickDeep(id: string, x: number, y: number) { await this.page.keyboard.down("Meta"); await this.click(id, x, y); await this.page.keyboard.up("Meta") }

  async drag(handle: Locator, dx: number, dy: number, keys?: "Meta") {
    // A handle moves while the screen takes in the last change; a person waits for it too
    let r = (await handle.boundingBox())!
    for (let still = 0; still < 3; ) { await this.page.waitForTimeout(40); const now = (await handle.boundingBox())!; still = now.x === r.x && now.y === r.y ? still + 1 : 0; r = now }
    const x = r.x + r.width / 2, y = r.y + r.height / 2
    await this.page.mouse.move(x, y)
    await this.page.mouse.down()
    if (keys) await this.page.keyboard.down(keys)
    await this.page.mouse.move(x + dx, y + dy, { steps: 6 })
    await this.page.mouse.up()
    if (keys) await this.page.keyboard.up(keys)
  }

  /** The first badge on the You screen: one of six that share a style. */
  async selectBadge() { await this.zoomTo("/you"); await this.clickDeep("/you", 70, 408); await this.page.keyboard.press("Shift+Enter"); await expect(this.heading).toHaveText("Badge") }
}

export const test = base.extend<{ studio: Studio }>({
  studio: async ({ page }, use) => {
    const broken: string[] = []
    page.on("pageerror", e => broken.push(e.message))
    page.on("console", m => { if (m.type() === "error") broken.push(m.text()) })
    const studio = new Studio(page)
    await use(studio)
    expect(broken.filter(line => !studio.expected.some(e => e.test(line))), "nothing breaks in the console").toEqual([])
  },
})
export { expect }
