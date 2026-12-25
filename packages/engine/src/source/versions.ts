import { endOf, startOf } from "./ast.ts"
import type { SourceFile } from "./source-file.ts"

/** How many old versions of a file are remembered, for references that come from one of them. */
const REMEMBERED = 40

/** An old version of a file: its tags in order, and the elements that something other than Splay has since changed. */
interface Version { tags: string; lost: Set<number> }

/**
 * Decides whether a reference to an old version of one file still means the same element. Splay's own edits only have to
 * keep the tags in order. After a change made elsewhere the element itself must be as it was too: two `<Text>`s that
 * swapped places leave the same tags behind.
 */
export class Versions {
  private readonly known = new Map<string, Version>()
  /** The last version before a change made outside Splay, until the file can be read again. */
  private crossing: SourceFile | null = null

  /** Notes a version that has just been replaced, by Splay or by something else. */
  replaced(old: SourceFile, bySplay: boolean): void {
    this.settle(old)
    this.known.delete(old.hash)
    this.known.set(old.hash, { tags: old.tagSequence(), lost: new Set() })
    if (this.known.size > REMEMBERED) this.known.delete(this.known.keys().next().value as string)
    if (!bySplay) this.crossing = old
  }

  /** Whether an element of the version with this hash is still the one at `index` now. */
  holds(hash: string, index: number, now: SourceFile): boolean {
    if (hash === now.hash) return true
    this.settle(now)
    const version = this.known.get(hash)
    return version !== undefined && version.tags === now.tagSequence() && !version.lost.has(index)
  }

  /** Compares the two sides of an outside change, and marks what it changed in every version from before it. */
  private settle(after: SourceFile): void {
    const before = this.crossing
    if (!before) return
    this.crossing = null
    const [was, is, tags] = [identities(before), identities(after), after.tagSequence()]
    for (const [hash, version] of this.known) {
      if (version.tags !== tags || before.tagSequence() !== tags) this.known.delete(hash)
      else was.forEach((identity, index) => { if (identity !== is[index]) version.lost.add(index) })
    }
  }
}

/** What each element says itself, after what the elements around it say. Its children are left out: they speak for themselves. */
function identities(file: SourceFile): string[] {
  const all: string[] = []
  for (const { node } of file.elements) {
    const [from, to] = [startOf(node), endOf(node)]
    let at = from
    let own = ""
    for (const other of file.elements) {
      const start = startOf(other.node)
      if (start < at || start === from || start >= to) continue
      own += `${file.text.slice(at, start)}\0`
      at = endOf(other.node)
    }
    own += file.text.slice(at, to)
    const parent = file.enclosingElement(node)
    all.push(parent ? `${all[file.indexOf(parent)]}\u0001${own}` : own)
  }
  return all
}
