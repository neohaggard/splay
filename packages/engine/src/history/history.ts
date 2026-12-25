import type { Change, FileChange } from "@splay/protocol"
import { EngineError } from "../errors.ts"
import type { TextChange } from "../source/workspace.ts"
import { countChanges, merge, mergeWords } from "./diff.ts"

/** One step with the exact texts on both sides. */
interface Step {
  change: Change
  files: TextChange[]
  /** What it changed. Steps with the same tag made close together become one. */
  tag?: string
  /** Set once it was undone or done again: nothing joins it any more. */
  closed?: boolean
  /** Earlier steps this one took back. It is then their undoing and no change of its own. */
  tookBack: Step[]
}

/** What is in a file now, or null when it doesn't exist. */
type Read = (file: string) => string | null

/** Edits to the same thing within this many milliseconds are one step. */
const MERGE_WINDOW = 900

/** Steps kept. Older ones can no longer be undone. */
const LIMIT = 500

/** How many earlier steps are tried together when looking for what a new one took back. */
const LOOK_BACK = 50

/**
 * What was done, and how to take it back. It holds texts and works out new ones; the engine writes them.
 * When a file has other work in it by now, only this step's lines are taken back, or nothing at all.
 */
export class History {
  private readonly steps: Step[] = []
  /** The first text known of every file that was changed, however long ago. */
  private readonly first = new Map<string, string>()
  private counter = 0

  /**
   * What was done, oldest first. The ones not marked `undone` are what differs from when the project was opened: a step that
   * only took back others isn't listed, and those others are marked, as is one whose lines were put back in some other program.
   */
  list(read: Read): Change[] {
    const standing = this.standing()
    const texts = new Map<string, string | null>()
    const now: Read = (file) => {
      if (!texts.has(file)) texts.set(file, read(file))
      return texts.get(file) as string | null
    }
    return this.steps.filter((step) => !step.tookBack.length).map((step) => ({ ...step.change, undone: !standing.has(step) || this.isGone(step, now) }))
  }

  /** Whether there is something to take back. */
  get canUndo(): boolean {
    return this.steps.some((step) => !step.change.undone)
  }

  /** Whether the last thing taken back can be done again. */
  get canRedo(): boolean {
    return this.steps.at(-1)?.change.undone ?? false
  }

  /**
   * Records a step that has just been written. With a `tag`, it joins the previous step when that was the same thing
   * a moment ago; `summarise` then words the joined step.
   */
  record(files: TextChange[], summary: string, tag?: string, at = Date.now()): Change {
    // Doing something new gives up what was undone
    while (this.steps.at(-1)?.change.undone) this.steps.pop()
    for (const { file, before } of files) if (!this.first.has(file)) this.first.set(file, before)
    const last = this.steps.at(-1)
    if (tag && last && this.joining(tag, at) && joins(last.files, files)) {
      last.files = joined(last.files, files)
      last.change = { ...last.change, at, summary, files: counts(last.files) }
      this.steps.pop()
      // Back where it began, so there is nothing to list or take back
      if (last.files.every((file) => file.before === file.after)) return last.change
      last.tookBack = this.takenBackBy(last.files, tag)
      this.steps.push(last)
      return last.change
    }
    const change: Change = { id: `c${++this.counter}`, at, summary, files: counts(files), undone: false }
    this.add({ change, files, tookBack: this.takenBackBy(files, tag), ...(tag ? { tag } : {}) })
    return change
  }

  /** Records the taking back of a step, which has just been written. */
  recordRevert(id: string, files: TextChange[], summary: string): Change {
    const step = this.find(id)
    while (this.steps.at(-1)?.change.undone) this.steps.pop()
    const change: Change = { id: `c${++this.counter}`, at: Date.now(), summary, files: counts(files), undone: false, reverts: id }
    this.add({ change, files, tookBack: [step] })
    return change
  }

  /** Whether an edit with this tag would join the last step now. */
  joining(tag: string, at = Date.now()): boolean {
    const last = this.steps.at(-1)
    return Boolean(last && !last.closed && !last.change.undone && last.tag === tag && at - last.change.at < MERGE_WINDOW)
  }

  /** The step undo would take back, and the texts that do it. */
  planUndo(read: Read): { id: string; files: TextChange[] } | null {
    const step = this.steps.findLast((candidate) => !candidate.change.undone)
    return step ? { id: step.change.id, files: takeBack(step, read, "undo") } : null
  }

  /** The step redo would do again, and the texts that do it. */
  planRedo(read: Read): { id: string; files: TextChange[] } | null {
    const index = this.steps.findIndex((candidate) => candidate.change.undone)
    const step = this.steps[index]
    return step ? { id: step.change.id, files: step.files.map((file) => carry(file.file, file.before, file.after, read(file.file), `redo “${step.change.summary}”`)) } : null
  }

  /** The texts that take back one step from the middle, leaving later ones in place. */
  planRevert(id: string, read: Read): { summary: string; files: TextChange[] } {
    const step = this.find(id)
    if (!this.standing().has(step)) throw new EngineError("unchanged", `“${step.change.summary}” is already undone.`)
    return { summary: `Reverted “${step.change.summary}”`, files: takeBack(step, read, "revert") }
  }

  /** Marks a step undone or done, after its texts were written. */
  mark(id: string, undone: boolean): Change {
    const step = this.find(id)
    step.change = { ...step.change, undone }
    step.closed = true
    return step.change
  }

