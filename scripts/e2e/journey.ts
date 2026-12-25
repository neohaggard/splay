/**
 * One person's whole first hour with Splay, over the packaged product: `bun run test:e2e`, after `bun run build`.
 *
 * The built command is copied somewhere with nothing of this repository around it, and opens a copy of the sample app in
 * a real browser. Each step does what a person does, with the mouse and the keyboard, then looks at the screen and at the
 * app's source files. The steps build on each other, and the last ones prove that everything can be taken back.
 */
import assert from "node:assert/strict"
import { execFileSync, spawn, type ChildProcess } from "node:child_process"
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { join, relative, resolve } from "node:path"
import { after, before, test, type TestContext } from "node:test"
import { expect as playwrightExpect, type Browser, type Page } from "@playwright/test"

const repo = resolve(import.meta.dirname, "../..")
const PORT = 4590
/** Saves show in about a second. This checks that they show at all, so it is patient with a busy computer. */
const expect = playwrightExpect.configure({ timeout: 15_000 })
const TODAY = "src/app/(tabs)/(today)/index.tsx"
/** Lines that mean nothing here: Metro's own, and a question about an element that changed while it was asked (409), which is asked again. */
const USUAL = /Disconnected from Metro|net::ERR_|WebSocket connection to|status of 409/

/** The installed command, with a copy of the sample as someone's own app. */
class Installed {
  readonly base = realpathSync(mkdtempSync(join(tmpdir(), "splay-journey-")))
  readonly app = join(this.base, "shoal")
  readonly command = join(this.base, "splay/bin/splay.cjs")
  private readonly home = join(this.base, "home")
  private child?: ChildProcess
  private output = ""

  constructor() {
    for (const part of ["bin", "dist", "package.json"]) cpSync(join(repo, "packages/cli", part), join(this.base, "splay", part), { recursive: true })
    cpSync(join(repo, "examples/shoal"), this.app, { recursive: true, filter: (from) => !/\/(node_modules|\.expo|dist)$/.test(from) })
    // Its packages are only read, so they needn't be copied. Every run also proves that apps sharing them don't mix
    symlinkSync(join(repo, "examples/shoal/node_modules"), join(this.app, "node_modules"))
  }

  get pid(): number { return this.child!.pid! }

  /** Starts it and resolves to the address it prints. */
  async start(): Promise<string> {
    this.child = spawn(process.execPath, [this.command, "--no-open", "--port", String(PORT), this.app], { cwd: this.base, env: { ...process.env, SPLAY_HOME: this.home }, stdio: ["ignore", "pipe", "pipe"] })
    for (const stream of [this.child.stdout!, this.child.stderr!]) stream.on("data", (data: Buffer) => (this.output += data))
    return until(() => /http:\/\/127\.0\.0\.1:\d+\/#token=\S+/.exec(this.output)?.[0], () => `an address, but it said:\n${this.output}`)
  }

  /** The app's own Expo, which Splay started. */
  expo(): number { return Number(execFileSync("pgrep", ["-P", String(this.pid), "-f", "expo/bin/cli"], { encoding: "utf8" }).trim().split("\n")[0]) }

  read(file: string): string { return readFileSync(join(this.app, file), "utf8") }
  write(file: string, text: string): void { writeFileSync(join(this.app, file), text) }

  /** Every file of the app with its text. */
  files(): Record<string, string> {
    const walk = (folder: string): string[] => readdirSync(folder, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? (entry.name === ".expo" ? [] : walk(join(folder, entry.name))) : entry.isSymbolicLink() ? [] : [join(folder, entry.name)]))
    return Object.fromEntries(walk(this.app).sort().map((file) => [relative(this.app, file), readFileSync(file, "base64")]))
  }

  /** Ends it as Ctrl+C does. */
  async stop(): Promise<void> {
    if (!this.child || this.child.exitCode !== null) return
    const ended = new Promise((done) => this.child!.once("exit", done))
    this.child.kill("SIGINT")
    await ended
  }

  remove(): void { rmSync(this.base, { recursive: true, force: true, maxRetries: 5 }) }
}

/** The studio in a browser, used the way a person does. */
class Studio {
  readonly problems: string[] = []
  readonly page: Page

  constructor(page: Page) {
    this.page = page
    page.on("pageerror", (error) => this.problems.push(error.message))
    page.on("console", (message) => { if (message.type() === "error" && !USUAL.test(message.text())) this.problems.push(message.text()) })
  }

