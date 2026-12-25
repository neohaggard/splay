import { formatId, parseId, type Change, type Edit, type ElementInfo, type ElementRef, type FileChange, type Project, type Screen, type Through } from "@splay/protocol"
import { EngineError } from "./errors.ts"
import { History } from "./history/history.ts"
import { endOf, startOf } from "./source/ast.ts"
import { SourceFile, type JsxNode } from "./source/source-file.ts"
import { Versions } from "./source/versions.ts"
import { Workspace, type TextChange } from "./source/workspace.ts"
import { Model } from "./read/model.ts"
import { ProjectReader } from "./read/project.ts"
import { fillPath, paramsOf } from "./read/routes.ts"
import { entryOf } from "./read/styles.ts"
import { Editor, sentenceOf, type EditResult } from "./write/editor.ts"
import { Watcher } from "./watcher.ts"

/** Options for opening a project. */
export interface OpenOptions {
  /** Marks the app that ships with Splay. */
  isSample?: boolean
  /** Watch for changes made outside Splay. On by default. */
  watch?: boolean
}

/** Files that changed outside Splay, and whether the project itself may look different now. */
export interface OutsideChange { files: string[]; project: boolean }

/** What an edit gives back. */
export interface Applied {
  change: Change
  /** The element to select now. Absent after a removal or a token change. */
  ref?: ElementRef
  /** Tokens worth exactly what was typed, to suggest. */
  offers?: { prop: string; token: string }[]
}

/**
 * Understands an Expo app's source and edits it. Every method reads the disk as it is now, every edit is the
 * smallest change that does the job, and an edit that can't be made safely throws an `EngineError` having changed nothing.
 */
export class Engine {
  private readonly workspace: Workspace
  private readonly model: Model
  private readonly editor: Editor
  private readonly reader: ProjectReader
  private readonly history = new History()
  private readonly listeners = new Set<(change: OutsideChange) => void>()
  /** Earlier versions of each file, to tell whether an old reference still points at the same element. */
  private readonly versions = new Map<string, Versions>()
  private watcher: Watcher | null = null
  /** Where the value being dragged started, so many small edits read as one. */
  private dragging: { tag: string; say: EditResult["say"] } | null = null
  /** The parts of the project other than usage counts, to notice when they change. */
  private shape = ""
  /** The project when every file could last be read. */
  private whole?: Project

  /** Opens the Expo app at `root`, or the one inside a monorepo. */
  static async open(root: string, options: OpenOptions = {}): Promise<Engine> {
    const engine = new Engine(root, options)
    // Know every file before listening, so a late notice about an old save isn't taken for news
    for (const file of [...engine.workspace.files(), "app.json", "package.json", "tsconfig.json"]) engine.workspace.text(file)
    engine.project()
    return engine
  }

  /** Use `Engine.open`. */
  private constructor(root: string, options: OpenOptions) {
    this.workspace = new Workspace(root)
    this.workspace.onReplace = (old, bySplay) => this.versionsOf(old.file).replaced(old, bySplay)
    this.model = new Model(this.workspace)
    this.editor = new Editor(this.model)
    this.reader = new ProjectReader(this.model, options.isSample ?? false)
    if (options.watch !== false) this.watcher = new Watcher(this.workspace.layout, (files) => {
      const change = this.refresh(files)
      if (change.files.length) for (const listener of this.listeners) listener(change)
    })
  }

  /** Stops watching. The engine must not be used afterwards. */
  close(): void {
    this.watcher?.close()
    this.watcher = null
    this.listeners.clear()
  }

  /** The folder of the app that was opened. Every path is relative to it. */
  get root(): string {
    return this.workspace.layout.app
  }

  // ---------- Reading ---------- //

  /**
   * The whole project: screens, sections, links, tokens. While a file has a syntax error it is the project from before,
   * because half a file has no links or tokens, and every screen would move about until the bracket is closed.
   */
  project(): Project {
    this.workspace.relist()
    this.look()
    const project = this.reader.read()
    if (this.whole && this.workspace.hasBroken()) return this.whole
    this.whole = project
    this.shape = shapeOf(project)
    this.model.origins.titles = new Map(project.screens.map((screen) => [screen.file, screen.title]))
    return project
  }

