import type { Change, Edit, ElementInfo, ElementRef, FileChange, StyleEntry, StyleValue } from "@splay/protocol"

import { createModel } from "./shoal"
import { node, parentOf, walk, type FileDef, type Model, type Node, type Val } from "./model"
import { printAll, printFile, rawOf } from "./print"
import { idOf, tokenValue } from "./render"

/** An edit with its element pinned by uid, so replaying history after a revert still finds it. */
type Op = { edit: Edit; uid?: string; parentUid?: string; seed: string }
let seeds = 0
interface Entry { change: Change; ops: Op[]; files: FileChange[]; key: string }

const WORDS: Record<string, string> = {
  backgroundColor: "background", color: "colour", borderRadius: "corners", paddingHorizontal: "side padding", paddingVertical: "top and bottom padding", paddingTop: "top padding", paddingBottom: "bottom padding",
  paddingLeft: "left padding", paddingRight: "right padding", fontSize: "text size", fontWeight: "weight", lineHeight: "line height", letterSpacing: "letter spacing", flexDirection: "direction", alignItems: "alignment", justifyContent: "distribution",
}
const word = (p: string) => WORDS[p] ?? p.replace(/([A-Z])/g, " $1").toLowerCase()

/** Reads and edits the sample's source, with history. Every state is the base app plus the changes still standing. */
export class MockEngine {
  model: Model = createModel()
  private entries: Entry[] = []
  private redoable: Entry[] = []
  private listeners = new Set<() => void>()

  onChange(fn: () => void) { this.listeners.add(fn); return () => { this.listeners.delete(fn) } }

  // ─────────── Reading ───────────

  find(ref: ElementRef): { file: FileDef; node: Node } {
    const file = this.model.files[ref.file], n = file && walk(file.root)[ref.index]
    if (!file || !n) throw new Error("That element isn't in the file any more. Select it again.")
    return { file, node: n }
  }

