/**
 * Runs real edits over clones of real apps and checks every one:
 * the result parses, reads back as asked, touches only what it should, and undo restores the exact bytes.
 *
 *   node test/corpus/run.ts [app …]     every app, a third of the elements of the largest
 *   FULL=1 node test/corpus/run.ts      every element
 *
 * The sample is always there. Other apps on this machine are listed in `corpus.local.json`, which isn't committed (see clone.ts).
 * REFUSALS=1 lists what was refused and why, SHOW=n how many problems to print.
 */
import { spawn } from "node:child_process"
import { readFileSync, rmSync } from "node:fs"
import { join } from "node:path"
import type { Edit, ElementInfo, ElementRef, StyleEntry, StyleValue, Through } from "@splay/protocol"
import { Engine, EngineError } from "../../src/index.ts"
import { splitLines } from "../../src/history/diff.ts"
import { attribute, endOf, startOf } from "../../src/source/ast.ts"
import { SourceFile } from "../../src/source/source-file.ts"
import { chainsOf } from "./chains.ts"
import { APPS, clone } from "./clone.ts"

/** Values to try for a style, always different from what is there. */
const OTHER: Record<string, StyleValue[]> = {
  flexDirection: ["row", "column"], alignItems: ["center", "flex-end"], justifyContent: ["center", "space-between"], textAlign: ["center", "right"], position: ["absolute", "relative"], display: ["none", "flex"],
  fontWeight: ["700", "400"], flexWrap: ["wrap", "nowrap"], alignSelf: ["center", "flex-end"], overflow: ["hidden", "visible"], textTransform: ["uppercase", "none"], fontStyle: ["italic", "normal"], borderStyle: ["dashed", "solid"],
  textDecorationLine: ["underline", "none"], borderCurve: ["circular", "continuous"], resizeMode: ["contain", "cover"], objectFit: ["contain", "cover"], width: [123, 45], height: [123, 45], flex: [2, 1], opacity: [0.35, 0.6], aspectRatio: [2, 1.5], flexGrow: [1, 0], flexShrink: [1, 0],
}

/** Totals for one app. */
class Tally {
  elements = 0
  unstyled = 0
  full = 0
  partly = 0
  none = 0
  done = new Map<string, number>()
  refused = new Map<string, Map<string, number>>()
  forms = new Map<string, { editable: number; not: number }>()
  why = new Map<string, number>()
  bugs: string[] = []
  lookups: number[] = []
  edits: number[] = []
}

/** Everything done to one app. */
class Run {
  readonly tally = new Tally()
  private readonly name: string
  private readonly engine: Engine
  /** Edits are tried on every nth element. All are read. */
  private stride = 1
  /** File contents before each edit, checked again after undo. */
  private readonly originals = new Map<string, string>()

  constructor(name: string, engine: Engine) {
    this.name = name
    this.engine = engine
  }

  /** Tries edits on every element of every file. */
  all(): void {
    const { files } = this.sources()
    let n = 0
    const total = files.reduce((sum, { count }) => sum + count, 0)
    this.stride = process.env.FULL ? 1 : Math.ceil(total / 530)
    for (const { file, count } of files) for (let index = 0; index < count; index++) this.element(file, index, n++)
    this.tokens()
    this.links()
  }

  /** Files with elements, found from the engine's own list. */
  private sources(): { files: { file: string; count: number }[] } {
    const files: { file: string; count: number }[] = []
    const workspace = (this.engine as unknown as { workspace: { scripts(): string[]; source(file: string): SourceFile | null } }).workspace
    for (const file of workspace.scripts()) {
      this.originals.set(file, this.disk(file))
      const count = workspace.source(file)?.elements.length ?? 0
      if (count) files.push({ file, count })
    }
    return { files }
  }

