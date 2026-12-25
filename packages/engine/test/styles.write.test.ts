import { describe, expect, it } from "vitest"
import { screen, TestApp } from "./support/app.ts"

const F = "app/index.tsx"

describe("inline styles", () => {
  it("changes only the value", async () => {
    const before = screen(`<View style={{ flex: 1, padding: 16 }}>\n  <Text>Hi</Text>\n</View>`)
    const app = await TestApp.create({ [F]: before })
    const { change } = app.restyle(F, "View", { padding: 20 })
    expect(app.read(F)).toBe(before.replace("padding: 16", "padding: 20"))
    expect(change.summary).toBe("View padding 16 → 20")
    expect(change.files).toEqual([{ file: F, added: 1, removed: 1 }])
    app.expectUndone({ [F]: before })
  })

  it("adds a property on the same line", async () => {
    const app = await TestApp.create({ [F]: screen(`<View style={{ flex: 1 }} />`) })
    app.restyle(F, "View", { backgroundColor: "#FF0000" })
    expect(app.read(F)).toContain(`<View style={{ flex: 1, backgroundColor: "#FF0000" }} />`)
  })

  it("adds a property on its own line, keeping the trailing comma style and notes", async () => {
    const app = await TestApp.create({ [F]: screen(`<View\n  style={{\n    flex: 1,\n    padding: 8, // roomy\n  }}\n/>`) })
    app.restyle(F, "View", { margin: 4 })
    expect(app.read(F)).toContain(`        padding: 8, // roomy\n        margin: 4,\n      }}`)
  })

  it("adds a comma when the list had none", async () => {
    const app = await TestApp.create({ [F]: screen(`<View\n  style={{\n    flex: 1\n  }}\n/>`) })
    app.restyle(F, "View", { margin: 4 })
    expect(app.read(F)).toContain(`        flex: 1,\n        margin: 4\n      }}`)
  })

  it("uses the file's quotes and line endings", async () => {
    const before = screen(`<View style={{\n  flex: 1,\n}} />`).replaceAll('"', "'").replaceAll("\n", "\r\n")
    const app = await TestApp.create({ [F]: before })
    app.restyle(F, "View", { backgroundColor: "red" })
    expect(app.read(F)).toContain(`flex: 1,\r\n      backgroundColor: 'red',\r\n    }} />`)
    expect(app.read(F).replaceAll("\r\n", "")).not.toContain("\n")
    app.expectUndone({ [F]: before })
  })

  it("creates a style where there was none, and removes it again", async () => {
    const before = screen(`<View>\n  <Text>Hi</Text>\n</View>`)
    const app = await TestApp.create({ [F]: before })
    app.restyle(F, "View", { padding: 12 })
    expect(app.read(F)).toContain(`<View style={{ padding: 12 }}>`)
    app.restyle(F, "View", { padding: null })
    expect(app.read(F)).toBe(before)
  })

  it("writes negative numbers, percentages and awkward strings", async () => {
    const app = await TestApp.create({ [F]: screen(`<View style={{ top: 1 }} />`) })
    app.restyle(F, "View", { top: -8, width: "50%", fontFamily: `It's "x"` })
    expect(app.read(F)).toContain(`{{ top: -8, width: "50%", fontFamily: "It's \\"x\\"" }}`)
  })

  it("lets a shorthand replace the sides it covers", async () => {
    const app = await TestApp.create({ [F]: screen(`<View style={{ padding: 4, paddingLeft: 9, flex: 1 }} />`) })
    app.restyle(F, "View", { padding: 20 })
    expect(app.read(F)).toContain(`{{ padding: 20, flex: 1 }}`)
  })

  it("changes one side of a condition and leaves the other", async () => {
    const app = await TestApp.create({ [F]: `import { View } from "react-native";\nexport default function A({ on }) {\n  return <View style={{ opacity: on ? 1 : 0.5 }} />;\n}\n` })
    const entries = app.look(F, "View").styles
    expect(entries.map((entry) => [entry.value, entry.when])).toEqual([[1, "on"], [0.5, "!on"]])
    expect(() => app.restyle(F, "View", { opacity: 0.3 })).toThrow(/depends on a condition/)
    app.restyle(F, "View", { opacity: 0.3 }, { when: "!on" })
    expect(app.read(F)).toContain("opacity: on ? 1 : 0.3")
  })

  it("refuses values that are worked out at runtime, and says why", async () => {
    const before = `import { View } from "react-native";\nimport { useSafeAreaInsets } from "react-native-safe-area-context";\nexport default function A() {\n  const insets = useSafeAreaInsets();\n  return <View style={{ paddingTop: insets.top + 8 }} />;\n}\n`
    const app = await TestApp.create({ [F]: before })
    expect(app.style(F, "View", "paddingTop")).toMatchObject({ editable: false, value: null, reason: expect.stringContaining("safe area") })
    expect(() => app.restyle(F, "View", { paddingTop: 10 })).toThrow(/can't be changed here/)
    expect(app.read(F)).toBe(before)
    expect(app.engine.list()).toEqual([])
  })
})

const SHEET = screen(`<View style={styles.card}>
  <View style={styles.card} />
  <Text style={[styles.title, { color: "red" }]}>Hi</Text>
  <View />
</View>`, `
const styles = StyleSheet.create({
  card: {
    padding: 16,
    borderRadius: 8,
  },
  title: { fontSize: 20 },
});
`)

describe("style sheets", () => {
  it("knows how many elements share a style", async () => {
    const app = await TestApp.create({ [F]: SHEET })
    expect(app.style(F, "View", "padding")).toMatchObject({ value: 16, origin: "sheet", sheet: "styles.card", sharedBy: 2, editable: true })
    expect(app.style(F, "Text", "fontSize")).toMatchObject({ sharedBy: 1, sheet: "styles.title" })
  })

  it("changes a shared style everywhere", async () => {
    const app = await TestApp.create({ [F]: SHEET })
    const { change } = app.restyle(F, "View", { padding: 24 }, { scope: "shared" })
    expect(app.read(F)).toBe(SHEET.replace("padding: 16", "padding: 24"))
    expect(change.summary).toBe("styles.card (2 places) padding 16 → 24")
  })

  it("overrides a shared style for one element, then reuses the override", async () => {
    const app = await TestApp.create({ [F]: SHEET })
    app.restyle(F, "View", { padding: 24 }, { nth: 1 })
    expect(app.read(F)).toBe(SHEET.replace("<View style={styles.card} />", "<View style={[styles.card, { padding: 24 }]} />"))
    app.restyle(F, "View", { borderRadius: 2 }, { nth: 1 })
    expect(app.read(F)).toContain("[styles.card, { padding: 24, borderRadius: 2 }]")
    expect(app.style(F, "View", "padding")?.sharedBy).toBe(1)
    app.expectUndone({ [F]: SHEET })
  })

  it("edits a style only one element uses in place", async () => {
    const app = await TestApp.create({ [F]: SHEET })
    app.restyle(F, "Text", { fontSize: 24 })
    expect(app.read(F)).toBe(SHEET.replace("fontSize: 20", "fontSize: 24"))
  })

  it("keeps a passed-in style last, so callers still win", async () => {
    const app = await TestApp.create({ [F]: `import { StyleSheet, View } from "react-native";\nexport function Card({ style }) {\n  return <View style={[styles.card, style]}><View style={styles.card} /></View>;\n}\nconst styles = StyleSheet.create({ card: { padding: 16 } });\n` })
    app.restyle(F, "View", { padding: 20 })
    expect(app.read(F)).toContain("style={[styles.card, { padding: 20 }, style]}")
    expect(app.look(F, "View").styleNotes).toEqual([expect.stringContaining("`style`")])
  })

  it("gives an unstyled element an entry in the sheet", async () => {
    const app = await TestApp.create({ [F]: SHEET })
    app.restyle(F, "View", { height: 10 }, { nth: 2 })
    expect(app.read(F)).toContain("<View style={styles.cardView} />")
    expect(app.read(F)).toContain("  title: { fontSize: 20 },\n  cardView: {\n    height: 10,\n  },\n});")
    app.expectUndone({ [F]: SHEET })
  })

  it("uses an entry the sheet already has instead of adding the same one again", async () => {
    const sheet = `\nconst GAP = 8;\nconst styles = StyleSheet.create({\n  row: { flexDirection: 'row' },\n  spaced: {\n    gap: GAP,\n    flexDirection: "row",\n  },\n  title: { fontSize: 20 },\n});\n`
    const page = screen(`<View>\n  <Text style={styles.title}>One</Text>\n  <Text>Two</Text>\n</View>`, sheet)
    const app = await TestApp.create({ [F]: page })
    app.restyle(F, "Text", { fontSize: 20 }, { nth: 1 })
    expect(app.read(F)).toContain("<Text style={styles.title}>Two</Text>")
    app.edit(F, "Text", { type: "wrap", direction: "row" })
    expect(app.read(F)).toContain("<View style={styles.row}>")
    expect(app.read(F).split("const styles")[1]).toBe(sheet.split("const styles")[1])
    app.engine.undo()
    app.engine.undo()

    // Not when it only looks alike: this one has more in it, and the other's gap is worked out
    app.restyle(F, "Text", { flexDirection: "row", gap: 8 }, { nth: 1 })
    expect(app.read(F)).toMatch(/text: \{\s+flexDirection: "row",\s+gap: 8,?\s+\}/)
    app.expectUndone({ [F]: page })
  })

  it("refuses to take a shared style away from one element", async () => {
    const app = await TestApp.create({ [F]: SHEET })
    expect(() => app.restyle(F, "View", { padding: null })).toThrow(/2 elements share/)
    app.restyle(F, "View", { padding: null }, { scope: "shared" })
    expect(app.read(F)).toBe(SHEET.replace("    padding: 16,\n", ""))
  })

  it("reads styles shared from another file, lookups, functions and animations", async () => {
    const app = await TestApp.create({
      "lib/shared.ts": `import { StyleSheet } from "react-native";\nexport const shared = StyleSheet.create({ row: { gap: 8 } });\nexport const box = (n: number) => ({ width: n, margin: 3 });\n`,
      [F]: `import { View } from "react-native";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { box, shared } from "@/lib/shared";
const TONES = { calm: { opacity: 0.5 }, loud: { opacity: 1 } };
export default function A({ tone }) {
  const fade = useAnimatedStyle(() => ({ opacity: 0.2 }));
  return (
    <View style={shared.row}>
      <View style={TONES[tone]} />
      <View style={box(40)} />
      <Animated.View style={[{ flex: 1 }, fade]} />
    </View>
  );
}
`,
    })
    expect(app.style(F, "View", "gap")).toMatchObject({ value: 8, sheet: "shared.row", editable: true })
    expect(app.look(F, "View", 1).styles.map((entry) => [entry.when, entry.value])).toEqual([['tone === "calm"', 0.5], ['tone === "loud"', 1]])
    expect(app.style(F, "View", "width", 2)).toMatchObject({ value: 40, editable: false })
    expect(app.style(F, "View", "margin", 2)).toMatchObject({ value: 3, editable: true })
    expect(app.style(F, "Animated.View", "opacity")).toMatchObject({ editable: false, reason: expect.stringContaining("animated") })
    app.restyle(F, "View", { gap: 12 }, { scope: "shared" })
    expect(app.read("lib/shared.ts")).toContain("row: { gap: 12 }")
  })

  it("overrides what a spread brings in, after the spread", async () => {
    const app = await TestApp.create({
      "constants/theme.ts": `export const typography = { body: { fontSize: 14, lineHeight: 20 } };\n`,
      [F]: screen(`<Text style={styles.a}>x</Text>`, `import { typography } from "@/constants/theme";\nconst styles = StyleSheet.create({\n  a: {\n    ...typography.body,\n    color: "red",\n  },\n});\n`),
    })
    expect(app.style(F, "Text", "fontSize")).toMatchObject({ value: 14, token: "typography.body.fontSize", raw: "...typography.body", sheet: "styles.a" })
    app.restyle(F, "Text", { fontSize: 18 })
    expect(app.read(F)).toContain(`    ...typography.body,\n    color: "red",\n    fontSize: 18,\n`)
    expect(app.read("constants/theme.ts")).toContain("fontSize: 14")
  })
})

describe("clearing what isn't set", () => {
  it("is fine as part of another change, and nothing to report by itself", async () => {
    const page = screen(`<View style={{ padding: 16 }} />`)
    const app = await TestApp.create({ "app/index.tsx": page })
    app.restyle("app/index.tsx", "View", { width: null, alignSelf: "flex-start" })
    expect(app.read("app/index.tsx")).toBe(page.replace("16 }", `16, alignSelf: "flex-start" }`))
    expect(() => app.restyle("app/index.tsx", "View", { opacity: null })).toThrow(/already/)
  })
})
