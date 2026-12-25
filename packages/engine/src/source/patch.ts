/** One replacement in a text, in offsets of the original. */
interface Splice { start: number; end: number; text: string; mark?: Mark }

/** Filled in by `apply` with where a tracked insertion ended up in the new text. */
export interface Mark { start: number }

/**
 * A set of replacements over one text, all addressed in the original's offsets.
 * Everything outside the splices comes through byte for byte, which is what keeps diffs small.
 */
export class TextPatch {
  /** The text the offsets refer to. */
  readonly source: string
  private readonly splices: Splice[] = []

  /** Starts an empty patch over `source`. */
  constructor(source: string) {
    this.source = source
  }

  /** Replaces a range. */
  replace(start: number, end: number, text: string): this {
    this.splices.push({ start, end, text })
    return this
  }

  /** Adds text at a point. Several insertions at one point keep the order they were made in. */
  insert(at: number, text: string): this {
    return this.replace(at, at, text)
  }

  /** Adds text and tells, after `apply`, where it landed. */
  track(at: number, text: string): Mark {
    const mark: Mark = { start: -1 }
    this.splices.push({ start: at, end: at, text, mark })
    return mark
  }

  /** Cuts a range out. */
  remove(start: number, end: number): this {
    return this.replace(start, end, "")
  }

  /** Produces the new text. Overlapping splices are a bug in the caller, so they throw. */
  apply(): string {
    const ordered = this.splices.map((splice, order) => ({ ...splice, order })).sort((a, b) => a.start - b.start || a.end - b.end || a.order - b.order)
    let out = ""
    let at = 0
    for (const splice of ordered) {
      if (splice.start < at) throw new Error("Overlapping edits")
      out += this.source.slice(at, splice.start)
      if (splice.mark) splice.mark.start = out.length
      out += splice.text
      at = splice.end
    }
    return out + this.source.slice(at)
  }
}
