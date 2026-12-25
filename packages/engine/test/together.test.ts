import type { Edit, ElementRef, StyleValue } from "@splay/protocol"
import { describe, expect, it } from "vitest"
import { TestApp } from "./support/app.ts"

const F = "app/index.tsx"
const G = "app/about.tsx"
const HOME = `import { StyleSheet, Text, View } from "react-native";

const dots = [{ size: 4 }, { size: 6 }];

export default function Home() {
  return (
    <View style={styles.box}>
      <Text style={styles.line}>One</Text>
      <Text style={styles.line}>Two</Text>
      <Text>Three</Text>
      {dots.map((dot) => <View style={{ width: dot.size }} />)}
    </View>
  );
}

const styles = StyleSheet.create({ box: { padding: 4 }, line: { fontSize: 14 } });
`
const ABOUT = `import { Text } from "react-native";\nexport default () => <Text style={{ fontSize: 14 }}>About</Text>;\n`
const FILES = { [F]: HOME, [G]: ABOUT }

/** A style edit for one element. */
const set = (ref: ElementRef, changes: Record<string, StyleValue>, more: object = {}): Edit => ({ type: "style", ref, changes, scope: "one", ...more })

describe("several elements at once", () => {
  it("is one change across files, with one undo and fresh references", async () => {
    const app = await TestApp.create(FILES)
    const picked = [app.ref(F, "Text", 0), app.ref(F, "Text", 2), app.ref(G, "Text")]
    const done = app.engine.applyAll(picked.map((ref) => set(ref, { fontSize: 20 })))
    expect(done.change.summary).toBe("Text size 20 on 3 elements")
    expect(done.refs).toEqual([app.ref(F, "Text", 0), app.ref(F, "Text", 2), app.ref(G, "Text")])
    expect([0, 1, 2].map((nth) => app.style(F, "Text", "fontSize", nth)?.value)).toEqual([20, 14, 20])
    expect(app.read(G)).toContain("fontSize: 20")
    expect(app.engine.list()).toHaveLength(1)
    app.expectUndone(FILES)
  })

  it("changes the shared style itself when everything that uses it is picked", async () => {
    const app = await TestApp.create(FILES)
    app.engine.applyAll([0, 1].map((nth) => set(app.ref(F, "Text", nth), { fontSize: 20 })))
    expect(app.read(F)).toBe(HOME.replace("fontSize: 14", "fontSize: 20"))
  })

  it("removes and duplicates them as one, whatever order they were picked in", async () => {
    const app = await TestApp.create(FILES)
    app.engine.applyAll([app.ref(F, "Text", 0), app.ref(F, "Text", 2)].map((ref) => ({ type: "remove", ref })))
    expect(app.read(F)).toBe(HOME.replace(`      <Text style={styles.line}>One</Text>\n`, "").replace(`      <Text>Three</Text>\n`, ""))
    expect(app.engine.list()[0]!.summary).toBe("Removed 2 elements")
    app.expectUndone(FILES)
    app.engine.applyAll([app.ref(F, "Text", 1), app.ref(F, "Text", 0)].map((ref) => ({ type: "duplicate", ref })))
    expect(app.read(F).match(/>One<|>Two</g)).toEqual([">One<", ">One<", ">Two<", ">Two<"])
    app.expectUndone(FILES)
    // One that can't go keeps the other too
    expect(() => app.engine.applyAll([app.ref(F, "Text", 0), app.ref(F, "View", 0)].map((ref) => ({ type: "remove", ref })))).toThrow(/outermost/)
    expect(app.read(F)).toBe(HOME)
  })

  it("does all or nothing, and names the element that is in the way", async () => {
    const app = await TestApp.create(FILES)
    const row = app.ref(F, "View", 1)
    expect(() => app.engine.applyAll([set(app.ref(F, "Text", 2), { width: 8 }), set(row, { width: 8 })])).toThrow(/^`View` on line 11 of app\/index\.tsx: /)
    expect(app.read(F)).toBe(HOME)
    expect(app.engine.list()).toHaveLength(0)
  })

  it("writes one place once, and refuses two values for it", async () => {
    const app = await TestApp.create(FILES)
    const row = app.ref(F, "View", 1)
    const through = { owners: [], item: 1 }
    expect(() => app.engine.applyAll([set(row, { width: 8 }, { through, scope: "shared" }), set(row, { width: 9 }, { through, scope: "shared" })])).toThrow(/can't have different values/)
    app.engine.applyAll([set(row, { width: 8 }, { through, scope: "shared" }), set(row, { width: 8 }, { through, scope: "shared" })])
    expect(app.read(F)).toBe(HOME.replace("size: 6", "size: 8"))
  })

  it("skips what already fits, and says when nothing changes", async () => {
    const app = await TestApp.create(FILES)
    const both = [app.ref(F, "Text", 2), app.ref(G, "Text")]
    expect(app.engine.applyAll(both.map((ref) => set(ref, { fontSize: 14 }))).change).toMatchObject({ summary: "“Three” text size 14", files: [{ file: F }] })
    expect(() => app.engine.applyAll([F, G].map((file) => set(app.ref(file, "Text", file === F ? 2 : 0), { fontSize: 14 })))).toThrow("It already looks like that.")
    expect(app.engine.applyAll([app.ref(F, "Text", 2), app.ref(G, "Text")].map((ref) => set(ref, { fontSize: null }))).change.summary).toBe("Removed text size from 2 elements")
  })
})
