import { join, resolve } from "node:path"
import type { Api, ServerEvent } from "@splay/protocol"
import { SplayError } from "./errors.ts"
import { Gate } from "./http/gate.ts"
import { Listener, type Methods } from "./http/listener.ts"
import { StudioFiles } from "./http/studio.ts"
import { Simulator } from "./native/simulator.ts"
import type { Parts } from "./ports.ts"
import { OpenProject, type Boot } from "./project.ts"
import { ProjectCheck } from "./system/check.ts"
import { EditorOpener } from "./system/editor.ts"
import { FolderBrowser } from "./system/folders.ts"
import { Launches } from "./system/launches.ts"
import { Memory } from "./system/memory.ts"
import { ProcessKeeper } from "./system/processes.ts"
import { Sample } from "./system/sample.ts"

/** How to start Splay. */
export interface SplayOptions {
  parts: Parts
  /** The studio's build. */
  studioDir: string
  /** The sample app's source, when there is one. */
  sampleDir?: string
  /** First port to try. With `exactPort`, the only one. */
  port?: number
  exactPort?: boolean
  /** Where Splay keeps its own memory; `~/.splay` unless a test says otherwise. */
  home?: string
  /** Another address the studio is served from while developing it. */
  devOrigins?: string[]
  /** Hears every event the studio does, for the terminal. */
  onEvent?(event: ServerEvent): void
}

/** Every method of the API. */
type Handlers = { [M in keyof Api]: (input: Api[M]["in"]) => Promise<Api[M]["out"]> | Api[M]["out"] }

/**
 * Splay's local server. It has at most one project open, and owns everything that comes with it: source, preview,
 * simulators, and the processes behind them. `close` leaves nothing running.
 */
export class SplayServer implements Methods {
  readonly memory: Memory
  private readonly keeper = new ProcessKeeper()
  private readonly gate: Gate
  private readonly listener: Listener
  private readonly launches: Launches
  private readonly simulator = new Simulator(this.keeper)
  private readonly folders = new FolderBrowser()
  private readonly editor = new EditorOpener()
  private readonly sample: Sample
  /** What a studio that connects now should show, while the sample is being made. */
  private preparing?: Boot
  private readonly handlers: Handlers
  private project?: OpenProject
  /** Opening and closing happen one at a time, in the order they were asked for. */
  private switching: Promise<unknown> = Promise.resolve()
  private port = 0

  constructor(private readonly options: SplayOptions) {
    this.memory = new Memory(options.home)
    this.launches = new Launches(this.memory)
    this.sample = new Sample(options.sampleDir, this.memory, () => this.prepare({ type: "boot", stage: "installing" }))
    this.gate = new Gate(options.devOrigins)
    this.listener = new Listener(this.gate, new StudioFiles(options.studioDir), this)
    this.handlers = this.api()
  }

  // ---------- Life ---------- //

  /** Starts listening and returns the address to open, token included. */
  async start(): Promise<string> {
    this.port = await this.listener.listen(this.options.port ?? 4500, this.options.exactPort ?? false)
    this.launches.note({ port: this.port, token: this.gate.token })
    return this.url
  }

  /** The address to open, token included. */
  get url(): string {
    return `http://127.0.0.1:${this.port}/#token=${this.gate.token}`
  }

  /** Opens a project in place of the current one. A bad path leaves the current one open. */
  open(root: string, isSample = false): Promise<OpenProject> {
    return this.switch(async () => {
      const checked = ProjectCheck.open(root)
      // Already open and well: starting it again would only make everyone wait
      if (this.project?.root === checked && this.project.boot.stage !== "failed") return this.project
      await this.closeProject()
      const project = await OpenProject.open(checked, isSample, { parts: this.options.parts, keeper: this.keeper, memory: this.memory, emit: (event) => this.emit(event) })
      this.project = project

      // Remember it, and tell every studio
      const known = project.get()
      if (!isSample) this.memory.remember(project.root, known.name)
      this.launches.note({ port: this.port, token: this.gate.token, root: project.root })
      this.emit({ type: "project", project: known })
      return project
    })
  }

