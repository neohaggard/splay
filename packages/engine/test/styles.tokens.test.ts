import { describe, expect, it } from "vitest"
import { screen, TestApp } from "./support/app.ts"

const F = "app/index.tsx"
const THEME = `export const colors = { ink: "#111111", paper: "#FFFFFF", brand: "#FF5B2E" } as const;
export const spacing = { "2xs": 2, sm: 8, md: 12, lg: 16 } as const;
export const radii = { md: 12 };
`

describe("tokens in style objects", () => {
  it("writes a picked token, importing its theme the way other files do", async () => {
    const app = await TestApp.create({
      "constants/theme.ts": THEME,
      "app/other.tsx": `import { colors } from "@/constants/theme";\nimport { View } from "react-native";\nexport default () => <View style={{ backgroundColor: colors.paper }} />;\n`,
      [F]: screen(`<View style={{ padding: 16 }} />`),
    })
    app.restyle(F, "View", { padding: { token: "spacing.md" } })
    expect(app.read(F)).toContain(`import { StyleSheet, Text, View } from "react-native";\nimport { spacing } from "@/constants/theme";\n`)
    expect(app.read(F)).toContain("padding: spacing.md")
    app.restyle(F, "View", { backgroundColor: { token: "colors.brand" }, margin: { token: "spacing.2xs" } })
    expect(app.read(F)).toContain(`import { colors, spacing } from "@/constants/theme";`)
    expect(app.read(F)).toContain(`{{ padding: spacing.md, backgroundColor: colors.brand, margin: spacing["2xs"] }}`)
    expect(app.style(F, "View", "margin")).toMatchObject({ token: "spacing.2xs", value: 2 })
  })

  it("keeps a token a token when another one has the typed value", async () => {
    const app = await TestApp.create({ "constants/theme.ts": THEME, [F]: screen(`<View style={{ padding: spacing.md }} />`).replace("\n\n", `\nimport { spacing } from "@/constants/theme";\n\n`) })
    const { change, offers } = app.restyle(F, "View", { padding: 16 })
    expect(app.read(F)).toContain("padding: spacing.lg")
    expect(change.summary).toBe("View padding spacing.md → 16")
    expect(offers).toBeUndefined()
    app.restyle(F, "View", { padding: 17 })
    expect(app.read(F)).toContain("padding: 17")
  })

  it("offers a token with exactly the typed value, without using it", async () => {
    const app = await TestApp.create({ "constants/theme.ts": THEME, [F]: screen(`<View style={{ padding: 10, borderRadius: 1 }} />`) })
    const { offers } = app.restyle(F, "View", { padding: 12, borderRadius: 12, backgroundColor: "#ff5b2e" })
    expect(app.read(F)).toContain(`{{ padding: 12, borderRadius: 12, backgroundColor: "#ff5b2e" }}`)
    expect(offers).toEqual([{ prop: "padding", token: "spacing.md" }, { prop: "borderRadius", token: "radii.md" }, { prop: "backgroundColor", token: "colors.brand" }])
  })

  it("does not write a token that isn't there", async () => {
    const app = await TestApp.create({ [F]: screen(`<View style={{ padding: 10 }} />`) })
    expect(() => app.restyle(F, "View", { padding: { token: "spacing.md" } })).toThrow(/no token called/)
  })
})

const HOOKED = {
  "theme/colors.ts": `export const colors = {\n  light: { text: '#111111', card: '#F0F0F0' },\n  dark: { text: '#EEEEEE', card: '#222222' },\n} as const;\n`,
  "theme/index.ts": `import { useColorScheme } from 'react-native';\nimport { colors } from './colors';\nexport { space } from './space';\nexport function useTheme() {\n  const mode = useColorScheme() === 'dark' ? 'dark' : 'light';\n  return { mode, colors: colors[mode] };\n}\n`,
  "theme/space.ts": `export const space = { sm: 8, md: 12 } as const;\n`,
  "components/row.tsx": `import { Text } from 'react-native';\nimport { useTheme } from '@/theme';\nexport function Row() {\n  const { colors } = useTheme();\n  return <Text style={{ color: colors.text }}>Row</Text>;\n}\n`,
}

