import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"

/** A tiny Expo Router app in a temporary folder: enough to open, not to run. */
export class TinyApp {
  /** Everything of this test, removed together. */
  readonly base = realpathSync(mkdtempSync(join(tmpdir(), "splay-test-")))
  readonly root = join(this.base, "tiny")
  /** Splay's own memory for this test. */
  readonly home = join(this.base, "home")

  constructor() {
    this.write("package.json", JSON.stringify({ name: "tiny", main: "expo-router/entry", dependencies: { expo: "*", "expo-router": "*" } }))
    this.write("app.json", JSON.stringify({ expo: { name: "Tiny", slug: "tiny", scheme: "tiny" } }))
    this.write("node_modules/expo/package.json", JSON.stringify({ name: "expo", version: "58.0.0" }))
    this.write("src/theme.ts", `export const colors = { accent: "#FF5A1F" }\n`)
    this.write("src/app/index.tsx", `import { Text, View } from "react-native"\n\nexport default function Home() {\n  return (\n    <View style={{ padding: 16 }}>\n      <Text>Hello</Text>\n    </View>\n  )\n}\n`)
    this.write(".env", "API_KEY=do-not-read\n")
    mkdirSync(this.home)
  }

  write(file: string, text: string): void {
    const path = join(this.root, file)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, text)
  }

  remove(): void {
    rmSync(this.base, { recursive: true, force: true, maxRetries: 5 })
  }
}
