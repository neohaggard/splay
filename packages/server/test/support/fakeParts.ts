import { spawn } from "node:child_process"
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { Change, Edit, ElementInfo, ElementRef, FileChange, Project } from "@splay/protocol"
import type { Parts, RunningPreview, SourceEngine } from "../../src/ports.ts"

/** A stand-in engine: one screen, one file, text edits only. For tests about the server and not about source. */
class FakeEngine implements SourceEngine {
  private readonly changes: { change: Change; files: FileChange[] }[] = []
  constructor(readonly root: string) {}

  get canUndo() { return this.changes.some(({ change }) => !change.undone) }
  get canRedo() { return this.changes.some(({ change }) => change.undone) }

  project(): Project {
    return {
      id: "tiny", name: "Tiny", root: this.root, styling: ["stylesheet"], sections: [], links: [], isSample: false,
      screens: [{ id: "/", title: "Home", file: "src/app/index.tsx", section: "main", presentation: "stack", params: [], path: "/" }],
      tokens: [{ name: "colors.accent", group: "color", value: "#FF5A1F", file: "src/theme.ts", uses: 1, editable: true }],
    }
  }
  screen(id: string) { return this.project().screens.find((screen) => screen.id === id)! }
  element(ref: ElementRef): ElementInfo {
    return { ref, tag: ref.index ? "Text" : "View", kind: ref.index ? "text" : "container", line: 5 + ref.index, column: 5, endLine: 7, styles: [], props: [], styling: "inline", repeated: false, children: [], ...(ref.index ? { parent: { file: ref.file, index: 0 }, text: { value: "Hello", editable: true } } : {}) }
  }
  source(ref: ElementRef) { return { code: this.read(ref.file), startLine: 1, line: 5 + ref.index, endLine: 7 } }
  uses() { return { uses: [] } }
  apply(edit: Edit) {
    if (edit.type !== "text") throw new Error("The fake engine only edits text")
    const before = this.read(edit.ref.file)
    return { change: this.write([{ file: edit.ref.file, before, after: before.replace(/<Text>.*<\/Text>/, `<Text>${edit.value}</Text>`) }], `Text to ${edit.value}`), ref: edit.ref }
  }
  applyAll(edits: Edit[]) { return { ...this.apply(edits[0]!), refs: edits.flatMap((edit) => ("ref" in edit ? [edit.ref] : [])) } }
  undo() { return this.flip(this.changes.findLast(({ change }) => !change.undone), true) }
  redo() { return this.flip(this.changes.find(({ change }) => change.undone), false) }
  /** Like the real one: a step of its own, and refused when there is nothing left to take back. */
  revert(id: string) {
    const { change, files } = this.changes.find((one) => one.change.id === id)!
    if (files.every(({ file, before }) => this.read(file) === before)) throw Object.assign(new Error("That change is already gone."), { code: "unchanged" })
    return Object.assign(this.write(files.map(({ file, before }) => ({ file, before: this.read(file), after: before })), `Reverted “${change.summary}”`), { reverts: id })
  }
  /** Like the real one, a step that only took back another isn't listed, and the other is marked. */
  list() {
    const reverted = new Set(this.changes.flatMap(({ change }) => (change.reverts && !change.undone ? [change.reverts] : [])))
    return this.changes.filter(({ change }) => !change.reverts).map(({ change }) => ({ ...change, undone: change.undone || reverted.has(change.id) }))
  }
  diff(id?: string) { return this.changes.filter(({ change }) => !id || change.id === id).flatMap(({ files }) => files) }
  onFiles() { return () => {} }
  close() {}

  private read(file: string) { return readFileSync(join(this.root, file), "utf8") }
  private write(files: FileChange[], summary: string): Change {
    for (const { file, after } of files) writeFileSync(join(this.root, file), after)
    const change: Change = { id: String(this.changes.length + 1), at: Date.now(), summary, files: files.map(({ file }) => ({ file, added: 1, removed: 1 })), undone: false }
    this.changes.push({ change, files })
    return change
  }
  private flip(entry: { change: Change; files: FileChange[] } | undefined, undone: boolean) {
    if (!entry) return null
    entry.change.undone = undone
    for (const { file, before, after } of entry.files) writeFileSync(join(this.root, file), undone ? before : after)
    return entry.change
  }
}

/** Stand-ins for the engine and the preview. The preview is a real process with a child of its own, like Metro. */
export class FakeParts implements Parts {
  /** Process ids of every preview started. */
  readonly started: number[] = []
  async openSource(root: string): Promise<SourceEngine> { return new FakeEngine(root) }

  /** What the preview calls after a save. */
  onSave: Parameters<Parts["startPreview"]>[0]["onSave"] = () => {}
  /** What the preview calls when it ends by itself. */
  onEnd: Parameters<Parts["startPreview"]>[0]["onEnd"] = () => {}

  async startPreview({ onBoot, onProcess, onSave, onEnd }: Parameters<Parts["startPreview"]>[0]): Promise<RunningPreview> {
    onBoot("bundling", 0.5)
    this.onSave = onSave
    this.onEnd = onEnd
    const child = spawn(process.execPath, ["-e", `require("node:child_process").spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"]); setInterval(() => {}, 1000)`], { detached: true, stdio: "ignore" })
    onProcess(child)
    this.started.push(child.pid!)
    return {
      previewUrl: "http://app.localhost:4199",
      metroUrl: "http://127.0.0.1:4198",
      setState: () => {},
      stop: async () => void process.kill(-child.pid!, "SIGTERM"),
    }
  }
}

/** Whether any process of a group is still there. */
export function groupAlive(pid: number): boolean {
  try {
    process.kill(-pid, 0)
    return true
  } catch {
    return false
  }
}

/** Waits until something is true, checking often. */
export async function until(check: () => boolean, patience = 5000): Promise<void> {
  for (const deadline = Date.now() + patience; !check(); await new Promise((done) => setTimeout(done, 25))) if (Date.now() > deadline) throw new Error(`Still not true after ${patience} ms: ${check}`)
}