  /** What one step changed, or everything since the project was opened. */
  diff(id: string | undefined, read: Read): FileChange[] {
    if (id) return this.find(id).files
    return [...this.first].map(([file, before]) => ({ file, before, after: read(file) ?? "" })).filter((change) => change.before !== change.after)
  }

  // ---------- What still stands ---------- //

  /** The steps whose work wasn't taken back: neither undone, nor reverted by a later step that stands itself. */
  private standing(): Set<Step> {
    const standing = new Set<Step>()
    const gone = new Set<Step>()
    for (const step of [...this.steps].reverse()) {
      if (step.change.undone || gone.has(step)) continue
      standing.add(step)
      for (const earlier of step.tookBack) gone.add(earlier)
    }
    return standing
  }

  /** Whether none of a step's work is in the files any more, for example because another program put them back. */
  private isGone(step: Step, now: Read): boolean {
    if (step.files.every(({ file }) => now(file) === this.first.get(file))) return true
    return step.files.every((file) => file.before === file.after || back(file, now(file.file)) === now(file.file))
  }

  /**
   * The earlier steps that a new one takes back, when it leaves its files exactly as if they had never happened: padding
   * from 16 to 20 and to 16 again is no change. Tried on the texts, so it holds whatever kind of edit it was.
   */
  private takenBackBy(files: TextChange[], tag: string | undefined): Step[] {
    const touched = new Set(files.map((file) => file.file))
    const standing = this.standing()
    const earlier = this.steps.filter((step) => standing.has(step) && !step.tookBack.length && step.files.every((file) => touched.has(file.file))).reverse()
    const total = (step: TextChange[]): string => counts(step).map(({ file, added, removed }) => `${file} ${added} ${removed}`).sort().join()
    const mirrored = total(files.map(({ file, before, after }) => ({ file, before: after, after: before })))

    // The same setting changed a few times, one step of any kind, or everything since some point
    const sets = [
      tag ? earlier.filter((step) => step.tag === tag).slice(0, LOOK_BACK) : [],
      ...earlier.filter((step) => total(step.files) === mirrored).map((step) => [step]),
      earlier.slice(0, LOOK_BACK),
    ]
    for (const steps of sets) {
      const texts = new Map(files.map((file) => [file.file, file.before]))
      for (const [index, step] of steps.entries()) {
        const undone = step.files.map((file) => ({ file: file.file, text: back(file, texts.get(file.file) as string) }))
        if (undone.some(({ text }) => text === undefined)) break
        for (const { file, text } of undone) texts.set(file, text as string)
        if (files.every((file) => texts.get(file.file) === file.after)) return steps.slice(0, index + 1)
      }
    }
    return []
  }

  /** Adds a step, letting go of the oldest when there are too many. */
  private add(step: Step): void {
    this.steps.push(step)
    if (this.steps.length > LIMIT) this.steps.shift()
  }

  /** A step by id. */
  private find(id: string): Step {
    const step = this.steps.find((candidate) => candidate.change.id === id)
    if (!step) throw new EngineError("missing", "That change isn't in the history any more.")
    return step
  }
}

// ---------- Helpers ---------- //

/** Texts that undo a step, given what the files hold now. */
function takeBack(step: Step, read: Read, verb: string): TextChange[] {
  return step.files.map((file) => carry(file.file, file.after, file.before, read(file.file), `${verb} “${step.change.summary}”`))
}

/** What a file would be without one of the changes made to it, to compare with. Undefined when that can't be told. */
function back({ before, after }: TextChange, now: string | null): string | undefined {
  if (now === after) return before
  if (now === before) return now
  return now === null ? undefined : mergeWords(after, now, before) ?? undefined
}

/** Applies `from → to` to what is there now, merging when it has moved on. */
function carry(file: string, from: string, to: string, now: string | null, what: string): TextChange {
  if (now === from) return { file, before: now, after: to }
  if (now === to) return { file, before: now, after: now }
  const merged = now === null ? null : merge(from, now, to)
  if (now === null || merged === null) throw new EngineError("conflict", `Can't ${what}: ${file} was changed in the same place since.`, "Nothing was touched, so that newer work is safe. Change it by hand instead.")
  return { file, before: now, after: merged }
}

/** True when the second set of changes starts where the first ended. */
function joins(first: TextChange[], second: TextChange[]): boolean {
  return second.every((change) => {
    const earlier = first.find((candidate) => candidate.file === change.file)
    return !earlier || earlier.after === change.before
  })
}

/** Two sets of changes as one. */
function joined(first: TextChange[], second: TextChange[]): TextChange[] {
  const files = new Map(first.map((change) => [change.file, change]))
  for (const change of second) {
    const earlier = files.get(change.file)
    files.set(change.file, { file: change.file, before: earlier ? earlier.before : change.before, after: change.after })
  }
  return [...files.values()]
}

/** Lines added and removed per file. */
function counts(files: TextChange[]): Change["files"] {
  return files.map(({ file, before, after }) => {
    const more = toNavigator(after) - toNavigator(before)
    return { file, ...countChanges(before, after), ...(more ? { header: more > 0 ? ("sets" as const) : ("drops" as const) } : {}) }
  })
}

/** How many places in a file talk to the navigator from inside a screen. */
const toNavigator = (text: string) => text.match(/<(Stack|Tabs|Drawer)\.Screen\b|\.setOptions\(/g)?.length ?? 0
