import type { ElementInfo, ElementRef, Through } from "@splay/protocol"
import { formatId } from "@splay/protocol"
import { describe, expect, it } from "vitest"
import { TestApp } from "./support/app.ts"

// ---------- An app that passes everything around ---------- //

const BUTTON = `import { Pressable, StyleSheet, Text } from "react-native";

type Props = { label?: string; tone?: "solid" | "quiet"; size?: number; tint?: string; onPress?: () => void };

export function Button({ label = "Continue", size = 16, tint = "#111111" }: Props) {
  return (
    <Pressable style={styles.box}>
      <Text style={[styles.label, { fontSize: size, color: tint }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({ box: { padding: 12 }, label: { fontWeight: "600" } });
`

const PARTS = `import { Text, View } from "react-native";
import { Button } from "./Button";

export const Heading = ({ children, ...rest }) => <Text {...rest}>{children}</Text>;
export const Plain = (props) => <Text {...props} />;
export function Join({ title }: { title: string }) {
  return <View><Heading>{title}</Heading><Button label={title} /></View>;
}
export function Chip({ level }: { level: "Easy" | "Hard" }) {
  return <Text>{level}</Text>;
}
export function Card({ style, children }) {
  return <View style={[{ padding: 8 }, style]}>{children}</View>;
}
`

const DATA = `export const spots = [
  { id: "north", name: "North Point", depth: 12 },
  { id: "south", name: "South Reef", depth: 18 },
  { id: "bay", name: "The Bay", depth: 6 },
  { id: "bay-2", name: "The Bay", depth: 9 },
];

export const WELCOME = "Good morning";
`

const HOME = `import { FlatList, Text, View } from "react-native";
import { Button } from "../ui/Button";
import { Card, Chip, Heading, Join, Plain } from "../ui/parts";
import { spots, WELCOME } from "../data/spots";

export default function HomeScreen({ route }) {
  const open = route.open;
  const shallow = spots.filter((spot) => spot.depth < 10);
  return (
    <View>
      <Button label="I'm in" size={20} tint="#ff0000" />
      <Button />
      <Heading>Tides &amp; swell</Heading>
      <Plain>Plain words</Plain>
      <Join title="Come along" />
      <Text>{WELCOME}</Text>
      <Button label={open ? "Hide" : "Show"} />
      <Chip level="Easy" />
      <Card style={{ margin: 4 }}><Text>{\`\${spots.length} spots nearby\`}</Text></Card>
      {spots.map((spot) => (
        <Text key={spot.id}>{spot.name}</Text>
      ))}
      {shallow.map((spot) => (
        <Heading key={spot.id}>{spot.name}</Heading>
      ))}
      <FlatList data={spots} renderItem={({ item }) => <Button label={item.name} />} />
      <Button label={route.label ?? "Sign up"} />
    </View>
  );
}
`

const FILES = { "app/index.tsx": HOME, "ui/Button.tsx": BUTTON, "ui/parts.tsx": PARTS, "data/spots.ts": DATA }

/** An app with some files replaced. */
const open = (files: Record<string, string> = {}): Promise<TestApp> => TestApp.create({ ...FILES, ...files })

/** The chain of a live element, from the elements it is drawn through. */
function via(owners: (ElementRef | [ElementRef, number])[], more: Omit<Through, "owners"> = {}): Through {
  return { owners: owners.map((owner) => (Array.isArray(owner) ? { id: formatId(owner[0]), item: owner[1] } : { id: formatId(owner) })), ...more }
}

/** The label inside the nth Button of the home screen. */
function label(app: TestApp, nth: number, more: Omit<Through, "owners"> = {}, item?: number): { ref: ElementRef; through: Through; info: ElementInfo } {
  const button = app.ref("app/index.tsx", "Button", nth)
  const ref = app.ref("ui/Button.tsx", "Text")
  const through = via([item === undefined ? button : [button, item]], more)
  return { ref, through, info: app.engine.element(ref, through) }
}

// ---------- Text ---------- //

