/** A stretch of lines that differ: `[start, end)` in the old text became `[start, end)` in the new. */
export interface Hunk { aStart: number; aEnd: number; bStart: number; bEnd: number }

/** Splits text into lines, each keeping its line break, so joining gives back the exact text. */
export function splitLines(text: string): string[] {
  return text.match(/[^\n]*\n|[^\n]+$/g) ?? []
}

/** The smallest set of line changes between two texts (Myers), with equal starts and ends skipped first. */
export function diffLines(a: string[], b: string[]): Hunk[] {
  let head = 0
  while (head < a.length && head < b.length && a[head] === b[head]) head++
  let tail = 0
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++
  const n = a.length - head - tail
  const m = b.length - head - tail
  if (!n && !m) return []
  const whole = [{ aStart: head, aEnd: head + n, bStart: head, bEnd: head + m }]
  if (!n || !m) return whole

  // Furthest reach on each diagonal, kept per step to walk back
  const limit = Math.min(n + m, 2000)
  const trace: Int32Array[] = []
  const offset = limit + 1
  let reach = new Int32Array(2 * limit + 3)
  let steps = -1
  search: for (let d = 0; d <= limit; d++) {
    trace.push(reach.slice())
    for (let k = -d; k <= d; k += 2) {
      const down = k === -d || (k !== d && (reach[offset + k - 1] as number) < (reach[offset + k + 1] as number))
      let x = down ? (reach[offset + k + 1] as number) : (reach[offset + k - 1] as number) + 1
      while (x < n && x - k < m && a[head + x] === b[head + x - k]) x++
      reach[offset + k] = x
      if (x >= n && x - k >= m) {
        steps = d
        break search
      }
    }
  }
  if (steps === -1) return whole

  // Walk back, collecting single-line steps, then join neighbours
  const hunks: Hunk[] = []

  for (let d = steps, k = n - m; d > 0; d--) {
    reach = trace[d] as Int32Array<ArrayBuffer>
    const down = k === -d || (k !== d && (reach[offset + k - 1] as number) < (reach[offset + k + 1] as number))
    const from = down ? k + 1 : k - 1
    const start = reach[offset + from] as number
    const y = start - from
    const step: Hunk = { aStart: head + start, aEnd: head + start + (down ? 0 : 1), bStart: head + y, bEnd: head + y + (down ? 1 : 0) }
    const next = hunks[0]
    if (next && next.aStart === step.aEnd && next.bStart === step.bEnd) Object.assign(next, { aStart: step.aStart, bStart: step.bStart })
    else hunks.unshift(step)
    k = from
  }
  return hunks
}

/** How many lines a change adds and removes. */
export function countChanges(before: string, after: string): { added: number; removed: number } {
  let added = 0
  let removed = 0
  for (const hunk of diffLines(splitLines(before), splitLines(after))) {
    removed += hunk.aEnd - hunk.aStart
    added += hunk.bEnd - hunk.bStart
  }
  return { added, removed }
}

/**
 * Applies the change `base → theirs` to `ours`, which also came from `base`. Null when both touched the
 * same or neighbouring lines, since then only a person can say what is meant.
 */
export function merge(base: string, ours: string, theirs: string): string | null {
  if (ours === base) return theirs
  if (theirs === base || ours === theirs) return ours
  return join3(splitLines(base), splitLines(ours), splitLines(theirs), 0)
}

/**
 * `merge` word by word, so two values on one line don't stand in each other's way. Gives `ours` when it has the change already.
 * For working out what happened, never for writing: whoever uses it checks the outcome against the real text.
 */
export function mergeWords(base: string, ours: string, theirs: string): string | null {
  if (ours === base) return theirs
  if (theirs === base || ours === theirs) return ours

  // Only the stretch of lines where the three differ needs splitting
  const texts = [base, ours, theirs]
  const shortest = Math.min(...texts.map((text) => text.length))
  let head = 0
  while (head < shortest && base[head] === ours[head] && base[head] === theirs[head]) head++
  head = base.lastIndexOf("\n", head - 1) + 1
  let tail = 0
  while (tail < shortest - head && texts.every((text) => text[text.length - 1 - tail] === base[base.length - 1 - tail])) tail++
  const words = (text: string): string[] => text.slice(head, text.length - tail).match(/[\w$]+|\s+|[^\w$\s]/g) ?? []
  const [a, o, t] = [words(base), words(ours), words(theirs)]
  const mine = diffLines(a, o)
  const has = diffLines(a, t).every((hunk) => mine.some((own) => own.aStart === hunk.aStart && own.aEnd === hunk.aEnd && o.slice(own.bStart, own.bEnd).join("") === t.slice(hunk.bStart, hunk.bEnd).join("")))
  if (has) return ours
  const middle = join3(a, o, t, 1)
  return middle === null ? null : base.slice(0, head) + middle + base.slice(base.length - tail)
}

/** Three versions of a list of pieces as one text. Null when changes on both sides overlap, or come within `room` of it. */
function join3(a: string[], o: string[], t: string[], room: 0 | 1): string | null {
  const mine = diffLines(a, o)
  const wanted = diffLines(a, t)
  const out: string[] = []
  let at = 0
  let shift = 0
  let next = 0
  for (const hunk of wanted) {
    // Bring along our own changes that come before this one
    while (next < mine.length && (mine[next] as Hunk).aEnd < hunk.aStart + room) shift = (mine[next] as Hunk).bEnd - (mine[next++] as Hunk).aEnd
    const clash = mine[next]
    if (clash && clash.aStart <= hunk.aEnd - room) return null
    out.push(...o.slice(at, hunk.aStart + shift), ...t.slice(hunk.bStart, hunk.bEnd))
    at = hunk.aEnd + shift
  }
  return [...out, ...o.slice(at)].join("")
}