  /** A screen with other example params. Nothing is saved. */
  screen(id: string, params: Record<string, string>): Screen {
    this.look()
    const screen = this.reader.read().screens.find((candidate) => candidate.id === id)
    if (!screen) throw new EngineError("missing", `There is no screen at ${id}.`)
    const filled = screen.params.map((param) => (params[param.name] ? { name: param.name, example: params[param.name] as string, guessed: false } : param))
    return { ...screen, params: filled, path: fillPath(id, Object.fromEntries(paramsOf(id).map((name) => [name, filled.find((param) => param.name === name)?.example ?? "1"]))) }
  }

  /** Everything about one element. With `through`, values that come in through props are followed to where they are written. */
  element(ref: ElementRef, through?: Through): ElementInfo {
    this.look()
    const { file, element } = this.find(ref)
    const { elements, styles, usage, origins } = this.model
    const { node, index, tag } = element
    const at = file.position(startOf(node))
    const chain = through && this.current(through)
    const style = origins.styles(styles, file, node, chain)
    const text = origins.text(file, node, chain)?.info
    const parent = file.enclosingElement(node)
    const component = elements.component(file, node, tag)
    const kind = elements.kind(file, node, tag)
    const refTo = (position: number): ElementRef => ({ file: file.file, index: position, hash: file.hash })
    return {
      ref: refTo(index), tag, kind, line: at.line + 1, column: at.column + 1, endLine: file.position(endOf(node)).line + 1,
      styles: style.decls.map((decl) => entryOf(decl, Math.max(1, decl.from?.uses ?? 0, usage.ofDeclaration(decl.key).length))),
      ...(style.notes.length ? { styleNotes: style.notes } : {}), ...(text ? { text } : {}), props: elements.props(file, node), styling: style.styling, repeated: elements.repeated(file, node),
      ...(parent ? { parent: refTo(file.indexOf(parent)) } : {}), children: elements.children(node).map((child) => refTo(file.indexOf(child))),
      ...(component && (component.file || kind === "component") ? { component: { name: component.name, ...(component.file ? { file: component.file } : {}), uses: usage.ofComponent(component.key).length } } : {}),
    }
  }

  /** An element's code with a few lines around it. Lines count from 1. */
  source(ref: ElementRef, context = 3): { code: string; startLine: number; line: number; endLine: number } {
    this.look()
    const { file, element } = this.find(ref)
    const line = file.position(startOf(element.node)).line
    const endLine = file.position(endOf(element.node)).line
    const lines = file.text.split(/\r?\n/)
    const from = Math.max(0, line - Math.max(0, context))
    return { code: lines.slice(from, endLine + 1 + Math.max(0, context)).join("\n"), startLine: from + 1, line: line + 1, endLine: endLine + 1 }
  }

  /** Everywhere a token, or the declaration behind one of an element's styles, is used. Always as many as `uses` and `sharedBy` say. */
  uses(target: { token: string } | { ref: ElementRef; prop: string; when?: string }): { uses: { ref: ElementRef; prop: string }[] } {
    this.look()
    if ("token" in target) {
      if (!this.model.tokens.named(target.token)) throw new EngineError("missing", `There is no token called \`${target.token}\`.`)
      return { uses: [...this.model.usage.ofToken(target.token)] }
    }
    const { file, element } = this.find(target.ref)
    const { decls } = this.model.styles.read(file, element.node)
    const matches = decls.filter((decl) => decl.prop === target.prop)
    const decl = target.when === undefined ? matches.find((candidate) => !candidate.when) ?? matches[0] : matches.find((candidate) => candidate.when === target.when)
    if (!decl) throw new EngineError("missing", `This element doesn't set \`${target.prop}\`.`)
    return { uses: [...this.model.usage.ofDeclaration(decl.key)] }
  }

  // ---------- Editing ---------- //

  /** Makes one edit and saves it as an undoable step. */
  apply(edit: Edit): Applied {
    return this.make([edit], ([checked]) => this.editor.run(checked as Edit))
  }

  /** Restyles, duplicates or removes several elements as one undoable step: all of them, or none. After a restyle, `refs` line up with `edits`. */
  applyAll(edits: Edit[]): Applied & { refs: ElementRef[] } {
    if (!Array.isArray(edits) || !edits.length) throw new EngineError("refused", "There is nothing to change.")
    let refs: ElementRef[] = []
    const applied = this.make(edits, (checked) => {
      const result = this.editor.runAll(checked)
      refs = result.refs
      return result
    })
    return { ...applied, refs }
  }

