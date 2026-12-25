import type { ChildProcess } from "node:child_process"
import { isAbsolute, relative } from "node:path"
import type { BuildProblem, Change, Edit, Project, Screen, ServerEvent } from "@splay/protocol"
import { explain, SplayError } from "./errors.ts"
import type { Parts, RunningPreview, SourceEngine } from "./ports.ts"
import { ProjectCheck } from "./system/check.ts"
import type { Memory } from "./system/memory.ts"
import type { ProcessKeeper } from "./system/processes.ts"

/** An app that was started again and ends this soon would only keep doing so. */
const STAYS_UP = 20_000

/** The order of a start. A preview that reports an earlier stage again only adds detail to the current one. */
const STAGES = ["reading", "starting", "bundling", "ready", "failed"]

/** What an open project uses from the rest of the server. */
export interface Surroundings {
  parts: Parts
  keeper: ProcessKeeper
  memory: Memory
  emit(event: ServerEvent): void
}

export type Boot = Extract<ServerEvent, { type: "boot" }>

/** The one project that is open: its source and its running preview. */
export class OpenProject {
  boot: Boot = { type: "boot", stage: "reading" }
  private preview?: RunningPreview
  private starting?: Promise<void>
  private readonly processes: ChildProcess[] = []
  private closed = false
  /** When the preview last came up. */
  private readyAt = 0
  /** Whether it was started again after ending by itself. */
  private isRestarted = false
  /** Why the latest save doesn't compile, while it doesn't. */
  buildProblem: BuildProblem | null = null
  private lastSent = ""
  private resend?: NodeJS.Timeout

  private constructor(readonly engine: SourceEngine, private readonly around: Surroundings) {}

  /** Reads the source, then starts the preview without waiting for it: `boot` events say how that goes. */
  static async open(root: string, isSample: boolean, around: Surroundings): Promise<OpenProject> {
    around.emit({ type: "boot", stage: "reading" })
    const engine = await around.parts.openSource(root, { isSample })
    // A monorepo's root resolves to the app inside it, which needs the same checks
    try {
      if (engine.root !== root) ProjectCheck.open(engine.root)
    } catch (error) {
      engine.close()
      throw error
    }

    const project = new OpenProject(engine, around)
    engine.onFiles(({ files, project: changed }) => {
      around.emit({ type: "files", files })
      if (changed) project.sendIfChanged()
    })
    project.starting = project.start()
    return project
  }

  // ---------- What it is ---------- //

  get root(): string {
    return this.engine.root
  }

  /** The project as the studio sees it, with the example params the user chose filled in. */
  get(): Project {
    const project = this.engine.project()
    const chosen = this.around.memory.params(this.root)
    return { ...project, screens: project.screens.map((screen) => (chosen[screen.id] ? this.engine.screen(screen.id, chosen[screen.id]!) : screen)) }
  }

  /** Finds a screen by its route, title or file. */
  screen(name: string): Screen {
    const { screens } = this.get()
    const wanted = name.toLowerCase()
    const found = screens.find((screen) => screen.id === name) ?? screens.find((screen) => screen.path === name || screen.file === name || screen.title.toLowerCase() === wanted)
    if (!found) throw new SplayError(`There's no screen called ${name}.`, `The screens are: ${screens.map((screen) => screen.id).join(", ")}.`, 404)
    return found
  }

  setParams(id: string, params: Record<string, string>): Screen {
    const screen = this.engine.screen(id, params)
    this.around.memory.setParams(this.root, id, params)
    this.sendIfChanged()
    return screen
  }

  // ---------- Changing it ---------- //

  apply(edit: Edit): ReturnType<SourceEngine["apply"]> {
    const result = this.engine.apply(edit)
    this.announce(result.change)
    return result
  }

  applyAll(edits: Edit[]): ReturnType<SourceEngine["applyAll"]> {
    const result = this.engine.applyAll(edits)
    this.announce(result.change)
    return result
  }

  undo(): Change | null {
    return this.announce(this.engine.undo())
  }

  redo(): Change | null {
    return this.announce(this.engine.redo())
  }

  revert(id: string): Change {
    return this.announce(this.engine.revert(id))!
  }

  // ---------- Running it ---------- //

  /** The running preview, or an error that says how starting it went. */
  running(): RunningPreview {
    if (this.preview && this.boot.stage !== "failed") return this.preview
    if (this.boot.stage === "failed") throw new SplayError("The app isn't running, so there's nothing to show.", this.boot.detail)
    throw new SplayError("The app is still starting.", "Try again in a few seconds.", 503)
  }

