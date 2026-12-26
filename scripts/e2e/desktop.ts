/**
 * The desktop app, the way it is installed: `bun run test:desktop`, after `bun run build` and `bun run package:desktop`.
 *
 * It starts the packaged app with the bare environment Finder gives one, in a home of its own, and uses it from the first
 * window to quitting. What the studio itself does is in `journey.ts`; this looks at what the app adds: windows, the menu,
 * folders, links, and leaving nothing running. Steps build on each other.
 */
import assert from "node:assert/strict"
import { execFileSync, spawn } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, relative } from "node:path"
import { after, before, test, type TestContext } from "node:test"
import { _electron, type ElectronApplication, type Page } from "@playwright/test"
import { AppCopy, expect, repo, Studio, TODAY, until } from "./studio.ts"

const isMac = process.platform === "darwin"
const made = join(repo, ".artifacts/desktop", isMac ? "Splay.app" : `Splay-linux-${process.arch}`)
const program = join(made, isMac ? "Contents/MacOS/Splay" : "Splay")

/** What the app asked of the computer. The real thing would open windows nobody here can press. */
interface Asked { messages: { message: string; detail?: string }[]; links: string[] }

/** The packaged app with its own home, running at most once at a time. */
class Desktop {
  // A space, as in many people's folders
  readonly base = realpathSync(mkdtempSync(join(tmpdir(), "splay desktop-")))
  readonly home = join(this.base, "splay")
  private readonly env: Record<string, string>
  private app?: ElectronApplication

  constructor() {
    mkdirSync(join(this.base, "home"))
    const { CI: _ci, ...inherited } = process.env as Record<string, string>
    this.env = { ...inherited, HOME: join(this.base, "home"), PATH: "/usr/bin:/bin:/usr/sbin:/sbin", SHELL: isMac ? "/bin/zsh" : "/bin/sh", SPLAY_HOME: this.home }
  }

  get running(): ElectronApplication { return this.app! }
  get log(): string { return readFileSync(join(this.home, "app/logs/splay.log"), "utf8") }

  /** Starts it and resolves to its first window. */
  async start(): Promise<Studio> {
    this.app = await _electron.launch({ executablePath: program, env: this.env })
    await this.app.evaluate(({ dialog, shell }) => {
      const asked = ((globalThis as unknown as { asked: Asked }).asked = { messages: [], links: [] } as Asked)
      dialog.showMessageBox = (async (_window: unknown, options: Asked["messages"][number]) => { asked.messages.push({ message: options.message, detail: options.detail }); return { response: 0, checkboxChecked: false } }) as unknown as typeof dialog.showMessageBox
      shell.openExternal = async (url) => void asked.links.push(url)
    })
    return this.shown(await this.app.firstWindow())
  }

  /** The studio in a window, once it is there. As large as in `journey.ts`, however small the screen is. */
  async shown(page: Page): Promise<Studio> {
    await page.setViewportSize({ width: 1440, height: 900 })
    await expect(page.getByRole("heading", { name: "See your whole app at once" })).toBeVisible({ timeout: 30_000 })
    return new Studio(page)
  }

  /** What it has asked of the computer so far. */
  asked(): Promise<Asked> { return this.running.evaluate(() => (globalThis as unknown as { asked: Asked }).asked) }

  /** Chooses something from the menu with the mouse, with one window in front. */
  async menu(menu: string, item: string, page?: Page): Promise<void> {
    const window = page && (await this.running.browserWindow(page))
    await this.running.evaluate(({ Menu }, [menu, item, window]) => {
      const chosen = Menu.getApplicationMenu()!.items.find((one) => one.label === menu)!.submenu!.items.find((one) => one.label === item)!
      ;(chosen.click as (event: object, window?: unknown) => void)({}, window)
    }, [menu, item, window] as const)
  }

  /** File → New Window. */
  async another(): Promise<Studio> {
    const [page] = await Promise.all([this.running.waitForEvent("window"), this.menu("File", "New Window")])
    return this.shown(page)
  }

