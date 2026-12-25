/**
 * Makes a long run of varied edits on clones of real apps, keeps them all, and checks that TypeScript finds nothing
 * it didn't find before.
 *
 *   node test/corpus/types.ts [app …]     about 400 edits an app
 *   EDITS=2000 node test/corpus/types.ts  more
 */
import { execFile } from "node:child_process"
import { existsSync, rmSync } from "node:fs"
import { join } from "node:path"
import type * as t from "@babel/types"
import type { Edit, ElementInfo, ElementRef, StyleValue } from "@splay/protocol"
import { Engine, EngineError } from "../../src/index.ts"
import { APPS, cloneInstalled } from "./clone.ts"
import { chainsOf, type Inside } from "./chains.ts"

/** Values that are right for a style whatever it was. */
const NEXT: Record<string, StyleValue> = {
  flexDirection: "row", alignItems: "center", justifyContent: "space-between", textAlign: "center", position: "relative", display: "flex", fontWeight: "600", flexWrap: "wrap", alignSelf: "center", overflow: "hidden", textTransform: "none", fontStyle: "normal",
  borderStyle: "solid", textDecorationLine: "none", borderCurve: "continuous", resizeMode: "contain", objectFit: "contain", flex: 1, opacity: 0.8, aspectRatio: 1.5, flexGrow: 1, flexShrink: 1, pointerEvents: "auto",
}

/** Props that take any words. The engine can't read the types of installed packages, such as every icon's name, so other props of theirs aren't tried. */
const WORDY = /^(label|title|placeholder|testID|accessibility(Label|Hint)|aria-label|alt)$/

/** What TypeScript says about an app, without line numbers, which edits move. */
function errors(root: string): Promise<string[]> {
  const compiler = ["node_modules/typescript/bin/tsc", "../../node_modules/typescript/bin/tsc"].map((path) => join(root, path)).find(existsSync)
  if (!compiler) throw new Error("TypeScript isn't installed there")
  return new Promise((resolve) => execFile(process.execPath, ["--max-old-space-size=6000", compiler, "--noEmit", "--pretty", "false"], { cwd: root, maxBuffer: 1 << 26 }, (_, out) => resolve(out.split("\n").filter((line) => /error TS\d+/.test(line)))))
}

/** An error without the parts edits change. */
const plain = (line: string): string => line.replace(/\(\d+,\d+\)/, "")

/** One edit for an element, a different kind each time. */
function editFor(engine: Engine, info: ElementInfo, n: number): Edit | null {
  const { ref } = info
  const [through] = chainsOf(engine, ref, 1)
  const chain = through ? { through } : {}
  const styles = info.styles.filter((entry) => entry.editable)
  const entry = styles[n % Math.max(1, styles.length)]
  const colors = engine.project().tokens.filter((token) => token.group === "color")
  const color = colors[n % Math.max(1, colors.length)]
  switch (n % 9) {
    case 0:
    case 1: {
      if (!entry) return null
      const value = NEXT[entry.prop] ?? (/color/i.test(entry.prop) ? "#123456" : typeof entry.value === "number" ? entry.value + 1 : null)
      return value === null ? null : { type: "style", ref, changes: { [entry.prop]: value }, scope: n % 2 ? "one" : "shared", ...(entry.when ? { when: entry.when } : {}), ...chain }
    }
    case 2:
      return { type: "style", ref, changes: { marginTop: 7 }, scope: "one" }
    case 3:
      return color ? { type: "style", ref, changes: { [info.kind === "text" ? "color" : "backgroundColor"]: { token: color.name } }, scope: "one", ...chain } : null
    case 4:
    case 5:
      return info.text?.editable ? { type: "text", ref, value: `${info.text.value} it's "new"`, ...chain } : null
    case 6:
      return n % 2 ? { type: "wrap", ref, direction: "row" } : { type: "duplicate", ref }
    case 7: {
      // Any wording where the engine can read the prop's type, and for props that are only words
      const { model, workspace } = engine as unknown as Inside
      const file = workspace.require(ref.file)
      const node = (file.elements[ref.index] as { node: t.JSXElement }).node
      const prop = info.props.find((candidate) => candidate.editable && typeof candidate.value === "string" && (WORDY.test(candidate.name) || model.elements.takes(file, node, candidate.name, "new") !== null)) ?? info.props.find((candidate) => candidate.editable && typeof candidate.value === "number")
      return prop ? { type: "prop", ref, name: prop.name, value: typeof prop.value === "number" ? prop.value + 1 : `${prop.value} new` } : null
    }
    default:
      return n % 2 ? { type: "insert", parent: ref, at: 0, what: (["text", "view", "image", "button"] as const)[(n >> 2) % 4] as "text" } : { type: "remove", ref }
  }
}

/** Edits one app and compares. */
async function run(name: string): Promise<boolean> {
  const root = cloneInstalled(name, "types")
  if (!root) {
    console.log(`${name}: not here, or not installed, skipped`)
    return true
  }
  const engine = await Engine.open(root, { watch: false })
  try {
    const before = await errors(engine.root)
    const { workspace } = engine as unknown as Inside
    const all = (): ElementRef[] => workspace.scripts().filter((file) => !/(^|\/)(test|tests|__tests__)\//.test(file)).flatMap((file) => (workspace.source(file)?.elements ?? []).map(({ index }) => ({ file, index })))
    // About half the tries come to nothing. Past one try an element, go round again with another kind for each
    const tries = Number(process.env.EDITS ?? 400) * 2.2
    const rounds = Math.ceil(tries / all().length)
    const done = new Map<string, number>()
    const touched = new Map<string, string[]>()
    let refused = 0
    // From the last element back, so an edit never moves the ones still to come
    for (let round = 0; round < rounds; round++) for (let refs = all(), stride = Math.max(1, (refs.length * rounds) / tries), at = refs.length - 1, n = round * 2; at >= 0; at -= stride, n++) {
      const ref = refs[Math.floor(at)] as ElementRef
      try {
        const [through] = chainsOf(engine, ref, 1)
        const edit = editFor(engine, engine.element(ref, through), n)
        if (!edit) continue
        const { change } = engine.apply(edit)
        done.set(edit.type, (done.get(edit.type) ?? 0) + 1)
        for (const { file } of change.files) touched.set(file, [...(touched.get(file) ?? []), `${edit.type}: ${change.summary}`])
      } catch (error) {
        if (!(error instanceof EngineError)) throw error
        refused++
      }
    }

    const after = await errors(engine.root)
    const known = before.map(plain)
    const added = after.filter((line) => {
      const index = known.indexOf(plain(line))
      if (index !== -1) known.splice(index, 1)
      return index === -1
    })
    const total = [...done.values()].reduce((sum, count) => sum + count, 0)
    console.log(`${name}: ${total} edits kept in ${touched.size} files (${[...done].map(([kind, count]) => `${kind} ${count}`).join(", ")}), ${refused} refused. TypeScript errors: ${before.length} before, ${after.length} after, ${added.length} new`)
    for (const line of added.slice(0, Number(process.env.SHOW ?? 15))) console.log(`  ${line}`)
    return !added.length
  } finally {
    engine.close()
    if (!process.env.KEEP) rmSync(root, { recursive: true, force: true })
  }
}

const names = process.argv.slice(2)
const results = await Promise.all((names.length ? names : Object.keys(APPS)).map(run))
if (results.includes(false)) process.exitCode = 1
