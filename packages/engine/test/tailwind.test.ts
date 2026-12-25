import { describe, expect, it } from "vitest"
import { TestApp } from "./support/app.ts"

const F = "app/index.tsx"
const DEPS = { nativewind: "^4", tailwindcss: "^3" }
const CONFIG = `module.exports = { content: ["./app/**/*.tsx"], theme: { extend: { colors: { ink: "#111111", brand: { DEFAULT: "#FF5B2E", soft: "#FFE4DB" } }, spacing: { gutter: "20px" }, borderRadius: { card: "14px" }, fontFamily: { display: ["Clash"] } } } };\n`
const page = (jsx: string, head = ""): string => `import { Text, View } from "react-native";\n${head}\nexport default function Screen({ on, className }) {\n  return ${jsx};\n}\n`
const v3 = (jsx: string, head = ""): Promise<TestApp> => TestApp.create({ "tailwind.config.js": CONFIG, [F]: page(jsx, head) }, { dependencies: DEPS })

describe("reading classes", () => {
  it("reads values from the project's scale", async () => {
    const app = await v3(`<View className="flex-1 bg-brand p-4 px-gutter rounded-card border-b w-1/2 mt-[13px] -ml-2" />`)
    const read = Object.fromEntries(app.look(F, "View").styles.map((entry) => [entry.prop, entry.value]))
    expect(read).toMatchObject({ backgroundColor: "#FF5B2E", padding: 16, paddingHorizontal: 20, borderRadius: 14, borderBottomWidth: 1, width: "50%", marginTop: 13, marginLeft: -8 })
    expect(app.style(F, "View", "backgroundColor")).toMatchObject({ token: "colors.brand", origin: "class", raw: "bg-brand" })
    expect(app.look(F, "View").styling).toBe("class")
  })

  it("keeps variants apart as conditions", async () => {
    const app = await v3(`<View className="bg-white dark:bg-ink active:opacity-50" />`)
    expect(app.look(F, "View").styles.map((entry) => [entry.prop, entry.when])).toEqual([["backgroundColor", undefined], ["backgroundColor", "dark:"], ["opacity", "active:"]])
  })
})