  /** File → Open App…, with a folder already picked. */
  async pick(page: Page, folder: string): Promise<void> {
    await this.running.evaluate(({ dialog, BrowserWindow }, [folder, id]) => {
      dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [folder] })) as unknown as typeof dialog.showOpenDialog
      BrowserWindow.getFocusedWindow = () => BrowserWindow.fromId(id)
    }, [folder, await (await this.running.browserWindow(page)).evaluate((window) => window.id)] as const)
    await this.menu("File", "Open App…")
  }

  /** Closes a window the way its red button does. */
  async close(page: Page): Promise<void> { await (await this.running.browserWindow(page)).evaluate((window) => window.close()) }

  /** Starts the app a second time, and returns how that ended. */
  again(): Promise<number | null> {
    const child = spawn(program, isMac ? [] : ["--no-sandbox"], { env: this.env, stdio: "ignore" })
    return new Promise((done) => child.once("exit", done))
  }

  /** Every process that has to do with this app or something in its folder. */
  processes(about = ""): string[] {
    return execFileSync("ps", ["-axo", "pid=,command="], { encoding: "utf8", maxBuffer: 1 << 26 }).split("\n").filter((line) => (about ? line.includes(about) : line.includes(made) || line.includes(this.base)))
  }

  async nothingLeft(): Promise<void> { await until(() => !this.processes().length, () => `everything to end, but there is still:\n${this.processes().join("\n")}`, 15_000) }

  async quit(): Promise<void> {
    await this.app?.close()
    this.app = undefined
  }

  kill(): void {
    this.running.process().kill("SIGKILL")
    this.app = undefined
  }

  /** Expo keeps a tool in its cache that not even its owner may change, or remove, until told otherwise. */
  remove(): void {
    execFileSync("chmod", ["-R", "u+w", this.base])
    rmSync(this.base, { recursive: true, force: true, maxRetries: 5 })
  }
}

let desktop: Desktop, mine: AppCopy, other: AppCopy, original: Record<string, string>, studio: Studio, second: Studio
let failed = false

/** One step. After a failure there is a picture of every window, and the rest is skipped because it builds on this. */
const step = (name: string, run: () => Promise<void>) => test(name, { timeout: 300_000 }, async (context: TestContext) => {
  if (failed) return context.skip("an earlier step failed")
  try {
    await run()
  } catch (error) {
    failed = true
    const pictures = join(repo, ".artifacts/e2e")
    mkdirSync(pictures, { recursive: true })
    for (const [at, page] of (desktop.running?.windows() ?? []).entries()) await page.screenshot({ path: join(pictures, `desktop-${at + 1}.png`), timeout: 5000 }).catch(() => {})
    console.error(`See ${relative(repo, pictures)}. The log says:\n${desktop.log}`)
    throw error
  }
})

before(() => {
  for (const [file, how] of [[program, "bun run package:desktop"], [join(repo, "examples/shoal/node_modules"), "bun install, in examples/shoal"]] as const) assert.ok(existsSync(file), `Run ${how} first`)
  desktop = new Desktop()
  mine = new AppCopy(join(desktop.base, "mine"))
  other = new AppCopy(join(desktop.base, "other"))
  original = mine.files()
})

after(async () => {
  await desktop?.quit()
  desktop?.remove()
}, { timeout: 60_000 })

step("it opens to the start screen, and its log holds no token", async () => {
  studio = await desktop.start()
  assert.doesNotMatch(desktop.log, /token=/)
})

step("an app opens with every screen running, and nothing is added to it", async () => {
  const { page } = studio
  await page.getByRole("button", { name: "Open your app" }).click()
  const folder = page.getByRole("textbox", { name: "Folder" })
  await folder.fill(mine.folder)
  await folder.press("Enter")
  await expect(folder).toHaveValue(mine.folder)
  await page.getByRole("button", { name: "Open this folder" }).click()
  await studio.ready()
  await expect(studio.inside("/").getByText("Get in before nine")).toBeVisible()
  await expect(page.getByText("This screen stopped")).toHaveCount(0)
  assert.deepEqual(mine.files(), original)
})

if (isMac) step("the window has no bar of its own, and its buttons have room in Splay's", async () => {
  const { page } = studio, bounds = await (await desktop.running.browserWindow(page)).evaluate((window) => ({ whole: window.getBounds(), page: window.getContentBounds() }))
  assert.deepEqual(bounds.page, bounds.whole)
  const { room, menu, regions } = await page.evaluate(() => {
    const css = (at: Element) => getComputedStyle(at).getPropertyValue("-webkit-app-region"), first = document.querySelector("header button")!
    const probe = document.body.appendChild(Object.assign(document.createElement("div"), { style: "position:fixed;width:var(--titlebar-x);height:var(--titlebar-height)" })), { width, height } = probe.getBoundingClientRect()
    probe.remove()
    return { room: { width, height }, menu: first.getBoundingClientRect().left, regions: [css(document.querySelector(".titlebar")!), css(first)] }
  })
  assert.equal(room.height, 44)
  assert.ok(room.width > 50 && menu >= room.width, `${menu} is right of ${room.width}`)
  assert.deepEqual(regions, ["drag", "no-drag"])
})

