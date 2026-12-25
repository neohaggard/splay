import fs from "node:fs"
import path from "node:path"
import { hashSource, parseId } from "@splay/protocol"
import { transformSync } from "esbuild"
import { describe, expect, it } from "vitest"
import { SourceFile } from "../../engine/src/source/source-file.ts"
import { Stamper } from "../src/inside/stamp.ts"
import { appFolder, fixture, testApps } from "./support/fixtures.ts"

const stamper = new Stamper()
/** Every stamp in a file's stamped source, with the element it ended up on. */
function read(stamped: string, file: string) {
  return new SourceFile(file, stamped).elements.flatMap(({ node }, index) => {
    if (node.type !== "JSXElement") return []
    const { name, attributes } = node.openingElement
    const last = attributes.at(-1)
    if (last?.type !== "JSXAttribute" || last.name.name !== "data-splay" || last.value?.type !== "StringLiteral") return []
    return [{ tag: name.type === "JSXIdentifier" ? name.name : "", index, id: parseId(last.value.value)! }]
  })
}
const stamps = (source: string) => read(stamper.stamp(source, "a.tsx"), "a.tsx").map(({ tag, id }) => `${tag}:${id.index}`)

describe("stamping", () => {
  it("counts elements in the order they start, parents first", () => {
    expect(stamps(`const a = <A><B x={<C/>}/><D>{list.map(() => <E/>)}</D></A>; const f = <F/>`)).toEqual(["A:0", "B:1", "C:2", "D:3", "E:4", "F:5"])
  })

  it("comes after spread props, so nothing overwrites it", () => {
    expect(stamper.stamp(`<A {...props} b="1" />`, "a.tsx")).toContain(`<A {...props} b="1"  data-splay="a.tsx#0@${hashSource(`<A {...props} b="1" />`)}"/>`)
  })

  it("leaves fragments and React's wrappers alone but still counts them", () => {
    expect(stamps(`<><Suspense><React.Fragment key="a"><A/></React.Fragment></Suspense></>`)).toEqual(["A:2"])
  })

  it("leaves other renderers' lowercase tags alone", () => {
    expect(stamps(`<Canvas><mesh><boxGeometry/></mesh><div/></Canvas>`)).toEqual(["Canvas:0", "div:3"])
  })

  it("keeps every line where it was, so errors point to the right place", () => {
    const source = "const a = (\n  <A\n    b={1}\n  >\n    text\n  </A>\n)\nthrow 1"
    expect(stamper.stamp(source, "a.tsx").split("\n").slice(0, 8).at(-1)).toBe("throw 1")
  })

  it("returns broken code unchanged, for the app's compiler to explain", () => {
    expect(stamper.stamp("const a = <A", "a.tsx")).toBe("const a = <A")
  })

  it("copes with generics, arrows in props and `>` in strings", () => {
    const source = `const a = <List<Item> render={(x) => x > 1 ? <A t="a>b"/> : null} />`
    expect(stamps(source)).toHaveLength(2)
    expect(() => transformSync(stamper.stamp(source, "a.tsx"), { loader: "tsx" })).not.toThrow()
  })

  it.each([...testApps().map(appFolder), "plain"])("agrees with the engine on every element of %s", (name) => {
    const root = fixture(name)
    const files = fs.readdirSync(path.join(root, "src"), { recursive: true, encoding: "utf8" }).filter((file) => /\.tsx$/.test(file))
    let count = 0
    for (const file of files) {
      const source = fs.readFileSync(path.join(root, "src", file), "utf8")
      const engine = new SourceFile(file, source)
      const stamped = stamper.stamp(source, file)
      if (stamped === source) { expect(engine.elements).toHaveLength(0); continue }

      // Reading the stamped file back must find each stamp on the element with that index
      expect(new SourceFile(file, stamped).elements.length).toBe(engine.elements.length)
      for (const { index, id } of read(stamped, file)) {
        expect(id).toEqual({ file, index, hash: engine.hash })
        count++
      }
      expect(() => transformSync(stamped, { loader: "tsx" })).not.toThrow()
    }
    expect(count).toBeGreaterThan(8)
  })
})
