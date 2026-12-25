import { describe, expect, it } from "vitest"
import { screen, TestApp } from "./support/app.ts"

const F = "app/index.tsx"
const LIST = `import { Text, View } from "react-native";
import { Badge } from "@/components/badge";

export default function Screen() {
  return (
    <View>
      {/* The greeting */}
      <Text>One</Text>

      <Badge label="new" />
      <View>
        <Text>Inner</Text>
      </View>
    </View>
  );
}
`
const BADGE = { "components/badge.tsx": `import { Text } from "react-native";\nexport function Badge({ label }) {\n  return <Text>{label}</Text>;\n}\n` }

describe("removing", () => {
  it("takes the whole line and the import it was the last to use", async () => {
    const app = await TestApp.create({ ...BADGE, [F]: LIST })
    app.edit(F, "Badge", { type: "remove" })
    expect(app.read(F)).toBe(LIST.replace(`import { Badge } from "@/components/badge";\n`, "").replace(`      <Badge label="new" />\n`, ""))
    app.expectUndone({ [F]: LIST })
  })

  it("leaves imports that were already unused", async () => {
    const before = LIST.replace("import { Text, View }", "import { Pressable, Text, View }")
    const app = await TestApp.create({ ...BADGE, [F]: before })
    app.edit(F, "Badge", { type: "remove" })
    expect(app.read(F)).toContain("import { Pressable, Text, View }")
  })

  it("removes one name from a shared import", async () => {
    const app = await TestApp.create({ [F]: `import { Image, Text, View } from "react-native";\nexport default () => (\n  <View>\n    <Image />\n    <Text>a</Text>\n  </View>\n);\n` })
    app.edit(F, "Image", { type: "remove" })
    expect(app.read(F)).toContain(`import { Text, View } from "react-native";`)
  })

  it("removes a conditional with its element", async () => {
    const app = await TestApp.create({ [F]: `import { Text, View } from "react-native";\nexport default ({ on }) => (\n  <View>\n    {on && <Text>a</Text>}\n    <Text>b</Text>\n    {on ? <Text>c</Text> : <View />}\n  </View>\n);\n` })
    app.edit(F, "Text", { type: "remove" })
    expect(app.read(F)).toContain("  <View>\n    <Text>b</Text>")
    app.edit(F, "Text", { type: "remove" }, 1)
    expect(app.read(F)).toMatch(/\{(on \? null : <View \/>|!on && <View \/>)\}/)
  })

  it("won't remove the outermost element or a list row", async () => {
    const before = `import { Text, View } from "react-native";\nexport default ({ rows }) => <View>{rows.map((row) => <Text key={row}>{row}</Text>)}</View>;\n`
    const app = await TestApp.create({ [F]: before })
    expect(() => app.edit(F, "View", { type: "remove" })).toThrow(/outermost/)
    expect(() => app.edit(F, "Text", { type: "remove" })).toThrow(/every item of a list/)
    expect(app.read(F)).toBe(before)
  })
})