  setState(state: unknown): void {
    this.running().setState(state)
  }

  async close(): Promise<void> {
    this.closed = true
    clearTimeout(this.resend)
    this.engine.close()
    await this.preview?.stop()
    // A start still in progress is cut short by ending its processes
    await Promise.all(this.processes.map((child) => this.around.keeper.stop(child)))
    await this.starting
  }

  // ---------- Telling the studio ---------- //

  /** Tells every studio about a change, and about the project when the change altered its screens or tokens. */
  private announce(change: Change | null): Change | null {
    if (change) {
      this.around.emit({ type: "change", change, canUndo: this.engine.canUndo, canRedo: this.engine.canRedo })
      this.sendIfChanged()
    }
    return change
  }

  /** Sends the project again if it is different. Waits a moment, so a drag doesn't send it sixty times a second. */
  private sendIfChanged(): void {
    clearTimeout(this.resend)
    this.resend = setTimeout(() => {
      const project = this.get()
      const text = JSON.stringify(project)
      if (text !== this.lastSent) this.around.emit({ type: "project", project })
      this.lastSent = text
    }, 150)
  }

  /** Tells the studio when the code stops compiling and when it does again, with the file as the project knows it. */
  private tellBuild(problem: BuildProblem | null): void {
    if (!problem && !this.buildProblem) return
    const file = problem?.file && isAbsolute(problem.file) ? relative(this.root, problem.file) : problem?.file
    this.buildProblem = problem && {
      message: plainProblem(problem),
      ...(file ? { file: file.startsWith("..") ? problem.file : file } : {}),
      ...(problem.line ? { line: problem.line } : {}),
    }
    this.around.emit({ type: "build", problem: this.buildProblem })
  }

  private report(boot: Omit<Boot, "type">): void {
    if (this.closed) return
    this.boot = { type: "boot", ...boot }
    this.around.emit(this.boot)
  }

  /** The app ended by itself, most often because it ran out of memory. Starts it again, unless that wouldn't last. */
  private async restart(): Promise<void> {
    const ended = this.preview
    if (this.closed || !ended) return
    this.preview = undefined
    this.tellBuild(null)
    const lasted = !this.isRestarted || performance.now() - this.readyAt > STAYS_UP
    this.isRestarted = true
    if (lasted) this.report({ stage: "starting", detail: "The app stopped by itself." })
    await ended.stop().catch(() => {})
    if (this.closed) return
    if (lasted) return this.start()
    this.report({ stage: "failed", detail: "The app keeps stopping by itself. Run `npx expo start --web` in its folder to see why." })
  }

  private async start(): Promise<void> {
    const report = (boot: Omit<Boot, "type">) => this.report(boot)
    try {
      report({ stage: "starting" })
      const preview = await this.around.parts.startPreview({
        root: this.root,
        home: this.around.memory.dir,
        // Ready is said once, below, when there is an address to go with it
        onBoot: (stage, progress, detail) => {
          if (stage === "ready") return
          const later = STAGES.indexOf(stage) > STAGES.indexOf(this.boot.stage)
          if (later || stage === this.boot.stage || detail) report({ stage: later ? stage : this.boot.stage, progress, detail })
        },
        onProcess: (child) => {
          this.around.keeper.track(child)
          this.processes.push(child)
          if (this.closed) void this.around.keeper.stop(child)
        },
        onSave: (problem) => this.tellBuild(problem),
        onEnd: () => void (this.starting = this.restart()),
      })
      if (this.closed) return await preview.stop()
      this.preview = preview
      this.readyAt = performance.now()
      report({ stage: "ready", previewUrl: preview.previewUrl })
    } catch (error) {
      const { message, hint } = explain(error)
      report({ stage: "failed", detail: hint ? `${message} ${hint}` : message })
    }
  }
}

/** The compiler's reason alone: no error class, no path, no code frame, since the file and line are said beside it. */
function plainProblem({ message, file }: BuildProblem): string {
  const [first = ""] = message.split("\n")
  // The message names the file in full, `file` may name it from the project's folder
  const at = file ? first.indexOf(`${file}: `) : -1
  const reason = (at < 0 ? first : first.slice(at + file!.length + 2)).replace(/^\w*Error: /, "").replace(/\s*\(\d+:\d+\)\s*$/, "").trim()
  return reason || "The code doesn't compile."
}
