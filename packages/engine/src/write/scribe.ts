import type * as t from "@babel/types"
import type { ElementRef } from "@splay/protocol"
import { EngineError } from "../errors.ts"
import type { Model } from "../read/model.ts"
import { TextPatch } from "../source/patch.ts"
import type { SourceFile } from "../source/source-file.ts"
import { ImportWriter, type ImportRequest } from "./imports.ts"
import { SyntaxWriter } from "./syntax.ts"

/** An element found in its file. */
export interface Found { source: SourceFile; node: t.JSXElement; tag: string; index: number }

/**
 * Applies edits inside a draft, one small step at a time. Each step is checked to still be valid code and
 * the next one reads the result, so positions never go out of date.
 */
export class Scribe {
  readonly model: Model

  /** Works on the model's workspace, which must be in a draft when edits are made. */
  constructor(model: Model) {
    this.model = model
  }

  /** Finds an element by file and position. */
  element(file: string, index: number): Found {
    const source = this.model.workspace.require(file)
    const found = source.elements[index]
    if (!found) throw new EngineError("stale", "That element isn't there any more.", "The file changed. Select it again.")
    return { source, node: found.node, tag: found.tag, index }
  }

  /** The protocol's reference to an element as it is now. */
  ref(file: string, index: number): ElementRef {
    return { file, index, hash: this.model.workspace.require(file).hash }
  }

  /** Makes one step in a file. Does nothing when the step changes nothing. */
  edit(file: string, step: (write: SyntaxWriter, patch: TextPatch, source: SourceFile) => void): void {
    const source = this.model.workspace.require(file)
    const patch = new TextPatch(source.text)
    step(new SyntaxWriter(source, patch), patch, source)
    this.replace(file, patch.apply())
  }

  /** Puts a new version of a file in the draft. */
  replace(file: string, text: string): void {
    if (text === this.model.workspace.text(file)) return
    try {
      this.model.workspace.stage(file, text)
    } catch (error) {
      // The engine's own edit produced broken code. Better to stop than to save it
      if (error instanceof EngineError && error.code === "unparseable") throw new EngineError("refused", "Splay couldn't make this change without breaking the code around it.", "Make it in your editor instead.")
      throw error
    }
    this.model.changed([file])
  }

  /** Makes a name available in a file and returns what to call it there. */
  import(file: string, request: ImportRequest): string {
    const source = this.model.workspace.require(file)
    const wanted = request.local ?? (request.imported === "default" ? "Imported" : request.imported)
    // Already there, under whatever name
    for (const bound of source.topLevel().values()) if (bound.kind === "import" && !bound.typeOnly && bound.imported === request.imported) {
      const same = bound.source === request.source || (this.target(file, bound.source) !== null && this.target(file, bound.source) === this.target(file, request.source))
      if (same) return bound.name
    }
    // Taken by something else: use a numbered name
    let local = wanted
    for (let n = 2; isTaken(source, local); n++) local = `${wanted}${n}`
    this.replace(file, ImportWriter.add(source, { ...request, local }))
    return local
  }

  /** Removes imports that nothing uses any more, among the given names. */
  prune(file: string, names: Iterable<string>): void {
    this.replace(file, ImportWriter.prune(this.model.workspace.require(file), names))
  }

  /** The project file an import points at. */
  private target(file: string, source: string): string | null {
    return this.model.workspace.resolver.resolve(file, source)
  }
}

/** True when a name already means something anywhere in the file. */
function isTaken(source: SourceFile, name: string): boolean {
  return source.topLevel().has(name) || source.references(name).length > 0
}