  /** One element: read it, then a style edit, and every few elements each other kind of edit. */
  private element(file: string, index: number, n: number): void {
    const { tally } = this
    const ref: ElementRef = { file, index, hash: "" }
    let at = performance.now()
    let info: ElementInfo
    try {
      info = this.engine.element(ref)
    } catch (error) {
      return void this.bug(`reading ${file}#${index}`, error)
    }
    tally.lookups.push(performance.now() - at)
    tally.elements++
    this.count(info)
    if (n % this.stride) return
    n /= this.stride

    // Every prop that says it is editable, a different one on each element so all kinds get their turn
    const editable = info.styles.filter((entry) => entry.editable)
    const chosen = editable.length ? [editable[n % editable.length] as StyleEntry] : []
    for (const entry of chosen) for (const scope of entry.sharedBy > 1 ? (["one", "shared"] as const) : (["one"] as const)) this.restyle(info, entry, scope)
    for (const entry of info.styles.filter((candidate) => !candidate.editable).slice(0, 1)) this.refusal(info, entry)

    // A style it doesn't have
    if (n % 3 === 0) this.attempt("add style", { type: "style", ref, changes: { marginTop: 7 }, scope: "one" }, info, (after) => {
      const now = after.styles.filter((entry) => entry.prop === "marginTop")
      return now.some((entry) => entry.value === 7) || `marginTop reads ${JSON.stringify(now)}`
    })
    if (n % 5 === 0 && editable[0]) {
      const entry = editable[0]
      this.attempt("remove style", { type: "style", ref, changes: { [entry.prop]: null }, scope: "one", ...(entry.when ? { when: entry.when } : {}) }, info, (after) => {
        const left = after.styles.find((candidate) => candidate.prop === entry.prop && candidate.when === entry.when && candidate.raw === entry.raw && candidate.sheet === entry.sheet)
        return !left || `${entry.prop} is still ${left.raw}`
      })
    }
    if (n % 4 === 0) this.pickToken(info, n)

    // Everything else
    if (info.text?.editable) {
      const value = n % 2 ? `${info.text.value} & more {x}` : `“${info.text.value}” it's <new>`
      this.attempt("text", { type: "text", ref, value }, info, (after) => after.text?.value === value || `text reads ${after.text?.value}`)
    }
    this.through(info, n)
    const prop = info.props.find((candidate) => candidate.editable && typeof candidate.value === "string")
    if (prop && n % 2 === 0) this.attempt("prop", { type: "prop", ref, name: prop.name, value: "splay" }, info, (after) => after.props.some((candidate) => candidate.name === prop.name && candidate.value === "splay") || `${prop.name} didn't change`)
    if (n % 3 === 1) this.attempt("remove", { type: "remove", ref }, info)
    if (n % 3 === 2) this.attempt("duplicate", { type: "duplicate", ref }, info, (after) => after.tag === info.tag || `the copy is a ${after.tag}`)
    if (n % 4 === 1) this.attempt("wrap", { type: "wrap", ref, direction: n % 8 === 1 ? "row" : "column" }, info, (after) => after.children.length === 1 || `the wrapper has ${after.children.length} children`)
    if (n % 4 === 2) for (const what of [(["text", "view", "image", "button"] as const)[n % 16 >> 2] as "text"]) this.attempt("insert", { type: "insert", parent: ref, at: n % 3, what }, info)
    if (info.parent && n % 2 === 0) this.move(info, n)
  }

  /** The same element, as each place that uses its component draws it: what comes from there is edited there. */
  private through(plain: ElementInfo, n: number): void {
    for (const through of chainsOf(this.engine, plain.ref)) {
      const info = this.engine.element(plain.ref, through)
      const { text } = info
      if (text?.from && text.editable) {
        const value = /^-?\d+(\.\d+)?$/.test(text.value) ? `${Number(text.value) + 1}` : `${text.value} it's "new"`
        this.attempt("text through props", { type: "text", ref: info.ref, value, through }, info, (after) => after.text?.value === value || `text reads ${after.text?.value}`, through)
      }
      const traced = info.styles.filter((entry) => entry.from && entry.editable)
      const entry = traced[n % Math.max(1, traced.length)]
      if (!entry) continue
      const value = this.different(entry)
      for (const scope of ["one", "shared"] as const) this.attempt(`style through props, ${scope}`, { type: "style", ref: info.ref, changes: { [entry.prop]: value }, scope, ...(entry.when ? { when: entry.when } : {}), through }, info, (after) => {
        const now = after.styles.filter((candidate) => candidate.prop === entry.prop)
        return now.some((candidate) => same(candidate.value, value)) || `${entry.prop} reads ${JSON.stringify(now.map((candidate) => candidate.value))}, not ${JSON.stringify(value)}`
      }, through)
    }
  }

