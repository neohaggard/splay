import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import type { Edit, ElementInfo, ElementRef, StyleEntry } from "@splay/protocol"
import { afterEach, expect } from "vitest"
import { Engine, type Applied, type OpenOptions } from "../../src/index.ts"
import { SourceFile } from "../../src/source/source-file.ts"

const opened: { dir: string; engine: Engine }[] = []

afterEach(() => {
  for (const { dir, engine } of opened.splice(0)) {
    engine.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

/** An edit without its element, which the helpers fill in. */
type Without<T> = T extends unknown ? Omit<T, "ref"> : never

/** A small real app on disk, with short ways to look at and change it. */
export class TestApp {
  readonly dir: string
  readonly engine: Engine

  private constructor(dir: string, engine: Engine) {
    this.dir = dir
    this.engine = engine
  }

  /** Writes files into a fresh folder and opens it. `package.json` is added when missing. */
  static async create(files: Record<string, string>, options: OpenOptions & { dependencies?: Record<string, string>; open?: string } = {}): Promise<TestApp> {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), "splay-engine-")))
    const all = { "package.json": JSON.stringify({ name: "test-app", dependencies: { expo: "~58.0.0", "expo-router": "~58.0.0", ...options.dependencies } }), "tsconfig.json": `{ "compilerOptions": { "paths": { "@/*": ["./*"] } } }`, ...files }
    for (const [name, text] of Object.entries(all)) {
      mkdirSync(dirname(join(dir, name)), { recursive: true })
      writeFileSync(join(dir, name), text)
    }
    const engine = await Engine.open(join(dir, options.open ?? "."), { watch: false, ...options })
    opened.push({ dir, engine })
    return new TestApp(dir, engine)
  }

  /** A file's exact text. */
  read(file: string): string {
    return readFileSync(join(this.engine.root, file), "utf8")
  }

  /** Changes a file the way another program would. */
  write(file: string, text: string): void {
    mkdirSync(dirname(join(this.engine.root, file)), { recursive: true })
    writeFileSync(join(this.engine.root, file), text)
  }

  /** The nth element with a tag. */
  ref(file: string, tag: string, nth = 0): ElementRef {
    const source = new SourceFile(file, this.read(file))
    const found = source.elements.filter((element) => element.tag === tag)[nth]
    if (!found) throw new Error(`No <${tag}> #${nth} in ${file}`)
    return { file, index: found.index, hash: source.hash }
  }

  /** Reads the nth element with a tag. */
  look(file: string, tag: string, nth = 0): ElementInfo {
    return this.engine.element(this.ref(file, tag, nth))
  }

  /** One style of an element. */
  style(file: string, tag: string, prop: string, nth = 0): StyleEntry | undefined {
    return this.look(file, tag, nth).styles.find((entry) => entry.prop === prop)
  }

  /** Applies an edit to the nth element with a tag. */
  edit(file: string, tag: string, edit: Without<Extract<Edit, { ref: ElementRef }>>, nth = 0): Applied {
    return this.engine.apply({ ...edit, ref: this.ref(file, tag, nth) } as Edit)
  }

  /** Sets styles on the nth element with a tag, for that element only unless told otherwise. */
  restyle(file: string, tag: string, changes: Extract<Edit, { type: "style" }>["changes"], options: { scope?: "one" | "shared"; nth?: number; when?: string } = {}): Applied {
    return this.edit(file, tag, { type: "style", changes, scope: options.scope ?? "one", ...(options.when ? { when: options.when } : {}) }, options.nth ?? 0)
  }

  /** Checks that undoing everything gives back the exact bytes of each file. */
  expectUndone(files: Record<string, string>): void {
    while (this.engine.undo()) { /* all the way back */ }
    for (const [file, text] of Object.entries(files)) expect(this.read(file)).toBe(text)
  }
}

/** Wraps JSX in a screen component. */
export function screen(jsx: string, extra = ""): string {
  return `import { StyleSheet, Text, View } from "react-native";\n\nexport default function Screen() {\n  return (\n${jsx.split("\n").map((line) => (line ? `    ${line}` : line)).join("\n")}\n  );\n}\n${extra}`
}