  refOf(file: string, uid: string): ElementRef {
    const [, index, hash] = idOf(this.model, file, uid).match(/#(\d+)@(.+)$/)!
    return { file, index: Number(index), hash }
  }

  info(ref: ElementRef): ElementInfo {
    const { file, node: n } = this.find(ref), at = printFile(file).lines.get(n.uid)!, all = walk(file.root), parent = parentOf(file.root, n.uid), component = this.model.files[`components/${n.tag}.tsx`]
    const styles = new Map<string, StyleEntry>()
    const add = (entries: Record<string, Val>, origin: "sheet" | "inline", sheet?: string) => {
      for (const [prop, v] of Object.entries(entries)) {
        const token = typeof v === "object" && "t" in v ? v.t : undefined, computed = typeof v === "object" && "e" in v
        styles.set(prop, {
          prop, raw: rawOf(v), origin, sheet: sheet && `styles.${sheet}`, token, value: token ? tokenValue(this.model, token, "light") ?? null : computed ? null : (v as StyleValue),
          sharedBy: sheet ? all.filter(x => x.sheets.includes(sheet)).length : 1, editable: !computed, reason: computed ? (v as { why?: string }).why ?? "This is worked out while the app runs." : undefined,
        })
      }
    }
    n.sheets.forEach(s => add(file.styles[s] ?? {}, "sheet", s))
    add(n.inline, "inline")
    return {
      ref: this.refOf(file.path, n.uid), tag: n.tag, line: at.line, column: at.column, endLine: at.endLine, styles: [...styles.values()],
      kind: component || ["Scene", "Icon", "TideCurve"].includes(n.tag) ? "component" : n.tag === "Text" ? "text" : "container",
      text: n.text === undefined ? undefined : n.text.includes("{") ? { value: n.text, editable: false, reason: "These words come from the app's data, so there is nothing to type here." } : { value: n.text, editable: true },
      props: Object.entries(n.props).map(([name, v]) => { const open = typeof v !== "object" && !String(v).includes("{"); return { name, raw: rawOf(v), value: open ? (v as string) : null, editable: open } }),
      styling: n.sheets.length ? "sheet" : Object.keys(n.inline).length ? "inline" : "none", repeated: !!n.each,
      parent: parent && this.refOf(file.path, parent.uid), children: n.children.map(c => this.refOf(file.path, c.uid)),
      component: component ? { name: n.tag, file: component.path, uses: Object.values(this.model.files).flatMap(f => walk(f.root)).filter(x => x.tag === n.tag).length } : undefined,
    }
  }

  usage(q: { token: string } | { ref: ElementRef; prop: string }): { uses: { ref: ElementRef; prop: string }[] } {
    const uses: { ref: ElementRef; prop: string }[] = []
    if ("token" in q) {
      for (const f of Object.values(this.model.files)) for (const n of walk(f.root)) for (const layer of [...n.sheets.map(s => f.styles[s] ?? {}), n.inline]) for (const [prop, v] of Object.entries(layer)) if (typeof v === "object" && "t" in v && v.t === q.token) uses.push({ ref: this.refOf(f.path, n.uid), prop })
      return { uses }
    }
    const { file, node: n } = this.find(q.ref), sheet = [...n.sheets].reverse().find(s => q.prop in (file.styles[s] ?? {}))
    return { uses: walk(file.root).filter(x => (sheet ? x.sheets.includes(sheet) : x === n)).map(x => ({ ref: this.refOf(file.path, x.uid), prop: q.prop })) }
  }

  source(ref: ElementRef, context = 4) {
    const { file, node: n } = this.find(ref), { code, lines } = printFile(file), at = lines.get(n.uid)!, all = code.split("\n"), start = Math.max(1, at.line - context)
    return { code: all.slice(start - 1, Math.min(at.endLine, at.line + 10) + context).join("\n"), startLine: start, line: at.line, endLine: at.endLine }
  }

  tokenUses(name: string) { return this.usage({ token: name }).uses.length }

  // ─────────── Editing ───────────

  apply(edits: Edit[]): { change: Change; ref?: ElementRef } {
    const ops = edits.map<Op>(edit => ({ edit, uid: "ref" in edit ? this.find(edit.ref).node.uid : undefined, parentUid: "parent" in edit ? this.find(edit.parent).node.uid : undefined, seed: `+${++seeds}` }))
    const label = this.describe(edits[0]!) + (edits.length > 1 ? `, on ${edits.length} elements` : ""), before = structuredClone(this.model), beforeText = printAll(before)
    let made: { file: string; uid: string } | undefined
    for (const op of ops) made = this.run(op) ?? made

    const first = edits[0]!, key = edits.length === 1 && (first.type === "style" || first.type === "token" || first.type === "text") ? `${first.type}:${ops[0]!.uid ?? (first as { name: string }).name}:${first.type === "style" ? Object.keys(first.changes).join() : ""}` : `${Date.now()}${Math.random()}`
    const last = this.entries.at(-1)
    if (last && !last.change.undone && last.key === key && Date.now() - last.change.at < 1200) {
      last.ops.push(...ops)
      last.files = this.diff(Object.fromEntries(last.files.map(f => [f.file, f.before])), beforeText)
      Object.assign(last.change, { at: Date.now(), summary: this.merge(last.change.summary, label), files: countLines(last.files) })
      return this.finish(last, made)
    }
    const files = this.diff({}, beforeText), entry: Entry = { ops, files, key, change: { id: `c${Date.now().toString(36)}${this.entries.length}`, at: Date.now(), summary: label, files: countLines(files), undone: false } }
    this.entries.push(entry)
    this.redoable = []
    return this.finish(entry, made)
  }

  private finish(entry: Entry, made?: { file: string; uid: string }) {
    this.emit()
    return { change: { ...entry.change }, ref: made && this.refOf(made.file, made.uid) }
  }

  /** "Padding 16 → 18" then "Padding 18 → 24" is one step: "Padding 16 → 24". */
  private merge(a: string, b: string) { return a.includes(" → ") && b.includes(" → ") ? `${a.split(" → ")[0]} → ${b.split(" → ")[1]}` : b }

  private diff(earlier: Record<string, string>, before: Record<string, string>): FileChange[] {
    const after = printAll(this.model)
    return Object.keys(after).filter(f => (earlier[f] ?? before[f]) !== after[f]).map(file => ({ file, before: earlier[file] ?? before[file] ?? "", after: after[file]! }))
  }

  private describe(edit: Edit): string {
    if (edit.type === "token") { const tk = this.model.tokens.find(x => x.name === edit.name); return `${edit.name} ${edit.mode === "dark" ? tk?.dark : tk?.value} → ${edit.value}` }
    const { file, node: n } = this.find("ref" in edit ? edit.ref : edit.parent), name = n.sheets[0] ? n.sheets[0].replace(/([A-Z])/g, " $1").toLowerCase() : n.tag.toLowerCase(), Name = name[0]!.toUpperCase() + name.slice(1)
    switch (edit.type) {
      case "style": {
        const props = Object.keys(edit.changes), p = props[0]!, info = this.info(edit.ref).styles.find(s => s.prop === p), v = edit.changes[p], show = (x: unknown) => (x && typeof x === "object" ? (x as { token: string }).token : x ?? "none")
        const where = edit.scope === "shared" && (info?.sharedBy ?? 1) > 1 ? ` on all ${info!.sharedBy}` : ""
        return props.length > 1 ? `${Name}: ${props.length} style changes${where}` : v === null ? `${Name}: ${word(p)} removed${where}` : info ? `${Name} ${word(p)}${where} ${info.token ?? info.value} → ${show(v)}` : `${Name}: ${word(p)} set to ${show(v)}`
      }
      case "text": return `“${n.text}” → “${edit.value}”`
      case "prop": return `${n.tag} ${edit.name} → ${edit.value}`
      case "move": return `${Name} moved in ${file.name}`
      case "duplicate": return `${Name} duplicated`
      case "remove": return `${Name} removed from ${file.name}`
      case "wrap": return `${Name} wrapped in a ${edit.direction}`
      case "insert": return `New ${edit.what} in ${name}`
    }
  }

  private run({ edit, uid, parentUid, seed }: Op): { file: string; uid: string } | undefined {
    if (edit.type === "token") { const tk = this.model.tokens.find(x => x.name === edit.name); if (tk) edit.mode === "dark" ? (tk.dark = edit.value) : (tk.value = edit.value); return }
    const id = uid ?? parentUid!, file = Object.values(this.model.files).find(f => walk(f.root).some(n => n.uid === id))
    if (!file) return
    const all = walk(file.root), n = all.find(x => x.uid === id)!, parent = parentOf(file.root, id)
    switch (edit.type) {
      case "style": for (const [prop, v] of Object.entries(edit.changes)) this.setStyle(file, n, prop, v && typeof v === "object" ? { t: v.token } : v, edit.scope); return { file: file.path, uid: n.uid }
      case "text": n.text = edit.value; return { file: file.path, uid: n.uid }
      case "prop": if (edit.value === null) delete n.props[edit.name]; else n.props[edit.name] = edit.value; return { file: file.path, uid: n.uid }
      case "remove": if (parent) parent.children = parent.children.filter(c => c !== n); return parent && { file: file.path, uid: parent.uid }
      case "duplicate": { if (!parent) return; const copy = this.copy(n, seed); parent.children.splice(parent.children.indexOf(n) + 1, 0, copy); return { file: file.path, uid: copy.uid } }
      case "wrap": { if (!parent) return; const box = node("View", "", { inline: { flexDirection: edit.direction, gap: { t: "space.md" } } }, undefined, [n]); box.uid = `w${uid}${seed}`; parent.children[parent.children.indexOf(n)] = box; return { file: file.path, uid: box.uid } }
      case "move": { const to = all.find(x => x.uid === parentUid); if (!to || !parent) return; parent.children = parent.children.filter(c => c !== n); to.children.splice(edit.at, 0, n); return { file: file.path, uid: n.uid } }
      case "insert": {
        const made = { view: () => node("View", "", { inline: { backgroundColor: { t: "colors.foam" }, borderRadius: { t: "radius.md" }, padding: { t: "space.lg" }, minHeight: 72 } }), text: () => node("Text", "", { inline: { fontSize: { t: "type.body" }, color: { t: "colors.ink" } } }, "New text"),
          image: () => node("View", "", { inline: { height: 160, borderRadius: { t: "radius.md" }, overflow: "hidden" } }, undefined, [node("Scene", "", { props: { kind: "cove" } })]), button: () => node("Pressable", "", { inline: { backgroundColor: { t: "colors.sea" }, borderRadius: { t: "radius.full" }, padding: { t: "space.lg" }, alignItems: "center" } }, undefined, [node("Text", "", { inline: { fontSize: 16, fontWeight: "700", color: { t: "colors.onSea" } } }, "Button")]) }[edit.what]()
        walk(made).forEach((x, i) => (x.uid = `i${seed}.${i}`))
        n.children.splice(edit.at, 0, made)
        return { file: file.path, uid: made.uid }
      }
    }
  }

  private copy(n: Node, seed: string): Node { const c = structuredClone(n); for (const x of walk(c)) x.uid += seed; return c }

  private setStyle(file: FileDef, n: Node, prop: string, v: Val | null, scope: "one" | "shared") {
    const sheet = [...n.sheets].reverse().find(s => prop in (file.styles[s] ?? {})) ?? n.sheets.at(-1), alone = sheet && walk(file.root).filter(x => x.sheets.includes(sheet)).length === 1
    const target = prop in n.inline || !sheet || (scope === "one" && !alone) ? n.inline : (file.styles[sheet] = { ...file.styles[sheet] })
    if (v === null) delete target[prop]; else target[prop] = v
  }

  // ─────────── History ───────────

  get history(): Change[] { return this.entries.map(x => ({ ...x.change })) }
  get canUndo() { return this.entries.some(x => !x.change.undone) }
  get canRedo() { return this.redoable.length > 0 }

  undo(): Change | null { const last = this.entries.findLast(x => !x.change.undone); if (!last) return null; this.redoable.push(last); return this.toggle(last, true) }
  redo(): Change | null { const next = this.redoable.pop(); return next ? this.toggle(next, false) : null }
  revert(id: string): Change { const x = this.entries.find(y => y.change.id === id); if (!x) throw new Error("That change isn't in this session."); return this.toggle(x, true) }

  diffOf(id?: string): FileChange[] {
    if (id) return this.entries.find(x => x.change.id === id)?.files ?? []
    const before = printAll(createModel()), after = printAll(this.model)
    return Object.keys(after).filter(f => before[f] !== after[f]).map(file => ({ file, before: before[file]!, after: after[file]! }))
  }

  private toggle(entry: Entry, undone: boolean): Change {
    entry.change.undone = undone
    entry.key = ""
    const fresh = MockEngine.base
    this.model = structuredClone(fresh)
    this.entries.filter(x => !x.change.undone).forEach(x => x.ops.forEach(op => this.run(op)))
    this.emit()
    return { ...entry.change }
  }

  /** One base for replay, so uids match between the first model and every rebuilt one. */
  private static base: Model = createModel()
  private emit() { this.listeners.forEach(fn => fn()) }
}

const countLines = (files: FileChange[]) => files.map(({ file, before, after }) => {
  const a = before.split("\n"), b = after.split("\n"), left = new Map<string, number>()
  a.forEach(l => left.set(l, (left.get(l) ?? 0) + 1))
  let added = 0
  for (const l of b) { const n = left.get(l) ?? 0; if (n) left.set(l, n - 1); else added++ }
  return { file, added, removed: [...left.values()].reduce((s, n) => s + n, 0) }
})