describe("themes with light and dark", () => {
  it("reads one token with two values, reached through a hook", async () => {
    const app = await TestApp.create(HOOKED)
    const tokens = app.engine.project().tokens
    expect(tokens.find((token) => token.name === "colors.text")).toMatchObject({ value: "#111111", dark: "#EEEEEE", group: "color", uses: 1 })
    expect(app.style("components/row.tsx", "Text", "color")).toMatchObject({ token: "colors.text", value: "#111111", editable: true })
  })

  it("uses the hook that is already in the component", async () => {
    const app = await TestApp.create(HOOKED)
    app.restyle("components/row.tsx", "Text", { backgroundColor: { token: "colors.card" } })
    expect(app.read("components/row.tsx")).toContain("{{ color: colors.text, backgroundColor: colors.card }}")
  })

  it("brings the hook into a component that needs it", async () => {
    const before = `import { View } from 'react-native';\n\nexport function Card() {\n  const wide = true;\n  return <View style={{ flex: 1 }} />;\n}\n`
    const app = await TestApp.create({ ...HOOKED, "components/card.tsx": before })
    app.restyle("components/card.tsx", "View", { backgroundColor: { token: "colors.card" } })
    expect(app.read("components/card.tsx")).toBe(`import { View } from 'react-native';\nimport { useTheme } from '@/theme';\n\nexport function Card() {\n  const { colors } = useTheme();\n  const wide = true;\n  return <View style={{ flex: 1, backgroundColor: colors.card }} />;\n}\n`)
    app.expectUndone({ "components/card.tsx": before })
  })

  it("moves a style onto the element when a sheet can't follow the theme", async () => {
    const app = await TestApp.create({ ...HOOKED, "components/card.tsx": `import { StyleSheet, View } from 'react-native';\n\nexport function Card() {\n  return <View style={styles.card} />;\n}\n\nconst styles = StyleSheet.create({\n  card: {\n    flex: 1,\n    backgroundColor: 'white',\n  },\n});\n` })
    app.restyle("components/card.tsx", "View", { backgroundColor: { token: "colors.card" } })
    expect(app.read("components/card.tsx")).toContain("<View style={[styles.card, { backgroundColor: colors.card }]} />")
    expect(app.read("components/card.tsx")).toContain("  card: {\n    flex: 1,\n  },\n")
  })

  it("changes each half of a token", async () => {
    const app = await TestApp.create(HOOKED)
    app.engine.apply({ type: "token", name: "colors.text", value: "#333333", mode: "dark" })
    app.engine.apply({ type: "token", name: "space.md", value: 14 })
    expect(app.read("theme/colors.ts")).toBe(HOOKED["theme/colors.ts"].replace("#EEEEEE", "#333333"))
    expect(app.read("theme/space.ts")).toContain("md: 14")
    expect(() => app.engine.apply({ type: "token", name: "space.md", value: 3, mode: "dark" })).toThrow(/same value in light and dark/)
    expect(() => app.engine.apply({ type: "token", name: "colors.text", value: "nope" })).toThrow(/isn't a colour/)
    app.expectUndone({ "theme/colors.ts": HOOKED["theme/colors.ts"] })
  })
})

describe("usage", () => {
  it("lists exactly as many places as the counts say", async () => {
    const app = await TestApp.create({
      "constants/theme.ts": THEME,
      [F]: `import { StyleSheet, Text, View } from "react-native";\nimport { colors, spacing } from "@/constants/theme";\nexport default function A({ icon: Icon }) {\n  return (\n    <View style={styles.a}>\n      <View style={[styles.a, { gap: 1 }]} />\n      <View style={[styles.a, { padding: 0 }]} />\n      <Icon color={colors.ink} />\n      <Text style={{ color: colors.ink }}>x</Text>\n    </View>\n  );\n}\nconst styles = StyleSheet.create({ a: { padding: spacing.md } });\n`,
    })
    const tokens = new Map(app.engine.project().tokens.map((token) => [token.name, token.uses]))
    // The third View overrides the padding, so changing it wouldn't reach that element
    expect(tokens.get("spacing.md")).toBe(2)
    expect(app.engine.uses({ token: "spacing.md" }).uses).toHaveLength(2)
    expect(app.engine.uses({ token: "colors.ink" }).uses.map((use) => use.prop).sort()).toEqual(["color", "color"])
    expect(app.style(F, "View", "padding")?.sharedBy).toBe(2)
    expect(app.engine.uses({ ref: app.ref(F, "View"), prop: "padding" }).uses.map((use) => use.ref.index)).toEqual([0, 1])
  })
})
