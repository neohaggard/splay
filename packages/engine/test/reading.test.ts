import { describe, expect, it } from "vitest"
import { screen, TestApp } from "./support/app.ts"

const F = "app/index.tsx"
const PAGE = screen(`<View />`)

describe("screens", () => {
  it("reads tabs, stacks, modals and sheets with friendly names", async () => {
    const app = await TestApp.create({
      "app.json": `{ "expo": { "name": "Club" } }`,
      "app/_layout.tsx": `import { Stack } from "expo-router";\nconst sheet = { presentation: "formSheet" } as const;\nexport default () => (\n  <Stack>\n    <Stack.Screen name="(tabs)" />\n    <Stack.Screen name="log" options={{ presentation: "modal", title: "Log a swim" }} />\n    <Stack.Screen name="filters" options={sheet} />\n  </Stack>\n);\n`,
      "app/(tabs)/_layout.tsx": `import { Tabs } from "expo-router";\nconst TABS = [{ name: "index", title: "Today" }, { name: "crew", title: "Crew" }];\nexport default () => <Tabs>{TABS.map((tab) => <Tabs.Screen key={tab.name} name={tab.name} options={{ title: tab.title }} />)}</Tabs>;\n`,
      "app/(tabs)/index.tsx": PAGE, "app/(tabs)/crew.tsx": PAGE, "app/log.tsx": PAGE, "app/filters.tsx": PAGE, "app/+not-found.tsx": PAGE, "app/data+api.ts": "export const GET = () => {}\n",
      "app/crew/[id].tsx": `import { useLocalSearchParams } from "expo-router";\nimport { findMember } from "@/data/members";\nexport default function SwimmerScreen() {\n  const { id } = useLocalSearchParams();\n  return findMember(id);\n}\n`,
      "data/members.ts": `const members = [{ id: "marg", name: "Marg" }, { id: "teo", name: "Teo" }];\nexport const findMember = (id: string) => members.find((member) => member.id === id);\n`,
    })
    const project = app.engine.project()
    expect(project).toMatchObject({ name: "Club", expoVersion: "58.0.0", styling: ["stylesheet"], isSample: false })
    expect(project.screens.map((item) => [item.id, item.title, item.presentation, item.section])).toEqual([
      ["/", "Today", "tab", "index"], ["/crew", "Crew", "tab", "crew"], ["/crew/[id]", "Swimmer", "stack", "crew"], ["/filters", "Filters", "sheet", "more"], ["/log", "Log a swim", "modal", "more"],
    ])
    // What is left over isn't a part of its own, so it has no colour
    expect(project.sections.map((section) => [section.name, section.hue])).toEqual([["Today", 0], ["Crew", 1], ["More", -1]])
    expect(project.screens[2]).toMatchObject({ params: [{ name: "id", example: "marg", guessed: false }], path: "/crew/marg" })
    expect(app.engine.screen("/crew/[id]", { id: "a b" }).path).toBe("/crew/a%20b")
  })

  it("sorts numbers in names as numbers, and gives every named part a colour", async () => {
    const pages = (names: string[]): Record<string, string> => Object.fromEntries(names.map((name) => [`app/${name}.tsx`, PAGE]))
    const app = await TestApp.create(pages(["Page1", "Page10", "Page2", ...["part10", "part2", "part1"].flatMap((part) => [`${part}/a`, `${part}/b`])]))
    const { screens, sections } = app.engine.project()
    expect(screens.filter((one) => one.section === "main").map((one) => one.id)).toEqual(["/Page1", "/Page2", "/Page10"])
    expect(sections.map((one) => [one.name, one.hue])).toEqual([["Main", 0], ["Part1", 1], ["Part2", 2], ["Part10", 3]])
  })

  it("never gives two screens the same name", async () => {
    const app = await TestApp.create({ "app/crew/index.tsx": PAGE, "app/crew/[id].tsx": `export default () => null;\n`, "app/food/edit.tsx": PAGE, "app/plan/edit.tsx": PAGE, "app/(a,b)/shared.tsx": PAGE, "app/settings/crew.tsx": PAGE })
    const titles = app.engine.project().screens.map((item) => item.title)
    expect(new Set(titles).size).toBe(titles.length)
    expect(titles).toContain("Crew detail")
  })

  it("finds the app inside a monorepo, and its shared packages", async () => {
    const app = await TestApp.create({
      "package.json": `{ "name": "root", "workspaces": ["apps/*", "packages/*"] }`,
      "apps/phone/package.json": `{ "name": "phone", "dependencies": { "expo": "58.0.0", "@club/ui": "workspace:*" } }`,
      "apps/phone/src/app/index.tsx": `import { Card } from "@club/ui";\nexport default () => <Card />;\n`,
      "packages/ui/package.json": `{ "name": "@club/ui", "main": "src/index.ts" }`,
      "packages/ui/src/index.ts": `export { Card } from "./card";\n`,
      "packages/ui/src/card.tsx": `import { View } from "react-native";\nexport function Card() {\n  return <View style={{ padding: 8 }} />;\n}\n`,
    })
    expect(app.engine.root).toMatch(/apps\/phone$/)
    expect(app.look("src/app/index.tsx", "Card").component).toEqual({ name: "Card", file: "../../packages/ui/src/card.tsx", uses: 1 })
    app.restyle("../../packages/ui/src/card.tsx", "View", { padding: 12 })
    expect(app.read("../../packages/ui/src/card.tsx")).toContain("padding: 12")
  })

  it("maps links written every usual way", async () => {
    const app = await TestApp.create({
      [F]: `import { Link, router } from "expo-router";\nimport { Row } from "@/components";\nexport default function Home({ on, id }) {\n  const open = () => router.push(on ? "/one" : { pathname: "/two/[id]", params: { id } });\n  return (\n    <Row onPress={open}>\n      <Link href={\`/three/\${id}?from=home\`} />\n      <Link href="https://expo.dev" />\n    </Row>\n  );\n}\n`,
      "app/one.tsx": `import { Redirect } from "expo-router";\nexport default () => <Redirect href="/" />;\n`, "app/two/[id].tsx": PAGE, "app/three/[slug].tsx": PAGE, "app/three/new.tsx": PAGE,
      "app/four.tsx": `import { useRouter } from "expo-router";\nexport default function Four() {\n  const nav = useRouter();\n  const back = () => (nav.canGoBack() ? nav.back() : nav.replace("/"));\n  return <Button onPress={back} href="./three/new" />;\n}\n`,
      "components/index.ts": `export * from "./row";\n`,
      "components/row.tsx": `import { Link } from "expo-router";\nexport const Row = () => <Link href="/four" />;\n`,
    })
    const links = app.engine.project().links
    expect(links.map((link) => `${link.from} ${link.to}`).sort()).toEqual(["/ /four", "/ /one", "/ /three/[slug]", "/ /two/[id]", "/four /three/new", "/one /"])
    expect(app.engine.element(links.find((link) => link.to === "/one")!.ref!).tag).toBe("Row")
  })
})