  /** Opens the user's own copy of the sample app. */
  async openSample(): Promise<OpenProject> {
    try {
      return await this.open(await this.sample.open(), true)
    } catch (error) {
      if (this.preparing) this.prepare({ type: "boot", stage: "failed", detail: (error as Error).message })
      throw error
    } finally {
      this.preparing = undefined
    }
  }

  /** Tells every studio what is happening before there is a project to tell it about. */
  private prepare(event: Boot): void {
    this.preparing = event
    this.emit(event)
  }

  /** Stops everything Splay started. Safe to call twice. */
  async close(): Promise<void> {
    await this.switch(() => this.closeProject()).catch(() => {})
    // After the project, whose closing updates the note
    this.launches.forget()
    await Promise.all([this.listener.close(), this.simulator.close()])
    await this.keeper.close()
  }

  // ---------- For the listener ---------- //

  async call(method: string, input: unknown): Promise<unknown> {
    if (!Object.hasOwn(this.handlers, method)) throw new SplayError(`There's no ${method}.`, undefined, 404)
    if (typeof input !== "object" || input === null || Array.isArray(input)) throw new SplayError("Send a JSON object.")
    return (this.handlers[method as keyof Handlers] as (input: unknown) => unknown)(input)
  }

  greeting(): ServerEvent[] {
    return [
      ...(this.preparing && !this.project ? [this.preparing] : []),
      ...(this.project ? [{ type: "project" as const, project: this.project.get() }, this.project.boot, ...(this.project.buildProblem ? [{ type: "build" as const, problem: this.project.buildProblem }] : [])] : []),
    ]
  }

  // ---------- The API ---------- //

  private api(): Handlers {
    const open = () => this.opened()
    return {
      // Projects
      "projects.recent": () => this.memory.recent(),
      "projects.browse": ({ path }) => this.folders.list(path),
      "projects.open": async (input) => ("sample" in input ? await this.openSample() : await this.open(input.root)).get(),
      "projects.close": async () => {
        await this.switch(() => this.closeProject())
        return {}
      },
      "project.get": () => this.project?.get() ?? null,

      // Screens and elements
      "screen.params": ({ screen, params }) => open().setParams(screen, params),
      "preview.state": ({ state }) => {
        open().setState(state)
        return {}
      },
      "element.get": ({ ref, through }) => open().engine.element(ref, through),
      "element.source": ({ ref, context }) => open().engine.source(ref, context),
      "element.open": async ({ ref }) => {
        const { line, column } = open().engine.element(ref)
        await this.editor.open(join(open().root, ref.file), line, column)
        return {}
      },
      "build.open": async () => {
        const { buildProblem, root } = open()
        if (!buildProblem?.file) throw new SplayError("The app compiles again.", undefined, 409)
        await this.editor.open(resolve(root, buildProblem.file), buildProblem.line ?? 1, 1)
        return {}
      },
      "usage.find": (input) => open().engine.uses(input),

      // Edits and history
      "edit.apply": (input) => ("edits" in input ? open().applyAll(input.edits) : open().apply(input.edit)),
      "history.list": () => open().engine.list(),
      "history.undo": () => ({ change: open().undo() }),
      "history.redo": () => ({ change: open().redo() }),
      "history.revert": ({ id }) => ({ change: open().revert(id) }),
      "history.diff": ({ id }) => open().engine.diff(id),

      // The real thing
      "native.status": () => this.simulator.status(),
      "native.capture": async ({ screen, udid }) => {
        const image = await this.simulator.capture({ root: open().root, metroUrl: open().running().metroUrl, path: open().screen(screen).path, udid })
        return { image, at: Date.now() }
      },
    }
  }

  private opened(): OpenProject {
    if (!this.project) throw new SplayError("No project is open.", "Open an Expo app first.", 409)
    return this.project
  }

  private emit(event: ServerEvent): void {
    this.listener.broadcast(event)
    this.options.onEvent?.(event)
  }

  private switch<T>(work: () => Promise<T>): Promise<T> {
    const result = this.switching.then(work)
    this.switching = result.catch(() => {})
    return result
  }

  private async closeProject(): Promise<void> {
    const { project } = this
    this.project = undefined
    await project?.close()
    if (project) this.launches.note({ port: this.port, token: this.gate.token })
  }
}