describe("duplicating, wrapping, adding", () => {
  it("copies an element to the next line and points at the copy", async () => {
    const app = await TestApp.create({ ...BADGE, [F]: LIST })
    const { ref } = app.edit(F, "Badge", { type: "duplicate" })
    expect(app.read(F)).toBe(LIST.replace(`      <Badge label="new" />\n`, `      <Badge label="new" />\n      <Badge label="new" />\n`))
    expect(ref?.index).toBe(3)
  })

  it("wraps in a stack or a row, indenting what's inside", async () => {
    const app = await TestApp.create({ ...BADGE, [F]: LIST })
    app.edit(F, "View", { type: "wrap", direction: "row" }, 1)
    expect(app.read(F)).toContain(`      <View style={{ flexDirection: "row" }}>\n        <View style={{ flex: 1 }}>\n          <Text>Inner</Text>\n        </View>\n      </View>\n`)
    app.expectUndone({ [F]: LIST })
  })

  it("calls a row a row in the style sheet", async () => {
    const app = await TestApp.create({ [F]: `import { StyleSheet, Text, View } from "react-native";\n\nexport default function A() {\n  return (\n    <View style={styles.page}>\n      <Text style={styles.title}>One</Text>\n    </View>\n  );\n}\n\nconst styles = StyleSheet.create({\n  page: { padding: 16 },\n  title: { fontSize: 20 },\n});\n` })
    app.edit(F, "Text", { type: "wrap", direction: "row" })
    expect(app.read(F)).toMatch(/<View style=\{styles\.pageRow\}>/)
  })

  describe("wrapping without changing the look", () => {
    const UI = `import { Pressable, Text, View } from "react-native";\nexport const Button = ({ label }: { label: string }) => <Pressable style={{ padding: 12, backgroundColor: "#eee" }}><Text>{label}</Text></Pressable>;\nexport const Pill = ({ label }: { label: string }) => <View style={{ alignSelf: "flex-start", padding: 4 }}><Text>{label}</Text></View>;\nexport const Fab = () => <View style={{ position: "absolute", right: 16, bottom: 16 }} />;\nexport const Row = ({ children }: { children: React.ReactNode }) => <View style={{ flexDirection: "row" }}>{children}</View>;\n`

    /** What an element inside a parent becomes, without its spacing. */
    const wrapped = async (code: string, direction: "row" | "column", parent = "<View>", tag = "Pressable"): Promise<string> => {
      const page = `import { Pressable, ScrollView, Text, View } from "react-native";\nimport { Button, Fab, Pill, Row } from "../ui";\n\nexport default function A({ on }) {\n  return (\n    ${parent}\n      ${code}\n    </${/\w+/.exec(parent)![0]}>\n  );\n}\n`
      const app = await TestApp.create({ "ui.tsx": UI, [F]: page })
      app.edit(F, tag, { type: "wrap", direction })
      const text = app.read(F).split("return (")[1]!.split(");\n}")[0]!.trim().split("\n").slice(1, -1).map((line) => line.trim()).join("")
      app.expectUndone({ [F]: page })
      return text
    }

    it("lets a full-width button fill the row, whether it takes a style or not", async () => {
      const button = `<Pressable style={{ padding: 12 }} />`
      expect(await wrapped(button, "column")).toBe(`<View>${button}</View>`)
      expect(await wrapped(button, "row")).toBe(`<View style={{ flexDirection: "row" }}><Pressable style={{ padding: 12, flex: 1 }} /></View>`)
      expect(await wrapped(`<Button label="Save" />`, "row", "<View>", "Button")).toBe(`<View style={{ flexDirection: "row" }}><View style={{ flex: 1 }}><Button label="Save" /></View></View>`)
      // In a row it was as tall as the row
      expect(await wrapped(button, "column", `<View style={{ flexDirection: "row" }}>`)).toBe(`<View><Pressable style={{ padding: 12, flex: 1 }} /></View>`)
      expect(await wrapped(button, "column", "<Row>")).toBe(`<View><Pressable style={{ padding: 12, flex: 1 }} /></View>`)
      expect(await wrapped(button, "row", "<ScrollView horizontal>")).toBe(`<View style={{ flexDirection: "row" }}>${button}</View>`)
    })

    it("leaves what was only as big as its content alone", async () => {
      expect(await wrapped(`<Pressable style={{ width: 40 }} />`, "row")).toBe(`<View style={{ flexDirection: "row" }}><Pressable style={{ width: 40 }} /></View>`)
      expect(await wrapped(`<Pressable />`, "row", `<View style={{ alignItems: "center" }}>`)).toBe(`<View style={{ flexDirection: "row" }}><Pressable /></View>`)
      expect(await wrapped(`<Pill label="New" />`, "row", "<View>", "Pill")).toBe(`<View style={{ flexDirection: "row", alignSelf: "flex-start" }}><Pill label="New" /></View>`)
      // Words don't get wider, but still have to end up on two lines when they need to
      expect(await wrapped(`<Text>Hello</Text>`, "row", "<View>", "Text")).toBe(`<View style={{ flexDirection: "row" }}><Text style={{ flexShrink: 1 }}>Hello</Text></View>`)
    })

    it("hands the element's place among its neighbours to the new View", async () => {
      expect(await wrapped(`<Pressable style={{ flex: 1 }} />`, "column")).toBe(`<View style={{ flex: 1 }}><Pressable style={{ flex: 1 }} /></View>`)
      expect(await wrapped(`<Pressable style={{ width: "50%" }} />`, "column", `<View style={{ flexDirection: "row" }}>`)).toBe(`<View style={{ width: "50%" }}><Pressable style={{ width: "100%", flex: 1 }} /></View>`)
      expect(await wrapped(`<Pressable style={{ position: "absolute", top: 8, right: 8, padding: 4 }} />`, "column")).toBe(`<View style={{ position: "absolute", top: 8, right: 8 }}><Pressable style={{ padding: 4 }} /></View>`)
      // Nor does the View catch touches meant for what is under it
      expect(await wrapped(`<Pressable pointerEvents="none" style={{ position: "absolute", top: 0, bottom: 0 }} />`, "row")).toBe(`<View style={{ flexDirection: "row", position: "absolute", top: 0, bottom: 0 }} pointerEvents="box-none"><Pressable pointerEvents="none" /></View>`)
      await expect(wrapped(`<Fab />`, "row", "<View>", "Fab")).rejects.toThrow(/decides for itself where it sits/)
      await expect(wrapped(`<Pressable style={{ alignSelf: on ? "center" : "auto" }} />`, "row")).rejects.toThrow(/depends on something/)
    })
  })

  it("wraps the element a component returns", async () => {
    const app = await TestApp.create(BADGE)
    app.edit("components/badge.tsx", "Text", { type: "wrap", direction: "column" })
    expect(app.read("components/badge.tsx")).toContain(`import { Text, View } from "react-native";`)
    expect(app.read("components/badge.tsx")).toMatch(/<View>\s*<Text>\{label\}<\/Text>\s*<\/View>/)
  })

  it("adds elements with their imports, into empty parents too", async () => {
    const app = await TestApp.create({ [F]: `import { View } from "react-native";\n\nexport default function A() {\n  return (\n    <View>\n      <View />\n    </View>\n  );\n}\n` })
    const inside = app.engine.apply({ type: "insert", parent: app.ref(F, "View", 1), at: 0, what: "text" })
    expect(app.read(F)).toContain(`import { Text, View } from "react-native";`)
    expect(app.engine.element(inside.ref!).tag).toBe("Text")
    for (const what of ["view", "image", "button"] as const) app.engine.apply({ type: "insert", parent: app.ref(F, "View"), at: 1, what })
    expect(app.look(F, "View").children).toHaveLength(4)
  })
})