describe("text that comes from somewhere else", () => {
  it("follows a prop to the element that sets it", async () => {
    const app = await open()
    const { ref, through, info } = label(app, 0, { text: "I'm in" })
    expect(info.text).toMatchObject({ value: "I'm in", editable: true, from: { label: "Set where Home uses Button", file: "app/index.tsx", line: 11, shared: false, uses: 1, ref: app.ref("app/index.tsx", "Button") } })
    const done = app.engine.apply({ type: "text", ref, value: 'Say "hi"', through })
    expect(app.read("app/index.tsx")).toBe(HOME.replace(`label="I'm in"`, `label='Say "hi"'`))
    expect(done.ref).toMatchObject({ file: "ui/Button.tsx", index: ref.index })
    app.expectUndone(FILES)
  })

  it("keeps its answer for a component used many times when no chain is sent", async () => {
    const app = await open()
    const info = app.look("ui/Button.tsx", "Text")
    expect(info.text).toMatchObject({ editable: false, reason: "It comes in through `label`, and each of the 6 places that use this sets its own." })
  })

  it("needs no chain for a component used once", async () => {
    const app = await open()
    expect(app.look("ui/parts.tsx", "Text", 1).text).toMatchObject({ value: "Plain words", editable: true })
  })

  it("gives one element the prop it left out, leaving the default alone", async () => {
    const app = await open()
    const { ref, through, info } = label(app, 1)
    expect(info.text).toMatchObject({ value: "Continue", editable: true, from: { label: "Button's default label", file: "ui/Button.tsx", line: 5 } })
    app.engine.apply({ type: "text", ref, value: "Next", through })
    expect(app.read("app/index.tsx")).toBe(HOME.replace("<Button />", `<Button label="Next" />`))
    expect(app.read("ui/Button.tsx")).toBe(BUTTON)
  })

  it("follows children, spread props and several levels", async () => {
    const app = await open()
    const heading = app.ref("app/index.tsx", "Heading")
    const inside = app.ref("ui/parts.tsx", "Text", 0)
    expect(app.engine.element(inside, via([heading])).text).toMatchObject({ value: "Tides & swell", editable: true })
    app.engine.apply({ type: "text", ref: inside, value: "Tides & wind", through: via([heading]) })
    expect(app.read("app/index.tsx")).toBe(HOME.replace("Tides &amp; swell", "Tides &amp; wind"))

    const chain = via([app.ref("app/index.tsx", "Join"), app.ref("ui/parts.tsx", "Button")])
    const deep = app.ref("ui/Button.tsx", "Text")
    expect(app.engine.element(deep, chain).text).toMatchObject({ value: "Come along", editable: true, from: { label: "Set where Home uses Join" } })
    app.engine.apply({ type: "text", ref: deep, value: "Join us", through: chain })
    expect(app.read("app/index.tsx")).toContain(`<Join title="Join us" />`)
  })

  it("changes a constant where it is defined, and says it is shared", async () => {
    const app = await open({ "app/about.tsx": `import { Text } from "react-native";\nimport { WELCOME } from "../data/spots";\nexport default () => <Text>{WELCOME}</Text>;\n` })
    expect(app.look("app/about.tsx", "Text").text).toMatchObject({ value: "Good morning", editable: true, from: { label: "In WELCOME, data/spots.ts", shared: true, uses: 2 } })
    app.edit("app/about.tsx", "Text", { type: "text", value: "Good evening" })
    expect(app.read("data/spots.ts")).toBe(DATA.replace("Good morning", "Good evening"))
  })

  it("tells the sides of a condition apart by the words on screen", async () => {
    const app = await open()
    const { ref, through, info } = label(app, 2, { text: "Hide" })
    expect(info.text).toMatchObject({ value: "Hide", editable: true })
    app.engine.apply({ type: "text", ref, value: "Close", through })
    expect(app.read("app/index.tsx")).toContain(`open ? "Close" : "Show"`)
    expect(label(app, 2).info.text).toMatchObject({ editable: false, reason: expect.stringContaining("2 places can set this") })
    expect(label(app, 2, { text: "Something else" }).info.text).toMatchObject({ editable: false, reason: expect.stringContaining("don't match") })
  })

  it("edits the words around a computed part", async () => {
    const app = await open()
    const text = app.look("app/index.tsx", "Text", 1)
    expect(text.text).toMatchObject({ value: "{spots.length} spots nearby", editable: true })
    app.edit("app/index.tsx", "Text", { type: "text", value: "All {spots.length} `spots`" }, 1)
    expect(app.read("app/index.tsx")).toContain("{`All ${spots.length} \\`spots\\``}")
    expect(() => app.edit("app/index.tsx", "Text", { type: "text", value: "No number" }, 1)).toThrow(/has to stay/)
  })

  it("never guesses when something unseen could set the text", async () => {
    const app = await open()
    const { info } = label(app, 4, { text: "Sign up" })
    expect(info.text).toMatchObject({ value: "Sign up", editable: false, reason: expect.stringContaining("or from app/index.tsx line 27") })
  })
})