  /** Changes one style, for one element or for all that share it. */
  private restyle(info: ElementInfo, entry: StyleEntry, scope: "one" | "shared"): void {
    const value = this.different(entry)
    this.attempt(`style ${scope} (${entry.origin}${entry.when ? ", conditional" : ""})`, { type: "style", ref: info.ref, changes: { [entry.prop]: value }, scope, ...(entry.when ? { when: entry.when } : {}) }, info, (after) => {
      const now = after.styles.filter((candidate) => candidate.prop === entry.prop && candidate.when === entry.when)
      return now.some((candidate) => same(candidate.value, value)) || `${entry.prop} reads ${JSON.stringify(now.map((candidate) => candidate.value))}, not ${JSON.stringify(value)}`
    })
  }

  /** A style marked as not editable must be refused with a reason. */
  private refusal(info: ElementInfo, entry: StyleEntry): void {
    if (!entry.reason) this.bug(`${at(info)} ${entry.prop}`, "not editable, without a reason")
  }

  /** Uses a token that fits a style's kind. */
  private pickToken(info: ElementInfo, n: number): void {
    const color = info.kind === "text"
    const fitting = this.project.tokens.filter((token) => token.group === "color")
    const token = fitting[n % Math.max(1, fitting.length)]
    if (!token) return
    const prop = color ? "color" : "backgroundColor"
    this.attempt("token", { type: "style", ref: info.ref, changes: { [prop]: { token: token.name } }, scope: "one" }, info, (after) => after.styles.some((entry) => entry.prop === prop && (entry.token === token.name || same(entry.value, token.value))) || `${prop} reads ${JSON.stringify(after.styles.filter((entry) => entry.prop === prop).map((entry) => entry.token ?? entry.raw))}, not ${token.name}`)
  }

  /** Moves an element among its siblings, and now and then into another file. */
  private move(info: ElementInfo, n: number): void {
    const parent = this.engine.element(info.parent as ElementRef)
    const to = n % Math.max(1, parent.children.length)
    this.attempt("move", { type: "move", ref: info.ref, parent: parent.ref, at: to }, info, (after) => after.tag === info.tag || `landed on a ${after.tag}`)
    const screens = this.project.screens
    const other = screens[n % Math.max(1, screens.length)]
    if (n % 6 === 0 && other && other.file !== info.ref.file) this.attempt("move across files", { type: "move", ref: info.ref, parent: { file: other.file, index: 0, hash: "" }, at: 0 }, info, (after) => after.tag === info.tag || `landed on a ${after.tag}`)
  }

  /** Changes every token, in light and dark, and checks counts agree with the places listed. */
  private tokens(): void {
    for (const token of this.project.tokens) {
      const listed = this.engine.uses({ token: token.name }).uses.length
      if (listed !== token.uses) this.bug(`token ${token.name}`, `says ${token.uses} uses and lists ${listed}`)
      const value = token.group === "color" ? "#123456" : typeof token.value === "number" ? token.value + 3 : null
      if (value === null) continue
      for (const mode of token.dark === undefined ? (["light"] as const) : (["light", "dark"] as const)) this.attempt(`token ${mode}`, { type: "token", name: token.name, value, mode }, null, () => {
        const now = this.engine.project().tokens.find((candidate) => candidate.name === token.name)
        return same((mode === "dark" ? now?.dark : now?.value) ?? null, value) || `${token.name} reads ${JSON.stringify(now)}`
      })
    }
  }

  /** Links must point at screens that exist and elements that can be found. */
  private links(): void {
    const ids = new Set(this.project.screens.map((screen) => screen.id))
    if (ids.size !== this.project.screens.length) this.bug("screens", "two share an id")
    for (const link of this.project.links) {
      if (!ids.has(link.from) || !ids.has(link.to)) this.bug("link", `${link.from} → ${link.to}`)
      if (link.ref) this.engine.element(link.ref)
    }
  }