describe("moving", () => {
  it("reorders children, carrying the comment above", async () => {
    const app = await TestApp.create({ ...BADGE, [F]: LIST })
    const { ref } = app.edit(F, "Text", { type: "move", parent: app.ref(F, "View"), at: 1 })
    expect(app.read(F)).toContain(`    <View>\n      <Badge label="new" />\n      {/* The greeting */}\n      <Text>One</Text>\n      <View>`)
    expect(app.engine.element(ref!).text?.value).toBe("One")
  })

  it("keeps the empty lines between children that have them", async () => {
    const page = (...children: string[]) => `import { Text, View } from "react-native";\n\nexport default function A() {\n  return (\n    <View>\n${children.map((child) => `      ${child}\n`).join("\n")}    </View>\n  );\n}\n`
    const [one, two, three] = ["<Text>One</Text>", "<Text>Two</Text>", "<Text>Three</Text>"] as const
    const app = await TestApp.create({ [F]: page(one, two, three) })
    app.edit(F, "Text", { type: "move", parent: app.ref(F, "View"), at: 1 }, 2)
    expect(app.read(F)).toBe(page(one, three, two))
    app.edit(F, "Text", { type: "move", parent: app.ref(F, "View"), at: 2 })
    expect(app.read(F)).toBe(page(three, two, one))
    app.engine.apply({ type: "insert", parent: app.ref(F, "View"), at: 3, what: "text" })
    expect(app.read(F)).toBe(page(three, two, one, "<Text>New text</Text>"))
  })

  it("moves into another element and fixes the indentation", async () => {
    const app = await TestApp.create({ ...BADGE, [F]: LIST })
    app.edit(F, "Badge", { type: "move", parent: app.ref(F, "View", 1), at: 1 })
    expect(app.read(F)).toContain(`      <View>\n        <Text>Inner</Text>\n        <Badge label="new" />\n      </View>\n`)
    app.expectUndone({ [F]: LIST })
  })

  it("moves to another file with its imports and styles", async () => {
    const files = {
      "app/a.tsx": `import { StyleSheet, Text, View } from "react-native";\nimport { Badge } from "../components/badge";\n\nexport default function A() {\n  return (\n    <View>\n      <View style={styles.box}>\n        <Badge label="x" />\n      </View>\n      <Text>stay</Text>\n    </View>\n  );\n}\n\nconst styles = StyleSheet.create({\n  box: { padding: 4 },\n});\n`,
      "app/b/index.tsx": `import { View } from "react-native";\n\nexport default function B() {\n  return (\n    <View>\n      <View />\n    </View>\n  );\n}\n`,
      ...BADGE,
    }
    const app = await TestApp.create(files)
    const { ref, change } = app.edit("app/a.tsx", "View", { type: "move", parent: app.ref("app/b/index.tsx", "View"), at: 0 }, 1)
    expect(change.files.map((file) => file.file).sort()).toEqual(["app/a.tsx", "app/b/index.tsx"])
    expect(ref?.file).toBe("app/b/index.tsx")
    const moved = app.read("app/b/index.tsx")
    expect(moved).toMatch(/import \{ Badge \} from "(@\/components\/badge|\.\.\/\.\.\/components\/badge)"/)
    expect(app.style("app/b/index.tsx", "View", "padding", 1)).toMatchObject({ value: 4 })
    expect(app.read("app/a.tsx")).not.toContain("Badge")
    app.expectUndone(files)
  })

  it("won't take an element away from names it needs", async () => {
    const app = await TestApp.create({ "app/a.tsx": `import { Text, View } from "react-native";\nexport default function A() {\n  const name = compute();\n  return <View><Text>{name}</Text><View /></View>;\n}\n`, "app/b.tsx": screen(`<View />`) })
    expect(() => app.edit("app/a.tsx", "Text", { type: "move", parent: app.ref("app/b.tsx", "View"), at: 0 })).toThrow(/only exists in/)
    expect(() => app.edit("app/a.tsx", "View", { type: "move", parent: app.ref("app/a.tsx", "View", 1), at: 0 })).toThrow(/inside itself|outermost/)
  })
})

