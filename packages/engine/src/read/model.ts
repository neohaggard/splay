import type { Workspace } from "../source/workspace.ts"
import { TailwindClasses } from "../tailwind/classes.ts"
import { TailwindTheme } from "../tailwind/theme.ts"
import { ElementReader } from "./elements.ts"
import { Evaluator } from "./evaluator.ts"
import { Origins } from "./origins.ts"
import { StyleReader } from "./styles.ts"
import { TokenTable } from "./tokens.ts"
import { Tracer } from "./tracer.ts"
import { UsageIndex } from "./usage.ts"

/**
 * Everything understood about the project at this moment: its theme, how elements are styled, and who uses what.
 * Parts are built when first needed and dropped when a file they came from changes.
 */
export class Model {
  readonly workspace: Workspace
  readonly evaluator: Evaluator
  readonly elements: ElementReader
  readonly usage: UsageIndex
  readonly tracer: Tracer
  readonly origins: Origins
  private theme: { tailwind: TailwindTheme | null; classes: TailwindClasses | null; tokens: TokenTable; styles: StyleReader; files: Set<string> } | null = null
  /** What the usage index relies on from the theme: token names and their classes. */
  private signature = ""

  /** Starts with nothing read. */
  constructor(workspace: Workspace) {
    this.workspace = workspace
    this.evaluator = new Evaluator(workspace)
    this.elements = new ElementReader(workspace, this.evaluator)
    this.usage = new UsageIndex(this)
    this.tracer = new Tracer(workspace, this.evaluator, this.elements, this.usage)
    this.origins = new Origins(workspace, this.elements, this.tracer)
  }

  /** The project's design tokens. */
  get tokens(): TokenTable {
    return this.themed().tokens
  }

  /** The style reader, bound to the current theme. */
  get styles(): StyleReader {
    return this.themed().styles
  }

  /** The Tailwind vocabulary, or null without Tailwind. */
  get classes(): TailwindClasses | null {
    return this.themed().classes
  }

  /** Drops what depended on these files. Call after any change, on disk or in a draft. */
  changed(files: string[]): void {
    this.evaluator.reset()
    if (this.theme && files.some((file) => this.touchesTheme(file))) this.theme = null
  }

  /** Whether a file can change the theme. */
  touchesTheme(file: string): boolean {
    return file.endsWith(".css") || /(^|\/)tailwind\.config\.[cm]?[jt]s$/.test(file) || !this.theme || this.theme.files.has(file)
  }

  /** Builds the theme if needed. */
  private themed(): NonNullable<Model["theme"]> {
    if (this.theme) return this.theme
    const { workspace, evaluator } = this
    const { result, files } = evaluator.tracking(() => {
      const tailwind = TailwindTheme.read(workspace, evaluator)
      const tokens = new TokenTable(workspace, evaluator, tailwind)
      const classes = tailwind ? new TailwindClasses(tailwind, tokens) : null
      return { tailwind, classes, tokens, styles: new StyleReader(workspace, evaluator, tokens, classes) }
    })
    for (const token of result.tokens.tokens) files.add(token.file)
    const signature = result.tokens.tokens.map((token) => `${token.name}:${token.classes.map((step) => step.namespace + step.key).join(",")}`).join("|")
    if (signature !== this.signature) this.usage.reset()
    this.signature = signature
    return (this.theme = { ...result, files })
  }
}