  get settings() { return this.page.getByRole("complementary", { name: "Settings" }) }
  get heading() { return this.settings.getByRole("heading", { level: 2 }) }
  get changes() { return this.page.locator("[data-changes]") }
  screen(id: string) { return this.page.locator(`[data-board="${id}"]`) }
  /** What the running app draws in one screen. */
  inside(id: string) { return this.screen(id).locator("iframe").contentFrame() }

  async ready(): Promise<void> { await expect(this.page.locator(".board[data-up]")).toHaveCount(16, { timeout: 90_000 }) }
  async zoomTo(id: string): Promise<void> { await this.page.locator(`[data-screen-row="${id}"]`).dblclick(); await this.page.waitForTimeout(800) }

  /** Presses some words on a screen, wherever they are. */
  async press(id: string, words: string, how: "click" | "deep" | "double" = "click"): Promise<void> {
    const box = (await this.inside(id).getByText(words, { exact: true }).first().boundingBox())!
    const at = [box.x + Math.min(box.width / 2, 40), box.y + box.height / 2] as const
    if (how === "deep") await this.page.keyboard.down("Meta")
    await (how === "double" ? this.page.mouse.dblclick(...at) : this.page.mouse.click(...at))
    if (how === "deep") await this.page.keyboard.up("Meta")
  }

  async undo(): Promise<void> { await this.page.keyboard.press("Meta+z") }
}

/** Asks again until there is an answer. */
async function until<T>(ask: () => T | undefined | false | null, what: string | (() => string), patience = 30_000): Promise<T> {
  for (const deadline = Date.now() + patience; Date.now() < deadline; await new Promise((done) => setTimeout(done, 50))) {
    const answer = ask()
    if (answer) return answer
  }
  throw new Error(`Waited for ${typeof what === "string" ? what : what()}`)
}

let splay: Installed, original: Record<string, string>, browser: Browser, studio: Studio, address: string
let failed = false

/** One step. After a failure there is a picture, and the rest is skipped because it builds on this. */
const step = (name: string, run: (context: TestContext) => Promise<void>) => test(name, { timeout: 180_000 }, async (context) => {
  if (failed) return context.skip("an earlier step failed")
  try {
    await run(context)
  } catch (error) {
    failed = true
    const pictures = join(repo, ".artifacts/e2e")
    mkdirSync(pictures, { recursive: true })
    await studio?.page.screenshot({ path: join(pictures, "failed.png") }).catch(() => {})
    console.error(`See ${relative(repo, pictures)}/failed.png${studio?.problems.length ? `\nThe browser said:\n${studio.problems.join("\n")}` : ""}`)
    throw error
  }
})

before(async () => {
  for (const [file, how] of [["packages/cli/dist/main.js", "bun run build"], ["examples/shoal/node_modules", "npm install, in examples/shoal"]] as const) assert.ok(existsSync(join(repo, file)), `Run ${how} first`)
  splay = new Installed()
  original = splay.files()
  const { chromium } = createRequire(join(repo, "apps/studio/package.json"))("@playwright/test") as typeof import("@playwright/test")
  browser = await chromium.launch()
}, { timeout: 60_000 })

after(async () => {
  await browser?.close()
  await splay?.stop()
  splay?.remove()
}, { timeout: 60_000 })

step("the command opens an app with every screen running, and adds nothing to it", async () => {
  address = await splay.start()
  studio = new Studio(await browser.newPage({ viewport: { width: 1440, height: 900 } }))
  await studio.page.goto(address)
  await studio.ready()
  await expect(studio.inside("/").getByText("Get in before nine")).toBeVisible()
  await expect(studio.inside("/welcome").getByText("Choose your cap")).toBeVisible()
  await expect(studio.page.getByText("This screen stopped")).toHaveCount(0)
  assert.deepEqual(splay.files(), original)
})

step("words typed on a screen are written to its file, and only there", async () => {
  await studio.zoomTo("/")
  await studio.press("/", "Get in before nine", "double")
  await expect(studio.page.getByRole("textbox", { name: "Words on the screen" })).toBeFocused()
  await studio.page.keyboard.press("Meta+a")
  await studio.page.keyboard.type("Get in before ten")
  await studio.page.keyboard.press("Enter")
  await expect(studio.inside("/").getByText("Get in before ten")).toBeVisible()
  await expect(studio.changes).toContainText("1")
  assert.equal(splay.read(TODAY), Buffer.from(original[TODAY]!, "base64").toString().replace("Get in before nine", "Get in before ten"))
})