describe("rows of a list", () => {
  it("uses the row's number when the list is drawn as it is written", async () => {
    const app = await open()
    const ref = app.ref("app/index.tsx", "Text", 2)
    const through = via([], { item: 3, text: "The Bay" })
    expect(app.engine.element(ref, through).text).toMatchObject({ value: "The Bay", editable: true, from: { label: "In the spots list, data/spots.ts", line: 5, shared: true } })
    app.engine.apply({ type: "text", ref, value: "Inner Bay", through })
    expect(app.read("data/spots.ts")).toBe(DATA.replace(`"bay-2", name: "The Bay"`, `"bay-2", name: "Inner Bay"`))
  })

  it("goes by the words in a filtered list, whatever number the row has", async () => {
    const app = await open({ "data/spots.ts": DATA.replace(`"bay-2", name: "The Bay"`, `"bay-2", name: "Old Pier"`) })
    const through = via([[app.ref("app/index.tsx", "Heading", 1), 1]], { text: "Old Pier" })
    const ref = app.ref("ui/parts.tsx", "Text", 0)
    expect(app.engine.element(ref, through).text).toMatchObject({ value: "Old Pier", editable: true, from: { line: 5 } })
  })

  it("says so when two rows read the same", async () => {
    const app = await open()
    const through = via([[app.ref("app/index.tsx", "Heading", 1), 0]], { text: "The Bay" })
    expect(app.engine.element(app.ref("ui/parts.tsx", "Text", 0), through).text).toMatchObject({ editable: false, reason: expect.stringContaining("2 places say exactly this") })
  })

  it("follows FlatList rows through a component", async () => {
    const app = await open()
    const { ref, through, info } = label(app, 3, { text: "South Reef" }, 1)
    expect(info.text).toMatchObject({ value: "South Reef", editable: true, from: { file: "data/spots.ts", line: 3 } })
    app.engine.apply({ type: "text", ref, value: "South Wall", through })
    expect(app.read("data/spots.ts")).toBe(DATA.replace("South Reef", "South Wall"))
  })
})

