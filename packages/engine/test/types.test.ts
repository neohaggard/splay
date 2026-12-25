import { describe, expect, it } from "vitest"
import { TestApp } from "./support/app.ts"

const F = "app/index.tsx"
const PARTS = `import type { ReactNode } from "react";
import { Text, View, type ViewProps } from "react-native";
import type { Size, Tone } from "./types";

const icons = { plus: "M0", close: "M1" };
type Base = Omit<ViewProps, "style"> & { tone?: Tone };
interface PanelProps { title: string; children: ReactNode; header: ReactNode }

export function Badge({ tone, icon, size, ...rest }: Base & { icon?: keyof typeof icons; size?: Size; count: number }) {
  return <View {...rest}><Text>{tone}</Text></View>;
}
export function Panel({ title, header, children }: PanelProps) {
  return <View>{header}<Text>{title}</Text>{children}</View>;
}
`
const HOME = `import { Text, View } from "react-native";
import { Badge, Panel } from "../ui/parts";

export default function Home() {
  return (
    <View pointerEvents="none">
      <Badge tone="calm" icon="plus" size="s" count={2} />
      <Panel title="Hi" header={<Text>Top</Text>}><Text>Body</Text></Panel>
    </View>
  );
}
`
const FILES = { [F]: HOME, "ui/parts.tsx": PARTS, "ui/types.ts": `export type { Tone } from "./tone";\nexport const SIZES = ["s", "m"] as const;\nexport type Size = (typeof SIZES)[number];\n`, "ui/tone.ts": `export type Tone = "calm" | "loud";\n` }