describe("text and props", () => {
  it("changes text in place, escaping what JSX needs", async () => {
    const app = await TestApp.create({ [F]: screen(`<Text>Hello there</Text>`) })
    app.edit(F, "Text", { type: "text", value: "Fish & {chips} <3" })
    expect(app.look(F, "Text").text).toMatchObject({ value: "Fish & {chips} <3", editable: true })
    app.edit(F, "Text", { type: "text", value: "Plain" })
    expect(app.read(F)).toContain("<Text>Plain</Text>")
  })

  it("keeps computed parts, and refuses to lose them", async () => {
    const app = await TestApp.create({ [F]: `import { Text } from "react-native";\nexport default ({ count }) => <Text>{count} sets today</Text>;\n` })
    expect(app.look(F, "Text").text).toMatchObject({ value: "{count} sets today" })
    app.edit(F, "Text", { type: "text", value: "Did {count} sets" })
    expect(app.read(F)).toContain("<Text>Did {count} sets</Text>")
    expect(() => app.edit(F, "Text", { type: "text", value: "Did sets" })).toThrow(/has to stay/)
  })

  it("sets props of each kind and removes them", async () => {
    const app = await TestApp.create({ [F]: screen(`<Text numberOfLines={2} selectable>a</Text>`) })
    app.edit(F, "Text", { type: "prop", name: "numberOfLines", value: 3 })
    app.edit(F, "Text", { type: "prop", name: "selectable", value: false })
    app.edit(F, "Text", { type: "prop", name: "testID", value: `a "b"` })
    expect(app.read(F)).toMatch(/numberOfLines=\{3\} selectable=\{false\} testID=(\{'a "b"'\}|\{"a \\"b\\""\}|'a "b"')/)
    app.edit(F, "Text", { type: "prop", name: "testID", value: null })
    expect(app.read(F)).toContain("<Text numberOfLines={3} selectable={false}>a</Text>")
  })
})