describe("words that code relies on", () => {
  it("refuses a word that is one of a type's options", async () => {
    const app = await open()
    const through = via([app.ref("app/index.tsx", "Chip")])
    const ref = app.ref("ui/parts.tsx", "Text", 2)
    expect(app.engine.element(ref, through).text).toMatchObject({ value: "Easy", editable: false, reason: expect.stringContaining("also used by code in ui/parts.tsx") })
    expect(() => app.engine.apply({ type: "text", ref, value: "Simple", through })).toThrow(/can't be typed over/)
  })

  it("refuses a word that is compared with, and an id", async () => {
    const app = await open({
      "app/tabs.tsx": `import { Text } from "react-native";\nconst DAYS = ["Mon", "Tue"];\nconst tabs = [{ id: "one" }, { id: "two" }];\nexport default function Tabs({ day }) {\n  if (day === "Mon") return null;\n  return <>{DAYS.map((name) => <Text>{name}</Text>)}{tabs.map((tab) => <Text>{tab.id}</Text>)}</>;\n}\n`,
    })
    const [day, id] = [app.ref("app/tabs.tsx", "Text", 0), app.ref("app/tabs.tsx", "Text", 1)]
    expect(app.engine.element(day, via([], { item: 0, text: "Mon" })).text).toMatchObject({ editable: false, reason: expect.stringContaining("line 5") })
    expect(app.engine.element(day, via([], { item: 1, text: "Tue" })).text).toMatchObject({ editable: true })
    expect(app.engine.element(id, via([], { item: 0, text: "one" })).text).toMatchObject({ editable: false, reason: expect.stringContaining("`id`") })
  })
})

// ---------- Styles ---------- //

describe("styles that come from somewhere else", () => {
  const styleOf = (info: ElementInfo, prop: string) => info.styles.find((entry) => entry.prop === prop)

  it("changes a number and a colour where the prop is set", async () => {
    const app = await open()
    const { ref, through, info } = label(app, 0)
    expect(styleOf(info, "fontSize")).toMatchObject({ value: 20, editable: true, from: { label: "Set where Home uses Button" } })
    expect(styleOf(info, "color")).toMatchObject({ value: "#ff0000", editable: true })
    app.engine.apply({ type: "style", ref, changes: { fontSize: 22, color: "#00ff00" }, scope: "one", through })
    expect(app.read("app/index.tsx")).toBe(HOME.replace("size={20}", "size={22}").replace("#ff0000", "#00ff00"))
    expect(app.read("ui/Button.tsx")).toBe(BUTTON)
  })

  it("adds the prop for one element, or changes the default for all", async () => {
    const app = await open()
    const { ref, through, info } = label(app, 1)
    expect(styleOf(info, "fontSize")).toMatchObject({ value: 16, editable: true, from: { label: "Button's default size" } })
    app.engine.apply({ type: "style", ref, changes: { fontSize: 18 }, scope: "one", through })
    expect(app.read("app/index.tsx")).toContain("<Button size={18} />")
    app.engine.undo()
    app.engine.apply({ type: "style", ref, changes: { fontSize: 18 }, scope: "shared", through })
    expect(app.read("ui/Button.tsx")).toBe(BUTTON.replace("size = 16", "size = 18"))
  })

  it("refuses a value the prop's type doesn't take", async () => {
    const app = await open()
    const { ref, through } = label(app, 0)
    expect(() => app.engine.apply({ type: "style", ref, changes: { fontSize: "2em" }, scope: "one", through })).toThrow(/doesn't take "2em"/)
  })

  it("changes a passed-in style on the element that passes it", async () => {
    const app = await open()
    const ref = app.ref("ui/parts.tsx", "View", 1)
    const through = via([app.ref("app/index.tsx", "Card")])
    const info = app.engine.element(ref, through)
    expect(styleOf(info, "margin")).toMatchObject({ value: 4, from: { label: "Set where Home uses Card" } })
    expect(styleOf(info, "padding")).toMatchObject({ value: 8 })
    expect(info.styleNotes).toBeUndefined()
    app.engine.apply({ type: "style", ref, changes: { margin: 6 }, scope: "one", through })
    expect(app.read("app/index.tsx")).toBe(HOME.replace("margin: 4", "margin: 6"))
  })

  it("never edits the theme through a lookup in it", async () => {
    const theme = `export const inks = { red: "#ff0000", sun: "#ffcc00" };\n`
    const app = await open({ "theme.ts": theme, "app/rows.tsx": `import { View } from "react-native";\nimport { inks } from "../theme";\nexport default ({ row }) => <View style={{ backgroundColor: inks[row.ink] }} />;\n` })
    expect(styleOf(app.look("app/rows.tsx", "View"), "backgroundColor")).toMatchObject({ editable: false })
  })

  it("uses a token through a prop, and leaves the token itself alone", async () => {
    const theme = `export const colors = { ink: "#101010", sun: "#ffcc00" };\n`
    const home = HOME.replace(`tint="#ff0000"`, "tint={colors.ink}").replace(`import { spots`, `import { colors } from "../theme";\nimport { spots`)
    const app = await open({ "theme.ts": theme, "app/index.tsx": home })
    const { ref, through, info } = label(app, 0)
    expect(styleOf(info, "color")).toMatchObject({ value: "#101010", token: "colors.ink", editable: true })
    app.engine.apply({ type: "style", ref, changes: { color: { token: "colors.sun" } }, scope: "one", through })
    expect(app.read("app/index.tsx")).toBe(home.replace("colors.ink", "colors.sun"))
    expect(app.read("theme.ts")).toBe(theme)
    app.engine.apply({ type: "style", ref, changes: { color: "#ff0000" }, scope: "one", through })
    expect(app.read("app/index.tsx")).toContain(`tint="#ff0000"`)
  })
})