  /** Checks edits against the disk, runs them in memory, and saves and records what came of it. */
  private make(edits: Edit[], run: (checked: Edit[]) => EditResult): Applied {
    const attempt = (): { checked: Edit[]; result: EditResult; changes: TextChange[] } => {
      this.look()
      const checked = edits.map((edit) => this.checked(edit))
      const { result, changes } = this.draft(() => run(checked))
      if (!changes.length) throw new EngineError("unchanged", "It already looks like that.")
      this.save(changes)
      return { checked, result, changes }
    }
    let done: ReturnType<typeof attempt>
    try {
      done = attempt()
    } catch (error) {
      // Another program saved the file in between: start over from what it wrote
      if (!(error instanceof EngineError) || error.code !== "conflict") throw error
      done = attempt()
    }
    const { checked, result, changes } = done

    // A drag sends many edits; together they are one step from where it started
    const tag = checked.map(tagOf).join(" + ")
    let { say } = result
    if (this.dragging?.tag === tag && this.history.joining(tag)) say = { ...say, from: this.dragging.say.from }
    this.dragging = { tag, say }
    const change = this.history.record(changes, sentenceOf(say), tag)
    return { change, ...(result.ref ? { ref: result.ref } : {}), ...(result.offers.length ? { offers: result.offers } : {}) }
  }

  // ---------- History ---------- //

  /** Takes back the latest step. Null when there is none. Work done elsewhere in the same files stays. */
  undo(): Change | null {
    this.look()
    const plan = this.history.planUndo((file) => this.workspace.text(file))
    if (!plan) return null
    this.saveChecked(plan.files)
    return this.history.mark(plan.id, true)
  }

  /** Does the last undone step again. Null when there is none. */
  redo(): Change | null {
    this.look()
    const plan = this.history.planRedo((file) => this.workspace.text(file))
    if (!plan) return null
    this.saveChecked(plan.files)
    return this.history.mark(plan.id, false)
  }

  /** Takes back one step from any point, as a new step, keeping what came after it. */
  revert(id: string): Change {
    this.look()
    const plan = this.history.planRevert(id, (file) => this.workspace.text(file))
    const files = plan.files.filter((file) => file.before !== file.after)
    if (!files.length) throw new EngineError("unchanged", "That change is already gone.")
    this.saveChecked(files)
    return this.history.recordRevert(id, files, plan.summary)
  }

  /** What was done, oldest first. Whatever isn't marked `undone` really differs from when the project was opened. */
  list(): Change[] {
    this.look()
    return this.history.list((file) => this.workspace.text(file))
  }

  /** The files one step changed, or everything changed since the project was opened. */
  diff(id?: string): FileChange[] {
    this.look()
    return this.history.diff(id, (file) => this.workspace.text(file))
  }

  /** Whether there is something to undo. */
  get canUndo(): boolean {
    return this.history.canUndo
  }

  /** Whether there is something to redo. */
  get canRedo(): boolean {
    return this.history.canRedo
  }

  // ---------- Outside changes ---------- //