describe("writing classes", () => {
  it("brings the project's class helper in under its own name", async () => {
    const cn = `import { clsx } from "clsx";\nimport { twMerge } from "tailwind-merge";\nexport const cn = (...inputs) => twMerge(clsx(inputs));\n`
    const app = await TestApp.create({ "tailwind.config.js": CONFIG, "lib/cn.ts": cn, [F]: page("<View className={className} />") }, { dependencies: DEPS })
    app.restyle(F, "View", { padding: 8 })
    expect(app.read(F)).toMatch(/import \{ cn \} from "(@|\.\.)\/lib\/cn"/)
    expect(app.read(F)).toContain(`className={cn("p-2", className)}`)
  })

  it("gives classes only to components that can use them", async () => {
    const app = await TestApp.create({ "tailwind.config.js": CONFIG, [F]: page("<View><MapView /><Chart /><Chart className=\"p-4\" /></View>", `import MapView from "react-native-maps";\nimport { Chart } from "charts";\n`) }, { dependencies: DEPS })
    app.restyle(F, "MapView", { padding: 8 })
    app.restyle(F, "Chart", { padding: 8 })
    expect(app.read(F)).toContain(`<MapView style={{ padding: 8 }} /><Chart className="p-2" />`)
  })
  it("replaces the class instead of stacking another", async () => {
    const app = await v3(`<View className="flex-1 p-4 bg-white" />`)
    const { change } = app.restyle(F, "View", { padding: 20 })
    expect(app.read(F)).toContain(`"flex-1 p-gutter bg-white"`)
    expect(change.summary).toMatch(/^View padding 16 → 20/)
    app.restyle(F, "View", { padding: 24 })
    expect(app.read(F)).toContain(`"flex-1 p-6 bg-white"`)
    app.restyle(F, "View", { padding: 17 })
    expect(app.read(F)).toContain(`"flex-1 p-[17px] bg-white"`)
  })

  it("adds, removes, and cleans up an empty className", async () => {
    const app = await v3(`<View className="p-4" />`)
    app.restyle(F, "View", { flexDirection: "row", alignItems: "center" })
    expect(app.read(F)).toContain(`"p-4 flex-row items-center"`)
    app.restyle(F, "View", { padding: null, flexDirection: null, alignItems: null })
    expect(app.read(F)).toContain("<View />")
  })

  it("adds a className to an element without one", async () => {
    const app = await v3(`<View><Text className="text-lg">Hi</Text></View>`)
    app.restyle(F, "View", { gap: 8 })
    expect(app.read(F)).toContain(`<View className="gap-2">`)
  })

  it("writes tokens as their class", async () => {
    const app = await v3(`<Text className="text-black font-bold">Hi</Text>`)
    app.restyle(F, "Text", { color: { token: "colors.brand-soft" } })
    expect(app.read(F)).toContain(`"text-brand-soft font-bold"`)
    app.restyle(F, "Text", { color: "#123456" })
    expect(app.read(F)).toContain(`"text-[#123456] font-bold"`)
  })

  it("keeps clear of a colour that shares its name with a text size", async () => {
    const app = await TestApp.create({ "tailwind.config.js": CONFIG.replace("spacing:", `fontSize: { body: "15px" }, spacing:`).replace("ink:", `body: "#0E9F8A", ink:`), [F]: page(`<Text className="text-body">Hi</Text>`) }, { dependencies: DEPS })
    expect(app.look(F, "Text").styles.map((entry) => entry.value)).toEqual([15, "#0E9F8A"])
    app.restyle(F, "Text", { fontSize: 18, color: "#0E9F8A" })
    expect(app.read(F)).toMatch(/"text-lg text-\[#0E9F8A\]"/)
  })

  it("splits a pair to change one side", async () => {
    const app = await v3(`<View className="px-4 rounded-card" />`)
    app.restyle(F, "View", { paddingLeft: 8 })
    const read = app.look(F, "View").styles
    const left = read.findLast((entry) => ["paddingLeft", "paddingHorizontal", "padding"].includes(entry.prop))
    expect(left).toMatchObject({ prop: "paddingLeft", value: 8 })
    expect(app.read(F)).toContain(`"px-4 rounded-card pl-2"`)
  })

  it("edits the right piece of cn(), templates and maps", async () => {
    const head = `import { cn } from "@/lib/cn";\nconst SIZES: Record<string, string> = { sm: "h-8 px-2", lg: "h-12 px-4" };\n`
    const jsx = "(\n    <View className={cn(\"p-4\", on && \"bg-brand\", className)}>\n      <View className={`flex-1 ${on ? \"opacity-100\" : \"opacity-50\"}`} />\n      <View className={SIZES[on ? \"sm\" : \"lg\"]} />\n    </View>\n  )"
    const app = await TestApp.create({ "tailwind.config.js": CONFIG, "lib/cn.ts": `import { clsx } from "clsx";\nimport { twMerge } from "tailwind-merge";\nexport const cn = (...inputs) => twMerge(clsx(inputs));\n`, [F]: page(jsx, head) }, { dependencies: DEPS })
    app.restyle(F, "View", { padding: 8 })
    expect(app.read(F)).toContain(`cn("p-2", on && "bg-brand", className)`)
    expect(app.style(F, "View", "backgroundColor")).toMatchObject({ when: "on" })
    app.restyle(F, "View", { backgroundColor: { token: "colors.ink" } }, { when: "on" })
    expect(app.read(F)).toContain(`cn("p-2", on && "bg-ink", className)`)
    app.restyle(F, "View", { opacity: 0.25 }, { nth: 1, when: "!on" })
    expect(app.read(F)).toContain('`flex-1 ${on ? "opacity-100" : "opacity-25"}`')
    app.restyle(F, "View", { flexDirection: "row" }, { nth: 1 })
    expect(app.read(F)).toContain('`flex-1 flex-row ${on ? "opacity-100" : "opacity-25"}`')
  })

  it("changes a colour in the config through its token", async () => {
    const app = await v3(`<View className="bg-brand" />`)
    app.engine.apply({ type: "token", name: "colors.brand", value: "#0000FF" })
    expect(app.read("tailwind.config.js")).toBe(CONFIG.replace(`DEFAULT: "#FF5B2E"`, `DEFAULT: "#0000FF"`))
    expect(app.style(F, "View", "backgroundColor")?.value).toBe("#0000FF")
  })
})

const CSS = `@import "tailwindcss";
@import "uniwind";

@theme {
  --color-paper: #ffffff;
  --color-ink: #111111;
  --radius-tile: 18px;
  --spacing-gutter: 1.25rem;
}

@layer theme {
  :root {
    @variant light {
      --color-surface: #fafafa;
    }
    @variant dark {
      --color-surface: #202020;
    }
  }
}
`

describe("Uniwind and Tailwind 4", () => {
  const v4 = (jsx: string): Promise<TestApp> => TestApp.create({ "global.css": CSS, [F]: page(jsx) }, { dependencies: { uniwind: "^1", tailwindcss: "^4" } })

  it("reads and writes tokens from @theme", async () => {
    const app = await v4(`<View className="bg-surface rounded-tile p-gutter" />`)
    const tokens = app.engine.project().tokens
    expect(tokens.find((token) => token.name === "color.surface")).toMatchObject({ value: "#fafafa", dark: "#202020", uses: 1 })
    expect(app.style(F, "View", "padding")).toMatchObject({ value: 20, token: "spacing.gutter" })
    app.engine.apply({ type: "token", name: "color.surface", value: "#303030", mode: "dark" })
    app.engine.apply({ type: "token", name: "spacing.gutter", value: 24 })
    expect(app.read("global.css")).toBe(CSS.replace("#202020", "#303030").replace("1.25rem", "1.5rem"))
    app.restyle(F, "View", { backgroundColor: { token: "color.paper" }, padding: 22 })
    expect(app.read(F)).toContain(`"bg-paper rounded-tile p-5.5"`)
    app.expectUndone({ "global.css": CSS })
  })
})

