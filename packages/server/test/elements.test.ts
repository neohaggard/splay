import { readFileSync } from "node:fs"
import { join } from "node:path"
import { Engine } from "@splay/engine"
import { formatId, type ElementRef } from "@splay/protocol"
import { expect, test } from "vitest"
import { SplayServer } from "../src/index.ts"
import { TinyApp } from "./support/app.ts"
import { StudioClient } from "./support/client.ts"
import { FakeParts } from "./support/fakeParts.ts"

test("an element picked through others is read and edited where its words are written", async () => {
  const app = new TinyApp()
  const home = `import { View } from "react-native"\nimport { Button } from "../button"\n\nexport default function Home() {\n  return <View><Button label="I'm in" /><Button label="Not today" /></View>\n}\n`
  app.write("src/app/index.tsx", home)
  app.write("src/button.tsx", `import { Text } from "react-native"\n\nexport const Button = ({ label }: { label: string }) => <Text>{label}</Text>\n`)
  // The real engine: this is about the chain reaching it
  const parts = Object.assign(new FakeParts(), { openSource: (root: string) => Engine.open(root) })
  const server = new SplayServer({ parts, studioDir: app.base, home: app.home, port: 4590 })
  const studio = await new StudioClient(await server.start()).connect()
  try {
    await studio.call("projects.open", { root: app.root })
    const ref: ElementRef = { file: "src/button.tsx", index: 0 }
    const through = { owners: [{ id: formatId({ file: "src/app/index.tsx", index: 2 }) }], text: "Not today" }

    // Alone it could be either button; with the chain it is the second
    expect((await studio.call("element.get", { ref })).text).toMatchObject({ editable: false })
    expect((await studio.call("element.get", { ref, through })).text).toMatchObject({ value: "Not today", editable: true, from: { label: "Set where Home uses Button", line: 5 } })
    await studio.call("edit.apply", { edit: { type: "text", ref, value: "Maybe later", through } })
    expect(readFileSync(join(app.root, "src/app/index.tsx"), "utf8")).toBe(home.replace("Not today", "Maybe later"))

    // Two at once: one change, one undo
    const now = readFileSync(join(app.root, "src/app/index.tsx"), "utf8")
    const [view, text] = [{ file: "src/app/index.tsx", index: 0 }, ref]
    const edit = (at: ElementRef) => ({ type: "style" as const, ref: at, changes: { margin: 8 }, scope: "one" as const })
    const both = await studio.call("edit.apply", { edits: [edit(view), edit(text)] })
    expect(both.change).toMatchObject({ summary: "Margin 8 on 2 elements", files: [{ file: "src/app/index.tsx" }, { file: "src/button.tsx" }] })
    expect(both.refs).toMatchObject([view, text])
    await studio.call("history.undo", {})
    expect(readFileSync(join(app.root, "src/app/index.tsx"), "utf8")).toBe(now)

    // A chain that makes no sense is refused, not crashed on
    await expect(studio.call("element.get", { ref, through: { owners: "nope" } as never })).rejects.toMatchObject({ status: 409 })
  } finally {
    studio.close()
    await server.close()
    app.remove()
  }
})