  /** Calls back when files change outside Splay. Returns a function that stops it. */
  onFiles(listener: (change: OutsideChange) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** Checks files against the disk, all of them when none are named, and reports the ones that really changed. */
  refresh(files?: string[]): OutsideChange {
    this.workspace.tick()
    const listed = files?.filter((file) => this.workspace.isSource(file) || /(^|\/)(app|package|tsconfig)\.json$/.test(file))
    if (!listed || listed.some((file) => !this.workspace.files().includes(file))) this.workspace.relist()
    const changed = this.workspace.refresh(listed ?? this.workspace.files())
    if (!changed.length) return { files: [], project: false }
    this.model.changed(changed)
    const before = this.shape
    let project = true
    try {
      const now = this.reader.read()
      if (this.whole && this.workspace.hasBroken()) return { files: changed, project: false }
      this.shape = shapeOf(now)
      this.model.origins.titles = new Map(now.screens.map((screen) => [screen.file, screen.title]))
      project = this.shape !== before
    } catch {
      // Half-saved files can't be judged; let the caller look again
    }
    return { files: changed, project }
  }

  // ---------- Inside ---------- //

  /** Starts a fresh look at the disk and drops what is out of date. */
  private look(): void {
    this.workspace.tick()
    const stale = this.workspace.refresh(this.workspace.files())
    if (stale.length) this.model.changed(stale)
  }

  /** Runs an edit in memory, leaving the project untouched whatever happens. */
  private draft<T>(work: () => T): { result: T; changes: TextChange[] } {
    try {
      return this.workspace.draft(work)
    } finally {
      this.model.changed(this.workspace.drafted)
    }
  }

  /** Writes texts that came from the history, after making sure they are still valid code. */
  private saveChecked(files: TextChange[]): void {
    for (const file of files) if (file.after !== null && file.after !== file.before) {
      // Going back to a version that was broken to begin with is still going back
      if (!isValid(file.file, file.after) && isValid(file.file, file.before ?? "")) throw new EngineError("conflict", `That would leave ${file.file} with a syntax error, because the file has changed since.`, "Nothing was touched. Change it by hand instead.")
    }
    this.dragging = null
    this.save(files.filter((file) => file.before !== file.after))
  }

  /** Writes files and brings everything up to date. */
  private save(files: TextChange[]): void {
    this.workspace.write(files)
    this.model.changed(files.map((file) => file.file))
  }

  /** Finds the element a reference means, refusing when the file has changed too much to be sure. */
  private find(ref: ElementRef): { file: SourceFile; element: JsxNode } {
    const file = this.workspace.require(ref.file)
    if (ref.hash && !this.versionsOf(ref.file).holds(ref.hash, ref.index, file)) {
      throw new EngineError("stale", `${ref.file} changed, so Splay can't be sure which element you mean.`, "Select it again.")
    }
    const element = file.elements[ref.index]
    if (!element) throw new EngineError("stale", "That element isn't there any more.", "Select it again.")
    return { file, element }
  }

  private versionsOf(file: string): Versions {
    let known = this.versions.get(file)
    if (!known) this.versions.set(file, (known = new Versions()))
    return known
  }

  /** Replaces the references in an edit with current ones. */
  private checked(edit: Edit): Edit {
    const current = (ref: ElementRef): ElementRef => {
      const { file, element } = this.find(ref)
      return { file: file.file, index: element.index, hash: file.hash }
    }
    if (edit.type === "token") return edit
    if (edit.type === "insert") return { ...edit, parent: current(edit.parent) }
    if (edit.type === "move") return { ...edit, ref: current(edit.ref), parent: current(edit.parent) }
    if ((edit.type === "style" || edit.type === "text") && edit.through) return { ...edit, ref: current(edit.ref), through: this.current(edit.through) }
    return { ...edit, ref: current(edit.ref) }
  }

  /**
   * The same chain with today's references. They carry no hash, so they hold while an edit is being made: text and
   * style edits never add or remove elements. An owner whose file changed too much is left as it is, and not followed.
   */
  private current(through: Through): Through {
    if (!Array.isArray(through.owners)) throw new EngineError("refused", "`through.owners` has to be the list a live element comes with.")
    return { ...through, owners: through.owners.map((owner) => {
      try {
        const ref = parseId(owner.id)
        return ref ? { ...owner, id: formatId({ file: ref.file, index: this.find(ref).element.index }) } : owner
      } catch {
        return owner
      }
    }) }
  }
}

// ---------- Helpers ---------- //

/** Whether text can be read as its kind of file. */
function isValid(file: string, text: string): boolean {
  try {
    if (/\.[cm]?[jt]sx?$/.test(file)) SourceFile.parse(file, text)
    else if (/\.json$/.test(file) && !/(^|\/)(tsconfig|jsconfig)[^/]*\.json$/.test(file)) JSON.parse(text)
    return true
  } catch {
    return false
  }
}

/** What makes two edits "the same thing", so they can become one step. Structural edits never join. */
function tagOf(edit: Edit): string {
  if (edit.type === "style") return `style ${edit.ref.file} ${edit.ref.index} ${Object.keys(edit.changes).sort().join()} ${edit.scope} ${edit.when ?? ""} ${placeOf(edit.through)}`
  if (edit.type === "text") return `text ${edit.ref.file} ${edit.ref.index} ${placeOf(edit.through)}`
  if (edit.type === "prop") return `prop ${edit.ref.file} ${edit.ref.index} ${edit.name}`
  if (edit.type === "token") return `token ${edit.name} ${edit.mode ?? "light"}`
  return `${edit.type} ${Math.random()}`
}

/** Which copy of an element an edit means, whatever version its chain was read from. */
function placeOf(through: Through | undefined): string {
  return through ? JSON.stringify([through.owners.map(({ id, item }) => [id.replace(/@\w+$/, ""), item]), through.item]) : ""
}

/** The parts of a project that matter when deciding whether it changed. */
function shapeOf(project: Project): string {
  return JSON.stringify([project.name, project.styling, project.screens, project.sections, project.links.map((link) => [link.from, link.to]), project.tokens.map((token) => [token.name, token.value, token.dark])])
}

