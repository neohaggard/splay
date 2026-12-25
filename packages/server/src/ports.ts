import type { ChildProcess } from "node:child_process"
import type { BuildProblem, Change, Edit, ElementInfo, ElementRef, FileChange, Project, Screen, Through } from "@splay/protocol"

/**
 * What the server needs from the parts that read source and run the app. `@splay/engine` and `@splay/bridge` provide
 * these; tests can stand in for them.
 */

// ---------- Source ---------- //

/** Reads and edits one project's source, and owns its history. Refusals throw with a `message` and maybe a `hint`. */
export interface SourceEngine {
  /** The app folder actually opened; a monorepo's root resolves to its Expo app. */
  readonly root: string
  readonly canUndo: boolean
  readonly canRedo: boolean
  project(): Project
  /** A screen with its path filled in from these params. Stores nothing. */
  screen(id: string, params: Record<string, string>): Screen
  element(ref: ElementRef, through?: Through): ElementInfo
  source(ref: ElementRef, context?: number): { code: string; startLine: number; line: number; endLine: number }
  uses(of: { token: string } | { ref: ElementRef; prop: string }): { uses: { ref: ElementRef; prop: string }[] }
  apply(edit: Edit): { change: Change; ref?: ElementRef; offers?: { prop: string; token: string }[] }
  /** Changes the styles of several elements as one change, all or nothing. */
  applyAll(edits: Edit[]): ReturnType<SourceEngine["apply"]> & { refs: ElementRef[] }
  undo(): Change | null
  redo(): Change | null
  revert(id: string): Change
  list(): Change[]
  diff(id?: string): FileChange[]
  /** Hears about files changed outside Splay. `project` is true when screens, links or tokens may have changed. */
  onFiles(listener: (changed: { files: string[]; project: boolean }) => void): () => void
  close(): void
}

// ---------- Preview ---------- //

export type BootStage = "reading" | "starting" | "bundling" | "ready" | "failed"

/** One project's app, running for the web. */
export interface RunningPreview {
  previewUrl: string
  /** Expo's own server, which the simulator talks to. */
  metroUrl: string
  /** Starts every frame from storage captured in one of them; `null` starts them empty. */
  setState(state: unknown): void
  stop(): Promise<void>
}

/** How to start a preview. `onProcess` must be called with every process right after it starts. */
export interface PreviewOptions {
  root: string
  /** Splay's own folder, for anything the preview needs to keep. */
  home: string
  onBoot(stage: BootStage, progress?: number, detail?: string): void
  onProcess(child: ChildProcess): void
  /** Called after each save: with null once the running app has it, or with what stops it from compiling. */
  onSave(problem: BuildProblem | null): void
  /** Called when the running app ends by itself. */
  onEnd(): void
}

/** How the server gets both parts. */
export interface Parts {
  openSource(root: string, options: { isSample: boolean }): Promise<SourceEngine>
  startPreview(options: PreviewOptions): Promise<RunningPreview>
}