describe("edits that would not typecheck", () => {
  it("refuses a value a prop's type doesn't list, through imports, re-exports and keyof", async () => {
    const app = await TestApp.create(FILES)
    for (const [name, good, bad] of [["tone", "loud", "shrill"], ["icon", "close", "star"], ["size", "m", "xl"]] as const) {
      expect(() => app.edit(F, "Badge", { type: "prop", name, value: bad })).toThrow(`\`${name}\` on \`Badge\` doesn't take “${bad}”.`)
      app.edit(F, "Badge", { type: "prop", name, value: good })
      expect(app.read(F)).toContain(`${name}="${good}"`)
    }
    expect(() => app.edit(F, "Badge", { type: "prop", name: "count", value: "two" })).toThrow(/doesn't take/)
    expect(() => app.edit(F, "View", { type: "prop", name: "pointerEvents", value: "some" })).toThrow(/doesn't take/)
    app.edit(F, "Panel", { type: "prop", name: "title", value: "Anything" })
  })

  it("refuses a style for a component whose props leave it out", async () => {
    const app = await TestApp.create(FILES)
    expect(() => app.restyle(F, "Badge", { padding: 4 })).toThrow(/doesn't take a style/)
    expect(() => app.restyle(F, "Panel", { padding: 4 })).toThrow(/doesn't take a style/)
  })

  it("doesn't mix ordinary styles into one made for animation", async () => {
    const trail = `import { useAnimatedStyle } from "react-native-reanimated";\ntype Moving = ReturnType<typeof useAnimatedStyle>;\nexport const Trail = ({ style }: { style: Moving }) => <View style={style} />;\n`
    const home = `import { Trail } from "../ui/trail";\nexport default ({ moving }) => <Trail style={moving} />;\n`
    const app = await TestApp.create({ "ui/trail.tsx": trail, [F]: home })
    expect(() => app.restyle(F, "Trail", { padding: 4 })).toThrow(/doesn't take a style/)
  })

  it("leaves null where a component insists on something", async () => {
    const app = await TestApp.create(FILES)
    app.edit(F, "Text", { type: "remove" }, 1)
    app.edit(F, "Text", { type: "remove" }, 0)
    expect(app.read(F)).toContain(`<Panel title="Hi" header={null}>{null}</Panel>`)
    app.expectUndone(FILES)

    // A comment about the element goes with it
    app.write(F, HOME.replace("<Text>Body</Text>", "\n        {/* The body */}\n        <Text>Body</Text>\n      "))
    app.edit(F, "Text", { type: "remove" }, 1)
    expect(app.read(F)).toContain("<Text>Top</Text>}>{null}</Panel>")
  })
})

describe("the words a prop takes", () => {
  it("lists them from a union, a table's keys or a list, and stays quiet about anything wider", async () => {
    const app = await TestApp.create({
      "components/badge.tsx": `import { Text } from "react-native";\nconst SIZES = { sm: 12, lg: 20 };\nconst TONES = ["warm", "cool"] as const;\ntype Kind = "solid" | "line";\nexport function Badge({ kind, size, tone, label }: { kind?: Kind; size: keyof typeof SIZES; tone: (typeof TONES)[number]; label: string | "none" }) {\n  return <Text style={{ fontSize: SIZES[size] }}>{label}{kind}{tone}</Text>;\n}\n`,
      "app/index.tsx": `import { Text } from "react-native";\nimport { Badge } from "../components/badge";\n\nexport default function Screen() {\n  return <><Badge kind="solid" size="sm" tone="warm" label="Hi" /><Text ellipsizeMode="tail">Hi</Text></>;\n}\n`,
    })
    const props = Object.fromEntries(app.look("app/index.tsx", "Badge").props.map((prop) => [prop.name, prop.choices]))
    expect(props).toEqual({ kind: ["solid", "line"], size: ["sm", "lg"], tone: ["warm", "cool"], label: undefined })
    expect(app.look("app/index.tsx", "Text").props[0]?.choices).toEqual(["head", "middle", "tail", "clip"])
  })

  it("offers the ones an element leaves out, from every way a type is put together", async () => {
    const page = (jsx: string): string => `import { Text } from "react-native";\nimport { Button } from "../ui/button";\n\nexport default function Screen({ rest }) {\n  return ${jsx};\n}\n`
    const app = await TestApp.create({
      "ui/base.ts": `export type Tone = "accent" | "quiet";\nexport interface Base { tone?: Tone; busy?: boolean; hidden: string }\n`,
      "ui/button.tsx": `import { Pressable, Text, type PressableProps } from "react-native";\nimport type { Base } from "./base";\ntype Props = Omit<Base, "hidden"> & Omit<PressableProps, "children"> & { label: string; hint?: string | null; lines?: 1 | 2; count?: number; wide?: boolean | "auto"; icon?: React.ReactNode; onPress?: () => void; testID?: string; style?: object };\nexport const Button = ({ tone = "accent", label, ...rest }: Props) => <Pressable {...rest}><Text>{label}{tone}</Text></Pressable>;\n`,
      [F]: page(`<Button label="Save" />`),
    })
    const [label, ...unset] = app.look(F, "Button").props
    expect(label).toEqual({ name: "label", raw: `"Save"`, value: "Save", editable: true })
    expect(unset.map(({ name, unset, choices }) => [name, unset, choices])).toEqual([["tone", "choice", ["accent", "quiet"]], ["busy", "switch", undefined], ["hint", "text", undefined], ["lines", "number", undefined], ["count", "number", undefined]])
    expect(unset[0]).toMatchObject({ raw: "", value: null, editable: true })

    // Filling one in is the usual edit, held to the type like any other
    app.edit(F, "Button", { type: "prop", name: "tone", value: "quiet" })
    expect(app.read(F)).toContain(`<Button label="Save" tone="quiet" />`)
    expect(app.look(F, "Button").props.find((prop) => prop.name === "tone")).toEqual({ name: "tone", raw: `"quiet"`, value: "quiet", editable: true, choices: ["accent", "quiet"] })
    expect(() => app.edit(F, "Button", { type: "prop", name: "lines", value: 3 })).toThrow(/doesn't take 3/)
    app.expectUndone({ [F]: page(`<Button label="Save" />`) })

    // They may be set by a spread, and an installed component's type isn't read
    app.write(F, page(`<Button label="Save" {...rest} />`))
    expect(app.look(F, "Button").props.map((prop) => prop.name)).toEqual(["label"])
    app.write(F, page(`<Text>Hi</Text>`))
    expect(app.look(F, "Text").props).toEqual([])
  })
})
