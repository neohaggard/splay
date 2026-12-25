import { chmodSync, existsSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import type { Change } from "@splay/protocol"
import { Engine } from "../src/index.ts"
import { Workspace } from "../src/source/workspace.ts"
import { screen, TestApp } from "./support/app.ts"

const F = "app/index.tsx"
const PAGE = screen(`<View style={{ flex: 1, padding: 16 }}>\n  <Text>One</Text>\n  <Text>Two</Text>\n  <Text>Three</Text>\n</View>`)

describe("history", () => {
  it("undoes, redoes and forgets the redo after a new edit", async () => {
    const app = await TestApp.create({ [F]: PAGE })
    app.restyle(F, "View", { padding: 20 })
    const after = app.read(F)
    expect(app.engine.undo()).toMatchObject({ undone: true })
    expect(app.read(F)).toBe(PAGE)
    expect(app.engine.canRedo).toBe(true)
    app.engine.redo()
    expect(app.read(F)).toBe(after)
    app.engine.undo()
    app.edit(F, "Text", { type: "text", value: "New" })
    expect(app.engine.canRedo).toBe(false)
    expect(app.engine.redo()).toBeNull()
  })

  it("turns a drag into one step", async () => {
    const app = await TestApp.create({ [F]: PAGE })
    for (const padding of [17, 18, 19, 20]) app.restyle(F, "View", { padding })
    expect(app.engine.list().map((change) => change.summary)).toEqual(["View padding 16 → 20"])
    app.engine.undo()
    expect(app.read(F)).toBe(PAGE)
  })

  it("forgets a drag that ends where it began", async () => {
    const app = await TestApp.create({ [F]: PAGE })
    for (const padding of [17, 20, 16]) app.restyle(F, "View", { padding })
    expect(app.read(F)).toBe(PAGE)
    expect(app.engine.list()).toEqual([])
    expect(app.engine.canUndo).toBe(false)
    app.restyle(F, "View", { padding: 18 })
    expect(app.engine.list().map((change) => change.summary)).toEqual(["View padding 16 → 18"])
  })

  it("says when a change gives a screen a header of its own, or takes that away", async () => {
    const app = await TestApp.create({ [F]: PAGE.replace("One", "One<Stack.Screen options={{ headerShown: false }} />") })
    const header = ({ change }: { change: Change }) => change.files[0]!.header
    expect(header(app.edit(F, "Stack.Screen", { type: "duplicate" }))).toBe("sets")
    expect(header(app.restyle(F, "View", { padding: 20 }))).toBeUndefined()
    expect(header(app.edit(F, "Stack.Screen", { type: "remove" }))).toBe("drops")
  })

  it("keeps work done elsewhere when undoing", async () => {
    const app = await TestApp.create({ [F]: PAGE })
    app.restyle(F, "View", { padding: 20 })
    app.write(F, app.read(F).replace("Three", "Tres"))
    app.engine.undo()
    expect(app.read(F)).toBe(PAGE.replace("Three", "Tres"))
  })

  it("refuses to undo over work in the same place", async () => {
    const app = await TestApp.create({ [F]: PAGE })
    app.restyle(F, "View", { padding: 20 })
    const theirs = app.read(F).replace("padding: 20", "padding: 99, margin: 1")
    app.write(F, theirs)
    expect(() => app.engine.undo()).toThrow(/changed/)
    expect(app.read(F)).toBe(theirs)
    expect(app.engine.canUndo).toBe(true)
  })

  it("takes back one step from the middle", async () => {
    const app = await TestApp.create({ [F]: PAGE })
    const { change } = app.edit(F, "Text", { type: "text", value: "Uno" })
    app.edit(F, "Text", { type: "text", value: "Tres" }, 2)
    app.engine.revert(change.id)
    expect(app.read(F)).toBe(PAGE.replace("Three", "Tres"))
    expect(app.engine.list().map((step) => step.undone)).toEqual([true, false])
    app.expectUndone({ [F]: PAGE })
  })

  describe("lists what really differs", () => {
    /** Summaries of the steps that still stand. */
    const standing = (app: TestApp): string[] => app.engine.list().filter((step) => !step.undone).map((step) => step.summary)
    const setText = (app: TestApp, value: string, nth = 0) => app.edit(F, "Text", { type: "text", value }, nth).change
    /** Longer than edits to the same thing are joined for. */
    const later = () => new Promise((resolve) => setTimeout(resolve, 950))

    it("counts nothing after a revert, and brings the change back when that is undone", async () => {
      const app = await TestApp.create({ [F]: PAGE })
      const change = setText(app, "Uno")
      const revert = app.engine.revert(change.id)
      expect(revert).toMatchObject({ reverts: change.id })
      expect(app.engine.diff()).toEqual([])
      expect(app.engine.list()).toEqual([{ ...change, undone: true }])
      expect(() => app.engine.revert(change.id)).toThrow(/already/)

      expect(app.engine.undo()).toMatchObject({ id: revert.id, undone: true })
      expect(app.read(F)).toBe(PAGE.replace("One", "Uno"))
      expect(app.engine.list()).toEqual([change])
      app.engine.redo()
      expect(standing(app)).toEqual([])
      app.expectUndone({ [F]: PAGE })
      expect(standing(app)).toEqual([])
    })

    it("counts nothing once a value is set back by hand, in one go or in steps, whatever came between", async () => {
      const app = await TestApp.create({ [F]: PAGE })
      setText(app, "Uno")
      app.restyle(F, "View", { padding: 20 })
      setText(app, "One")
      expect(standing(app)).toEqual(["View padding 16 → 20"])
      await later()
      app.restyle(F, "View", { padding: 24 })
      await later()
      app.restyle(F, "View", { padding: 16 })
      expect(app.read(F)).toBe(PAGE)
      expect(standing(app)).toEqual([])
      await later()
      app.restyle(F, "View", { padding: 24 })
      expect(standing(app)).toEqual(["View padding 16 → 24"])
      app.expectUndone({ [F]: PAGE })
    })

    it("counts nothing for a copy that is removed again", async () => {
      const app = await TestApp.create({ [F]: PAGE })
      app.edit(F, "Text", { type: "duplicate" })
      setText(app, "Tres", 3)
      app.edit(F, "Text", { type: "remove" }, 1)
      expect(standing(app)).toEqual(["Text “Three” → “Tres”"])
    })

    it("notices work that was put back in another program, all of it or some", async () => {
      const app = await TestApp.create({ [F]: PAGE })
      setText(app, "Uno")
      app.restyle(F, "View", { padding: 20 })
      app.write(F, app.read(F).replace("Uno", "One"))
      expect(standing(app)).toEqual(["View padding 16 → 20"])
      app.write(F, PAGE)
      expect(standing(app)).toEqual([])
    })
  })

  it("shows what one step and the whole session changed", async () => {
    const app = await TestApp.create({ [F]: PAGE })
    const { change } = app.edit(F, "Text", { type: "text", value: "Uno" })
    app.restyle(F, "View", { padding: 20 })
    expect(app.engine.diff(change.id)).toEqual([{ file: F, before: PAGE, after: PAGE.replace("One", "Uno") }])
    expect(app.engine.diff()).toEqual([{ file: F, before: PAGE, after: app.read(F) }])
  })
})

describe("safety", () => {
  it("never reads or writes outside the project", async () => {
    const app = await TestApp.create({ "app/package.json": `{"dependencies":{"expo":"~58.0.0"}}`, "app/app/index.tsx": PAGE, "secret.ts": "export const a = 1\n" }, { open: "app" })
    symlinkSync(join(app.dir, "secret.ts"), join(app.dir, "app/app/link.ts"))
    symlinkSync(app.dir, join(app.dir, "app/up"))
    const bad = ["../secret.ts", "/etc/hosts", "app/../../secret.ts", "app/link.ts", "up/secret.ts", ".env", ".env.local", "node_modules/x/index.js", "NODE_MODULES/x/index.js", ".Git/config", ".ENV", "app/\0.ts", "C:\\x.ts"]
    for (const file of bad) {
      expect(() => app.engine.apply({ type: "remove", ref: { file, index: 0 } }), file).toThrow()
      expect(() => app.engine.element({ file, index: 0, hash: "" }), file).toThrow()
    }
    expect(existsSync(join(app.dir, "app/.env"))).toBe(false)
  })

  it("refuses a reference from a file that changed shape, but follows harmless changes", async () => {
    const app = await TestApp.create({ [F]: PAGE })
    const ref = app.ref(F, "Text", 1)
    app.engine.element(ref)
    app.write(F, PAGE.replace("import", "// note\nimport"))
    expect(app.engine.element(ref).text?.value).toBe("Two")
    app.write(F, PAGE.replace("  <Text>One</Text>\n", ""))
    expect(() => app.engine.element(ref)).toThrow(/changed/)
    expect(() => app.engine.apply({ type: "remove", ref })).toThrow(/changed/)
  })

  it("does nothing, loudly, when an edit changes nothing", async () => {
    const app = await TestApp.create({ [F]: PAGE })
    expect(() => app.restyle(F, "View", { padding: 16 })).toThrow(/already/)
    expect(app.engine.list()).toHaveLength(0)
  })

  it("keeps the file's permissions, byte order mark and leaves no temporary files", async () => {
    const app = await TestApp.create({ [F]: `\uFEFF${PAGE}` })
    chmodSync(join(app.dir, F), 0o755)
    app.restyle(F, "View", { padding: 20 })
    expect(app.read(F)).toBe(`\uFEFF${PAGE.replace("padding: 16", "padding: 20")}`)
    expect(statSync(join(app.dir, F)).mode & 0o777).toBe(0o755)
    expect(readdirSync(join(app.dir, "app"))).toEqual(["index.tsx"])
  })

  it("opens a folder typed in other letters, where the disk allows that", async () => {
    const app = await TestApp.create({ [F]: PAGE })
    const typed = app.dir.replace("splay-engine", "SPLAY-engine")
    if (!existsSync(typed)) return
    const engine = await Engine.open(typed, { watch: false })
    expect(engine.root).toBe(app.dir)
    engine.apply({ type: "text", ref: app.ref(F, "Text"), value: "Uno" })
    expect(app.read(F)).toContain("Uno")
    engine.close()
  })

  it("respects a file that was made read-only", async () => {
    const app = await TestApp.create({ [F]: PAGE })
    chmodSync(join(app.dir, F), 0o444)
    expect(() => app.restyle(F, "View", { padding: 20 })).toThrow(/read-only/)
    expect(app.read(F)).toBe(PAGE)
  })

  it("keeps a save that lands while several files are being written", async () => {
    const app = await TestApp.create({ [F]: PAGE, "app/two.tsx": PAGE })
    const workspace = new Workspace(app.dir)
    const change = (file: string) => ({ file, before: PAGE, after: PAGE.replace("One", "Uno") })
    // The other program saves the second file after it was checked, just as Splay takes its new text
    const theirs = PAGE.replace("Two", "Their work")
    const files = [change(F), change("app/two.tsx")]
    Object.defineProperty(files[1], "after", { get: () => { writeFileSync(join(app.dir, "app/two.tsx"), theirs); return PAGE.replace("One", "Uno") } })
    expect(() => workspace.write(files)).toThrow(/changed while/)
    expect(app.read("app/two.tsx")).toBe(theirs)
    expect(app.read(F)).toBe(PAGE)
  })

  it("leaves broken and non-text files alone", async () => {
    const app = await TestApp.create({ [F]: PAGE, "app/broken.tsx": "export default () => <View>" })
    writeFileSync(join(app.dir, "app/latin.tsx"), Buffer.from([0x2f, 0x2f, 0xe9, 0x0a]))
    expect(app.engine.project().screens.map((item) => item.id)).toContain("/")
    expect(() => app.engine.element({ file: "app/broken.tsx", index: 0, hash: "" })).toThrow(/broken.tsx/)
    expect(() => app.engine.element({ file: "app/latin.tsx", index: 0, hash: "" })).toThrow()
  })
})

describe("changes outside Splay", () => {
  it("hears about them once, and never about its own", async () => {
    const app = await TestApp.create({ [F]: PAGE }, { watch: true })
    const heard: { files: string[]; project: boolean }[] = []
    app.engine.onFiles((change) => heard.push(change))
    await new Promise((resolve) => setTimeout(resolve, 150))
    app.restyle(F, "View", { padding: 20 })
    await new Promise((resolve) => setTimeout(resolve, 250))
    expect(heard).toEqual([])
    app.write(F, app.read(F).replace("One", "Uno"))
    await expect.poll(() => heard, { timeout: 2000 }).toEqual([{ files: [F], project: false }])
    app.write("app/second.tsx", PAGE)
    await expect.poll(() => heard.length, { timeout: 2000 }).toBe(2)
    expect(heard[1]).toEqual({ files: ["app/second.tsx"], project: true })
  })

  it("hears about folders that are new, and ones that were replaced", async () => {
    const app = await TestApp.create({ [F]: PAGE, "app/shop/index.tsx": PAGE }, { watch: true })
    const heard = new Set<string>()
    app.engine.onFiles(({ files }) => { for (const file of files) heard.add(file) })
    const hears = async (file: string) => { await expect.poll(() => heard.has(file), { timeout: 3000 }).toBe(true); heard.clear() }
    await new Promise((resolve) => setTimeout(resolve, 150))
    app.write("app/club/members/index.tsx", PAGE)
    await hears("app/club/members/index.tsx")
    app.write("app/club/members/index.tsx", PAGE.replace("One", "Uno"))
    await hears("app/club/members/index.tsx")
    // What switching branches does
    rmSync(join(app.engine.root, "app/shop"), { recursive: true })
    app.write("app/shop/index.tsx", PAGE.replace("One", "Due"))
    await hears("app/shop/index.tsx")
    app.write("app/shop/index.tsx", PAGE.replace("One", "Tre"))
    await hears("app/shop/index.tsx")
  })
})

describe("a file saved half finished", () => {
  it("keeps the screens and links as they were until it can be read again", async () => {
    const page = `import { Link } from "expo-router"\n${screen(`<View>\n  <Link href="/second">Go</Link>\n</View>`)}`
    const app = await TestApp.create({ [F]: page, "app/second.tsx": PAGE })
    const whole = app.engine.project()
    expect(whole.links).toHaveLength(1)
    app.write(F, page.replace("return (", "return (("))
    expect(app.engine.refresh([F])).toEqual({ files: [F], project: false })
    expect(app.engine.project()).toEqual(whole)
    app.write(F, page.replace("/second", "/"))
    expect(app.engine.project().links).not.toEqual(whole.links)
  })
})

describe("references from before a change made elsewhere", () => {
  const two = (a: string, b: string) => screen(`<View>\n  <Text style={{ fontSize: 10 }}>${a}</Text>\n  <Text style={{ fontSize: 20 }}>${b}</Text>\n</View>`)

  it("refuses an element that swapped places with another of its kind", async () => {
    const app = await TestApp.create({ [F]: two("Delete account", "Save") })
    const ref = app.ref(F, "Text")
    expect(app.engine.element(ref).text?.value).toBe("Delete account")
    const swapped = two("Save", "Delete account")
    app.write(F, swapped)
    expect(() => app.engine.apply({ type: "text", ref, value: "Remove account" })).toThrow(/can't be sure/)
    expect(app.read(F)).toBe(swapped)
  })

  it("still takes an element that was left alone, and keeps doing so after Splay's own edits", async () => {
    const app = await TestApp.create({ [F]: two("Delete account", "Save") })
    const [first, second] = [app.ref(F, "Text"), app.ref(F, "Text", 1)]
    app.engine.element(first)
    app.write(F, two("Delete account", "Keep"))
    app.engine.apply({ type: "text", ref: first, value: "Remove" })
    app.engine.apply({ type: "text", ref: first, value: "Remove account" })
    expect(app.read(F)).toBe(two("Remove account", "Keep"))
    expect(() => app.engine.apply({ type: "text", ref: second, value: "Oops" })).toThrow(/can't be sure/)
  })

  it("isn't fooled by a syntax error in between, or by rows that are otherwise alike", async () => {
    const card = (name: string) => `<View testID="${name}">\n  <Text>Open</Text>\n</View>`
    const page = (...names: string[]) => screen(`<View>\n${names.map(card).join("\n")}\n</View>`)
    const app = await TestApp.create({ [F]: page("one", "two") })
    const ref = app.ref(F, "Text")
    app.engine.element(ref)
    app.write(F, "export default <View>")
    expect(() => app.engine.element(ref)).toThrow()
    app.write(F, page("two", "one"))
    expect(() => app.engine.apply({ type: "text", ref, value: "Go" })).toThrow(/can't be sure/)
  })
})

describe("words for the history", () => {
  it("names an element the way the studio does, and never cuts an emoji in half", async () => {
    const app = await TestApp.create({ [F]: screen(`<View style={styles.topBar}>\n  <Text>Hi</Text>\n</View>`, `\nconst styles = StyleSheet.create({ topBar: { padding: 4 } });\n`) })
    expect(app.restyle(F, "View", { padding: 8 }).change.summary).toBe("Top Bar padding 4 → 8")
    expect(app.restyle(F, "Text", { fontSize: 20 }).change.summary).toBe("“Hi” text size 20")
    const { summary } = app.edit(F, "Text", { type: "text", value: `${"a".repeat(22)}🌊🌊🌊` }).change
    expect(summary).toBe(`Text “Hi” → “${"a".repeat(22)}🌊…”`)
  })
})