step("a change made just before a reload is kept", async () => {
  // At once, so a click on words that were only just saved is tried too: it must not bring the old ones back
  await studio.press("/", "Get in before ten", "deep")
  await expect(studio.page.getByRole("textbox", { name: "Words", exact: true })).toHaveValue("Get in before ten")
  await studio.page.keyboard.press("Escape")
  // Sooner, and the two clicks are a double-click, which starts typing
  await studio.page.waitForTimeout(700)
  await studio.press("/", "Get in before ten", "deep")
  await expect(studio.settings.getByRole("textbox", { name: "Text size" })).toBeVisible()
  await studio.page.keyboard.press("ArrowUp")
  await studio.page.keyboard.press("ArrowUp")
  await studio.page.reload()
  await studio.ready()
  await until(() => splay.read(TODAY).includes("fontSize: 54"), "the size in the file")
  await expect(studio.inside("/").getByText("Get in before ten")).toHaveCSS("font-size", "54px")
  await expect(studio.page.getByRole("button", { name: /^Undo/ }).first()).toBeEnabled()
})

step("copying and deleting change the code and the screen together", async () => {
  await studio.zoomTo("/")
  await studio.press("/", "Get in before ten", "deep")
  await expect(studio.heading).toHaveText("Get in before ten")
  await studio.page.keyboard.press("Meta+d")
  await expect(studio.inside("/").getByText("Get in before ten")).toHaveCount(2)
  await studio.page.keyboard.press("Backspace")
  await expect(studio.inside("/").getByText("Get in before ten")).toHaveCount(1)
  assert.equal(splay.read(TODAY).split("Get in before ten").length, 2)
})