  // ---------- Checking ---------- //

  /** Applies an edit, checks the result every way there is, and takes it back. */
  private attempt(kind: string, edit: Edit, info: ElementInfo | null, check?: (after: ElementInfo) => true | string | false, through?: Through): void {
    const { tally, engine } = this
    const label = `${kind} at ${info ? at(info) : JSON.stringify(edit)}`
    const started = performance.now()
    let applied: ReturnType<Engine["apply"]>
    try {
      applied = engine.apply(edit)
    } catch (error) {
      if (!(error instanceof EngineError) || error.code === "stale" || /lost track|without breaking/.test(error.message)) return void this.bug(label, error)
      const reasons = tally.refused.get(kind) ?? new Map<string, number>()
      const reason = error.message.replace(/`[^`]*`/g, "`…`").replace(/\d+/g, "n")
      reasons.set(reason, (reasons.get(reason) ?? 0) + 1)
      tally.refused.set(kind, reasons)
      return this.untouched(label)
    }
    tally.edits.push(performance.now() - started)
    tally.done.set(kind, (tally.done.get(kind) ?? 0) + 1)

    // SAMPLE=1 prints a spread of diffs, to read the way a reviewer would
    if (process.env.SAMPLE && tally.done.get(kind) === Number(process.env.SAMPLE)) console.log(`${kind}: ${applied.change.summary}\n${this.shown(applied.change.id)}\n`)

    try {
      for (const { file } of applied.change.files) {
        const text = this.disk(file)
        if (/\.[jt]sx?$/.test(file)) SourceFile.parse(file, text)
        this.quiet(label, kind, file, text)
      }
      this.kept(label, kind, applied.change.id, info)
      if (check) {
        const result = check(applied.ref ? engine.element(applied.ref, through) : (info as ElementInfo))
        if (result !== true) this.bug(label, `${String(result)}\n${this.shown(applied.change.id)}`)
      }
    } catch (error) {
      this.bug(label, `${error instanceof Error ? error.message : String(error)}\n${this.shown(applied.change.id)}`)
    }
    engine.undo()
    this.untouched(label, applied.change.files.map((change) => change.file))
  }

  /** The diff may not disturb lines it has no business with, nor the file's line endings or final newline. */
  private quiet(label: string, kind: string, file: string, text: string): void {
    const before = this.originals.get(file) ?? ""
    const change = this.engine.list().at(-1)?.files.find((candidate) => candidate.file === file)
    if (!before || !change) return
    if (/\n$/.test(before) !== /\n$/.test(text) || /\r\n/.test(before) !== /\r\n/.test(text)) this.bug(label, `changed the line endings of ${file}`)
    if (/[ \t]+$/m.test(text) && !/[ \t]+$/m.test(before)) this.bug(label, `left spaces at the end of a line\n${this.shown(this.engine.list().at(-1)?.id as string)}`)
    // A small value change is a small diff
    const small = /^(style|token|prop|remove style|add style)/.test(kind)
    if (small && change.added + change.removed > 14) this.bug(label, `${change.added + change.removed} lines for one value\n${this.shown(this.engine.list().at(-1)?.id as string)}`)
  }

  /** Structural edits rearrange code; they don't rewrite it. Compares the code with its spacing taken out. */
  private kept(label: string, kind: string, id: string, info: ElementInfo | null): void {
    const step = this.engine.diff(id)
    if (step.length !== 1) return
    const [{ before, after }] = step as [(typeof step)[number]]
    const [old, now] = [letters(before), letters(after)]
    const say = (what: string): void => this.bug(label, `${what}\n${this.shown(id)}`)
    if (kind === "move") {
      // Opening `<View />` up, or closing it, is the only thing a move may add
      if (sorted(old) !== sorted(now) && Math.abs(old.length - now.length) > 40) say("a move changed code")
    }
    if (kind === "duplicate" && !contains(now, old)) say("a duplicate changed code around it")
    // In a list the key moves to the wrapper, so only what is there is compared, not the order
    // The element hands its place on screen to the wrapper, so its own styles may be written differently
    if (kind === "wrap" && !contains(sorted(now), sorted(letters(this.unstyled(before, info))))) say("a wrap changed code around it")
    if (kind === "remove" && !contains(old, now.replaceAll("{null}", "").replaceAll("null", "").replaceAll("!", ""))) say("a removal changed code around it")
  }

  /** A file without the styles on one element. */
  private unstyled(text: string, info: ElementInfo | null): string {
    const node = info && new SourceFile(info.ref.file, text).elements[info.ref.index]?.node
    const spans = (node ? [attribute(node, "style"), attribute(node, "className")] : []).flatMap((attr) => (attr ? [[startOf(attr), endOf(attr)] as const] : [])).sort((a, b) => b[0] - a[0])
    return spans.reduce((rest, [start, end]) => rest.slice(0, start) + rest.slice(end), text)
  }

  /** Files must be back to the exact bytes they had. */
  private untouched(label: string, files?: string[]): void {
    for (const file of files ?? []) if (this.disk(file) !== (this.originals.get(file) ?? this.disk(file))) {
      this.bug(label, `undo left ${file} different`)
      throw new Error("stopping: the clone is no longer what it was")
    }
  }

  // ---------- Small things ---------- //

  /** The project as opened. */
  private get project(): ReturnType<Engine["project"]> {
    return (this.known ??= this.engine.project())
  }
  private known: ReturnType<Engine["project"]> | undefined

  /** Adds an element to the coverage figures. */
  private count(info: ElementInfo): void {
    const { tally } = this
    if (!info.styles.length && !info.styleNotes?.length) return void tally.unstyled++
    const not = info.styles.filter((entry) => !entry.editable)
    if (!not.length) tally.full++
    else if (not.length < info.styles.length) tally.partly++
    else tally.none++
    for (const entry of info.styles) {
      const form = `${entry.origin}${entry.when ? " conditional" : ""}${entry.token ? " token" : ""}`
      const seen = tally.forms.get(form) ?? { editable: 0, not: 0 }
      entry.editable ? seen.editable++ : seen.not++
      tally.forms.set(form, seen)
      if (entry.reason) tally.why.set(entry.reason.replace(/`[^`]*`/g, "`…`"), (tally.why.get(entry.reason.replace(/`[^`]*`/g, "`…`")) ?? 0) + 1)
    }
  }

  /** Another valid value for a style. */
  private different(entry: StyleEntry): StyleValue {
    const options = OTHER[entry.prop] ?? (/color/i.test(entry.prop) ? ["#123456", "#654321"] : typeof entry.value === "string" && !/^\d/.test(entry.value) ? ["splay", "other"] : [23, 11])
    return options.find((option) => !same(option, entry.value)) ?? 23
  }

  /** A file as it is on disk. */
  private disk(file: string): string {
    return readFileSync(join(this.engine.root, file), "utf8")
  }

  /** The changed lines of a step, for reading failures. */
  private shown(id: string): string {
    return this.engine.diff(id).map(({ file, before, after }) => {
      const [old, now] = [splitLines(before), splitLines(after)]
      let from = 0
      while (old[from] === now[from] && from < old.length) from++
      let back = 0
      while (old.at(-1 - back) === now.at(-1 - back) && back < Math.min(old.length, now.length) - from) back++
      return `  ${file}:${from + 1}\n${old.slice(from, old.length - back).slice(0, 14).map((line) => `  - ${line.trimEnd()}`).join("\n")}\n${now.slice(from, now.length - back).slice(0, 14).map((line) => `  + ${line.trimEnd()}`).join("\n")}`
    }).join("\n")
  }

  /** Notes something that must not happen. */
  private bug(label: string, error: unknown): void {
    this.tally.bugs.push(`[${this.name}] ${label}\n  ${error instanceof Error ? (error instanceof EngineError ? error.message : error.stack) : String(error)}`)
  }
}

/** Code without its spacing. */
function letters(code: string): string {
  return code.replace(/\s+/g, "")
}

/** Its letters in order, to compare what is there whatever the arrangement. */
function sorted(code: string): string {
  return [...code].sort().join("")
}

/** Whether everything in `part` is in `whole`, in the same order. */
function contains(whole: string, part: string): boolean {
  let at = 0
  for (const letter of part) {
    at = whole.indexOf(letter, at) + 1
    if (!at) return false
  }
  return true
}

/** Where an element is, for messages. */
function at(info: ElementInfo): string {
  return `${info.ref.file}:${info.line} <${info.tag}>`
}

/** Whether two values mean the same: `#fff` and `#FFFFFF`, `700` and `"700"`. */
function same(a: StyleValue | null, b: StyleValue | null): boolean {
  return String(a).toLowerCase() === String(b).toLowerCase()
}

/** The value below which a share of the numbers lie. */
function percentile(numbers: number[], share: number): string {
  const sorted = [...numbers].sort((a, b) => a - b)
  return (sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] ?? 0).toFixed(1)
}

const names = process.argv.slice(2).filter((name) => name in APPS)
if (names.length === 1) await one(names[0] as string)
else {
  // Each app in its own process, side by side
  const codes = await Promise.all((names.length ? names : Object.keys(APPS)).map((name) => new Promise<number>((resolve) => {
    let out = ""
    const child = spawn(process.execPath, [process.argv[1] as string, name], { stdio: ["ignore", "pipe", "inherit"] })
    child.stdout.on("data", (part) => (out += part))
    child.on("close", (code) => {
      process.stdout.write(out)
      resolve(code ?? 1)
    })
  })))
  if (codes.some(Boolean)) process.exitCode = 1
  else console.log("\nEvery edit parsed, read back, stayed small, and undid to the exact bytes.")
}

/** Runs one app and prints what happened. */
async function one(name: string): Promise<void> {
  const root = clone(name)
  if (!root) {
    console.log(`${name}: not on this machine, skipped`)
    return
  }
  const started = performance.now()
  const engine = await Engine.open(root, { watch: false })
  const opened = performance.now() - started
  const run = new Run(name, engine)
  try {
    run.all()
  } catch (error) {
    run.tally.bugs.push(`[${name}] ${error instanceof Error ? error.stack : String(error)}`)
  }
  engine.close()
  rmSync(root, { recursive: true, force: true })
  const { tally } = run
  const styled = tally.elements - tally.unstyled
  const share = (part: number): string => `${part} (${((part / styled) * 100).toFixed(1)}%)`
  const attempts = [...tally.done.values()].reduce((sum, count) => sum + count, 0)
  console.log(`\n${name}: ${tally.elements} elements, ${styled} styled. Fully editable ${share(tally.full)}, partly ${share(tally.partly)}, not ${share(tally.none)}`)
  console.log(`  opened in ${opened.toFixed(0)} ms; element p50 ${percentile(tally.lookups, 0.5)} p99 ${percentile(tally.lookups, 0.99)} ms; edit p50 ${percentile(tally.edits, 0.5)} p99 ${percentile(tally.edits, 0.99)} ms; all in ${((performance.now() - started) / 1000).toFixed(1)} s`)
  console.log(`  ${attempts} edits made and undone: ${[...tally.done].sort().map(([kind, count]) => `${kind} ${count}`).join(", ")}`)
  console.log(`  style values: ${[...tally.forms].sort((a, b) => b[1].editable - a[1].editable).map(([form, seen]) => `${form} ${seen.editable}/${seen.editable + seen.not}`).join(", ")}`)
  console.log(`  not editable because: ${[...tally.why].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([why, count]) => `${count}× ${why}`).join("; ")}`)
  if (process.env.REFUSALS) for (const [kind, reasons] of tally.refused) for (const [reason, count] of [...reasons].sort((a, b) => b[1] - a[1])) console.log(`  refused ${kind}: ${count}× ${reason}`)
  if (!tally.bugs.length) return
  process.exitCode = 1
  console.log(`  ${tally.bugs.length} PROBLEMS`)
  for (const bug of tally.bugs.slice(0, Number(process.env.SHOW ?? 12))) console.log(bug)
}