describe("elements", () => {
  const CODE = `import { Text, View } from "react-native";\nexport function Card({ title, onPress }) {\n  return (\n    <View\n      accessible\n      hitSlop={8}\n      onLayout={onPress}\n    >\n      {["a", "b"].map((name) => (\n        <Text key={name}>{name}</Text>\n      ))}\n      <Text>Hello</Text>\n    </View>\n  );\n}\n`

  it("describes an element: kind, place, props, text, family", async () => {
    const app = await TestApp.create({ [F]: CODE })
    const view = app.look(F, "View")
    expect(view).toMatchObject({ kind: "container", line: 4, column: 5, endLine: 13, styling: "none", repeated: false })
    expect(view.children).toHaveLength(2)
    expect(view.props.map((prop) => [prop.name, prop.value, prop.editable])).toEqual([["accessible", true, true], ["hitSlop", 8, true], ["onLayout", null, false]])
    expect(app.look(F, "Text")).toMatchObject({ kind: "text", repeated: true, parent: { index: 0 } })
    expect(app.look(F, "Text", 1).text).toMatchObject({ value: "Hello", editable: true })
  })

  it("doesn't take a name for words when it stands for elements", async () => {
    const app = await TestApp.create({ [F]: `import { Text, View } from "react-native";\nexport function Card({ on }) {\n  const body = on ? <Text>Yes</Text> : null;\n  const words = "Hello";\n  return <View><View>{body}</View><Text>{words}</Text></View>;\n}\n` })
    expect(app.look(F, "View", 1).text).toBeUndefined()
    expect(app.look(F, "Text", 1).text).toMatchObject({ value: "Hello" })
  })

  it("shows source with lines around it", async () => {
    const app = await TestApp.create({ [F]: CODE })
    expect(app.engine.source(app.ref(F, "Text", 1), 1)).toEqual({ code: "      ))}\n      <Text>Hello</Text>\n    </View>", startLine: 11, line: 12, endLine: 12 })
  })
})