step("an edit is written to its file, and Edit → Undo and Redo work on it", async () => {
  await studio.zoomTo("/")
  await studio.press("/", "Get in before nine", "double")
  await expect(studio.page.getByRole("textbox", { name: "Words on the screen" })).toBeFocused()
  await studio.page.keyboard.press("ControlOrMeta+a")
  await studio.page.keyboard.type("Get in before ten")
  await studio.page.keyboard.press("Enter")
  await until(() => mine.read(TODAY).includes("Get in before ten"), "the words in the file")
  await expect(studio.inside("/").getByText("Get in before ten")).toBeVisible()
  await desktop.menu("Edit", "Undo", studio.page)
  await until(() => JSON.stringify(mine.files()) === JSON.stringify(original), "the files as they were")
  await desktop.menu("Edit", "Redo", studio.page)
  await until(() => mine.read(TODAY).includes("Get in before ten"), "the words to come back")
})

step("in a text field, Edit → Undo takes back the typing and leaves the code alone", async () => {
  const before = mine.files(), find = studio.page.getByPlaceholder("Find a screen or layer")
  await find.click()
  await studio.page.keyboard.type("tides")
  await desktop.menu("Edit", "Undo", studio.page)
  await expect(find).not.toHaveValue("tides")
  assert.deepEqual(mine.files(), before)
  await find.fill("")
})

step("a second window holds a second app, and a folder that isn't one is explained", async () => {
  second = await desktop.another()
  await desktop.pick(second.page, desktop.home)
  await expect.poll(async () => (await desktop.asked()).messages).toEqual([{ message: expect.stringContaining("isn't an Expo app"), detail: expect.stringContaining("package.json") }])
  await desktop.pick(second.page, other.folder)
  await second.ready()
  await expect(studio.inside("/").getByText("Get in before ten")).toBeVisible()
  await expect(second.inside("/").getByText("Get in before nine")).toBeVisible()
})

step("links to elsewhere go to the browser, and nothing else opens", async () => {
  await second.page.evaluate(() => { for (const url of ["https://example.com/", "file:///etc/hosts", "javascript:0"]) window.open(url) })
  await expect.poll(async () => (await desktop.asked()).links).toEqual(["https://example.com/"])
  assert.equal(desktop.running.windows().length, 2)
})

step("starting it again shows the one that runs", async () => {
  assert.equal(await desktop.again(), 0)
  assert.equal(desktop.running.windows().length, 2)
})

step("an edit made just before a window closes is kept, and its app ends without the other", async () => {
  await second.zoomTo("/")
  await second.press("/", "Get in before nine", "deep")
  await expect(second.settings.getByRole("textbox", { name: "Text size" })).toBeVisible()
  await second.page.keyboard.press("ArrowUp")
  await desktop.close(second.page)
  await until(() => other.read(TODAY).includes("fontSize: 53"), "the size in the file")
  await until(() => desktop.processes("expo/bin/cli").length === 1, "one Expo to end")
  await expect(studio.inside("/").getByText("Get in before ten")).toBeVisible()
})

step("when Splay itself stops, the window says so and opens it again", async () => {
  const before = (await desktop.asked()).messages.length
  const [splay] = desktop.processes("splay/bin/splay.cjs").filter((line) => line.includes(made))
  process.kill(Number.parseInt(splay!), "SIGKILL")
  await expect.poll(async () => (await desktop.asked()).messages.slice(before)).toEqual([{ message: "Splay ran into a bug and has stopped.", detail: expect.stringContaining("Your files are safe") }])
  studio = await desktop.shown(studio.page)
  await expect(studio.page.getByRole("region", { name: "Recent apps" })).toContainText(other.folder.split("/").at(-1)!)
})

step("quitting leaves nothing running", async () => {
  await studio.page.getByRole("region", { name: "Recent apps" }).getByRole("button").first().click()
  await studio.ready()
  await desktop.quit()
  await desktop.nothingLeft()
})

step("the sample installs and opens without Node on the computer, and kill -9 leaves nothing running", async () => {
  studio = await desktop.start()
  await studio.page.getByRole("button", { name: "Try the sample" }).click()
  await expect(studio.page.locator(".board[data-up]")).toHaveCount(16, { timeout: 240_000 })
  desktop.kill()
  await desktop.nothingLeft()
})

if (isMac) step("it opens the way Finder opens it", async () => {
  execFileSync("open", ["-n", "--env", `SPLAY_HOME=${desktop.home}`, made])
  const notes = join(desktop.home, "run")
  const note = await until(() => readdirSync(notes).find((name) => name.endsWith(".json") && desktop.processes("splay/bin/splay.cjs").some((line) => Number.parseInt(line) === Number.parseInt(name))), "its note")
  const { port } = JSON.parse(readFileSync(join(notes, note), "utf8")) as { port: number }
  assert.equal((await fetch(`http://127.0.0.1:${port}/`)).status, 200)
  execFileSync("pkill", ["-f", program])
  await desktop.nothingLeft()
})