step("one theme colour changes everywhere it is used, and every screen stays where it was", async () => {
  const button = studio.inside("/log").getByText("Next", { exact: true }), page = studio.page
  await expect(button).toBeVisible()
  await page.getByRole("tab", { name: "Theme" }).click()
  await page.locator('[data-token="colors.accent"]').click()
  await page.getByLabel("Hex").fill("#0055FF")
  await page.getByLabel("Hex").press("Enter")
  await until(() => Object.keys(original).some((file) => /theme|colou?rs/.test(file) && /#0055FF/i.test(splay.read(file))), "the colour in the theme's file")
  const isBlue = (body: HTMLElement) => [...body.querySelectorAll("*")].some((element) => getComputedStyle(element).backgroundColor === "rgb(0, 85, 255)")
  for (const id of ["/", "/spots/[id]", "/meets/[id]"]) await expect.poll(() => studio.inside(id).locator("body").evaluate(isBlue), { message: `${id} has the new colour` }).toBe(true)
  await expect(button).toBeVisible()
  await expect(page.getByText(/screens all open/)).toHaveCount(0)
  await page.keyboard.press("Escape")
  await page.getByRole("tab", { name: "Screens" }).click()
})

step("a screen can be used like the app, and brought back", async () => {
  await studio.zoomTo("/")
  await studio.page.getByRole("tab", { name: "Use" }).or(studio.page.getByRole("radio", { name: "Use" })).or(studio.page.getByRole("button", { name: "Use", exact: true })).first().click()
  await studio.inside("/").getByText("Log", { exact: true }).first().click()
  await expect(studio.inside("/").getByText("Where did you swim?")).toBeVisible()
  await studio.page.getByRole("button", { name: "Back to Today" }).click()
  await expect(studio.inside("/").getByText("Get in before ten")).toHaveCount(1)
  await expect(studio.inside("/").getByText("Get in before ten")).toBeVisible()
  await studio.page.keyboard.press("Escape")
})

step("work done in an editor shows up, and a mistake there is said once and clears up", async () => {
  const good = splay.read(TODAY), note = studio.page.getByRole("alert")
  splay.write(TODAY, good.replace("Get in before ten", "Get in before noon"))
  await expect(studio.inside("/").getByText("Get in before noon")).toBeVisible()
  splay.write(TODAY, good.replace("return (", "return (("))
  await expect(note).toContainText("index.tsx doesn’t compile")
  await expect(note).not.toContainText(splay.app)
  await expect(studio.inside("/").getByText("Get in before noon")).toBeVisible()
  await expect(studio.page.getByText("This screen stopped")).toHaveCount(0)
  splay.write(TODAY, good)
  await expect(note).toHaveCount(0)
  await expect(studio.inside("/").getByText("Get in before ten")).toBeVisible()
  studio.problems.length = 0
})

step("what a coding agent writes shows up, and undo leaves it alone", async () => {
  const NOTE = "src/components/agent-note.tsx", mine = splay.read(TODAY), before = splay.files()
  // Two files, one of them new, which is how an agent works
  splay.write(NOTE, 'import { Text } from "react-native"\n\nexport const AgentNote = () => <Text>Added by an agent</Text>\n')
  const theirs = `import { AgentNote } from "@/components/agent-note"\n${mine.replace("Get in before ten\n        </Text>", "Written by an agent\n        </Text>\n        <AgentNote />")}`
  splay.write(TODAY, theirs)
  for (const words of ["Written by an agent", "Added by an agent"]) await expect(studio.inside("/").getByText(words)).toBeVisible()
  // The person's own last change, the colour, goes and comes back around it
  const colour = () => Object.keys(before).some((file) => /theme|colou?rs/.test(file) && /#0055FF/i.test(splay.read(file)))
  await studio.undo()
  await until(() => !colour(), "the colour to be taken back")
  assert.equal(splay.read(TODAY), theirs)
  await studio.page.keyboard.press("Meta+Shift+z")
  await until(colour, "the colour to come back")
  assert.equal(splay.read(TODAY), theirs)
  splay.write(TODAY, mine)
  rmSync(join(splay.app, NOTE))
  await expect(studio.inside("/").getByText("Get in before ten")).toBeVisible()
  assert.deepEqual(splay.files(), before)
})

step("an app that stops by itself comes back by itself, on every screen", async () => {
  const before = studio.problems.length, drawn = new Map<string, string>()
  const boards = await studio.page.locator(".board[data-board]").evaluateAll((all) => all.map((board) => board.getAttribute("data-board")!))
  const words = (id: string) => studio.inside(id).locator("body").innerText()
  // What the agent wrote has to be gone from every screen first, or this would compare with it
  for (const id of boards) await expect(studio.inside(id).getByText("Written by an agent")).toHaveCount(0)
  for (const id of boards) drawn.set(id, await words(id))
  process.kill(splay.expo(), "SIGKILL")
  await expect(studio.page.getByText("shoal stopped by itself", { exact: false })).toBeVisible()
  await expect(studio.page.getByText("shoal stopped by itself", { exact: false })).toBeHidden({ timeout: 60_000 })
  assert.equal(boards.length, 16)
  for (const id of boards) await expect.poll(() => words(id).catch(() => ""), { message: `${id} is back as it was`, timeout: 30_000 }).toBe(drawn.get(id))
  // While Expo was gone, the browser complained about everything the screens asked for
  studio.problems.length = before
})

step("the edited app still typechecks", async () => {
  execFileSync(process.execPath, [join(repo, "examples/shoal/node_modules/typescript/bin/tsc"), "--noEmit", "-p", splay.app], { cwd: splay.app, encoding: "utf8", stdio: "pipe" })
})

step("undo goes all the way back, to exactly the files it began with", async () => {
  const back = studio.page.getByRole("button", { name: /^Undo/ }).first()
  for (let presses = 0; (await back.isEnabled()) && presses < 40; presses++) {
    await back.click()
    await studio.page.waitForTimeout(150)
  }
  await until(() => JSON.stringify(splay.files()) === JSON.stringify(original), () => `the files as they were; different: ${Object.keys(original).filter((file) => splay.files()[file] !== original[file])}`, 5000)
  await expect(studio.inside("/").getByText("Get in before nine")).toBeVisible()
  await expect(studio.page.getByText("This screen stopped")).toHaveCount(0)
})

step("nothing went wrong in the console, and stopping leaves nothing running", async () => {
  assert.deepEqual(studio.problems, [])
  const expo = splay.expo()
  await splay.stop()
  await until(() => { try { process.kill(expo, 0); return false } catch { return true } }, "Expo to end")
  await expect(studio.page.getByRole("alert")).toContainText("Your code is safe")
})
