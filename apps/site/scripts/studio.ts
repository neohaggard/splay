/**
 * Photographs the real studio for the site and the README. It starts Splay from this repo on a copy of the sample, and
 * uses it the way a person does. Build the studio and the CLI first. Run it again when the studio looks different:
 * `bun run studio`.
 */
import { spawn, type ChildProcess } from "node:child_process"
import { cpSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, relative } from "node:path"
import { fileURLToPath } from "node:url"
import { chromium, type Page } from "playwright"
import sharp from "sharp"

const site = join(dirname(fileURLToPath(import.meta.url)), ".."), repo = join(site, "../.."), out = join(site, "public")
const app = join(repo, ".fixtures/site-studio"), command = join(repo, "packages/cli/bin/splay.cjs")

/** The studio's window. */
const SIZE = { width: 1440, height: 900 }

/** One run of Splay, photographed in light and dark. */
class StudioShoot {
  private readonly home = mkdtempSync(join(tmpdir(), "splay-studio-"))
  private splay?: ChildProcess

  async run(): Promise<void> {
    // Its own copy and its own memory, so nothing of this computer's is in the picture
    rmSync(app, { recursive: true, force: true })
    cpSync(join(repo, "examples/shoal"), app, { recursive: true, verbatimSymlinks: true, filter: (path) => !/^(\.expo|\.git|dist)$/.test(relative(join(repo, "examples/shoal"), path)) })
    const address = await this.start()
    const browser = await chromium.launch()
    try {
      for (const scheme of ["light", "dark"] as const) {
        const page = await browser.newPage({ viewport: SIZE, deviceScaleFactor: 2, colorScheme: scheme })
        await page.goto(address)
        await page.waitForTimeout(12_000)
        if (scheme === "light") await this.whole(page)
        await this.typing(page, scheme)
        await page.close()
      }
    } finally {
      await browser.close()
      this.splay?.kill("SIGTERM")
      rmSync(this.home, { recursive: true, force: true })
    }
  }

  /** Starts Splay and returns the address it prints, once the app is ready. */
  private start(): Promise<string> {
    return new Promise((ready, fail) => {
      let said = ""
      this.splay = spawn(process.execPath, [command, app, "--port", "4652", "--no-open"], { env: { ...process.env, SPLAY_HOME: this.home } })
      this.splay.stdout!.on("data", (chunk) => { said += chunk; if (said.includes("Ready in")) ready(/http:\/\/\S+/.exec(said)![0]) })
      this.splay.once("exit", () => fail(new Error(said)))
    })
  }

  /** The whole studio, for the README: a card selected and its code beside it. */
  private async whole(page: Page): Promise<void> {
    const box = await this.first(page)
    // From the card's words outwards to the card, in its own file, where its spacing is written
    await page.keyboard.down("Meta")
    await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.82)
    await page.keyboard.up("Meta")
    const chosen = page.getByRole("complementary", { name: "Settings" }).getByRole("heading", { level: 2 })
    for (let i = 0; i < 5 && (await chosen.innerText()) !== "PressableLink"; i++) { await page.keyboard.press("Shift+Enter"); await page.waitForTimeout(500) }
    if ((await chosen.innerText()) !== "PressableLink") throw new Error("The card couldn't be selected.")
    await page.waitForTimeout(1500)
    await sharp(await page.screenshot()).resize(2160).webp({ quality: 82 }).toFile(join(out, "studio-light.webp"))
  }

  /** Someone types over the first screen's title. Nothing is kept: the page closes before Enter. */
  private async typing(page: Page, scheme: string): Promise<void> {
    const label = await this.first(page)
    await page.mouse.click(label.x + 34, label.y - 14)
    await page.keyboard.press("Shift+Digit2")
    await page.waitForTimeout(1800)
    const box = await this.first(page), at = [box.x + box.width * 0.3, box.y + box.height * 0.2] as const
    await page.keyboard.down("Meta")
    await page.mouse.click(...at)
    await page.keyboard.up("Meta")
    await page.waitForTimeout(700)
    await page.keyboard.press("Enter")
    await page.waitForTimeout(700)
    await page.keyboard.press("Meta+a")
    await page.keyboard.type("Get in by six", { delay: 40 })
    await page.waitForTimeout(700)
    if (!(await page.getByText("Enter keeps it").isVisible())) throw new Error("The studio isn't typing.")
    await sharp(await page.screenshot()).resize(2160).webp({ quality: 82 }).toFile(join(out, `typing-${scheme}.webp`))
  }

  /** Where the first screen is on the canvas. */
  private async first(page: Page): Promise<{ x: number; y: number; width: number; height: number }> {
    return (await page.locator('iframe[title="Today, live"]').boundingBox())!
  }

}

await new StudioShoot().run()