describe("values behind names", () => {
  const LOOKS = `import { Pressable, View } from "react-native";\nexport function Button({ variant = "main", on }) {\n  const looks = { main: { ground: "#111111" }, soft: { ground: "#EEEEEE" } };\n  const { ground } = looks[variant];\n  const edge = on ? 2 : 1;\n  return (\n    <View style={{ borderWidth: edge }}>\n      <Pressable style={{ backgroundColor: ground, borderWidth: edge }} />\n    </View>\n  );\n}\n`

  it("offers each option of a lookup or a condition written further up", async () => {
    const app = await TestApp.create({ [F]: LOOKS })
    expect(app.look(F, "Pressable").styles.map((entry) => [entry.prop, entry.value, entry.when, entry.sharedBy])).toEqual([
      ["backgroundColor", "#111111", `variant === "main"`, 1], ["backgroundColor", "#EEEEEE", `variant === "soft"`, 1], ["borderWidth", 2, "on", 2], ["borderWidth", 1, "!on", 2],
    ])
    app.restyle(F, "Pressable", { backgroundColor: "#DDDDDD" }, { when: `variant === "soft"` })
    expect(app.read(F)).toBe(LOOKS.replace("#EEEEEE", "#DDDDDD"))
  })

  it("says so when other elements use the same name", async () => {
    const app = await TestApp.create({ [F]: LOOKS })
    expect(() => app.restyle(F, "Pressable", { borderWidth: 3 }, { when: "on" })).toThrow(/used in 2 places/)
    app.restyle(F, "Pressable", { borderWidth: 3 }, { when: "on", scope: "shared" })
    expect(app.read(F)).toContain("on ? 3 : 1")
  })
})

describe("things that aren't ordinary elements", () => {
  it("leaves drawings, navigators and providers alone", async () => {
    const app = await TestApp.create({ [F]: `import { Stack } from "expo-router";\nimport Svg, { Circle } from "react-native-svg";\nimport { View } from "react-native";\nexport default () => (\n  <View>\n    <Stack.Screen options={{ title: "Hi" }} />\n    <Svg>\n      <Circle r={4} />\n    </Svg>\n  </View>\n);\n` })
    expect(() => app.restyle(F, "Stack.Screen", { padding: 4 })).toThrow(/no look of its own/)
    expect(() => app.restyle(F, "Circle", { padding: 4 })).toThrow(/no look of its own/)
    expect(() => app.edit(F, "Circle", { type: "wrap", direction: "row" })).toThrow(/can't have a View around/)
    expect(() => app.engine.apply({ type: "insert", parent: app.ref(F, "Svg"), at: 0, what: "view" })).toThrow(/drawing/)
    app.edit(F, "Svg", { type: "wrap", direction: "column" })
    expect(app.read(F)).toContain("    <View>\n      <Svg>\n        <Circle r={4} />\n      </Svg>\n    </View>\n")
  })

  it("moves a list key to the wrapper", async () => {
    const app = await TestApp.create({ [F]: `import { Text, View } from "react-native";\nexport default ({ rows }) => (\n  <View>\n    {rows.map((row) => (\n      <Text\n        key={row}\n        selectable\n      >\n        {row}\n      </Text>\n    ))}\n  </View>\n);\n` })
    app.edit(F, "Text", { type: "wrap", direction: "column" })
    expect(app.read(F)).toContain("      <View key={row}>\n        <Text\n          selectable\n        >\n          {row}\n        </Text>\n      </View>\n")
  })
})
