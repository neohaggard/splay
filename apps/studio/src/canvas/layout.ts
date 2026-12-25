import type { Project, Rect, Section } from "@splay/protocol"

import { deviceOf } from "../state/devices"
import type { Board } from "../state/store"

const GAP = 72, STATE_GAP = 28, SECTION_X = 180
/** Room above a row, in app points, and the least it can be on screen: labels keep their size however small the screens get. */
const ABOVE_PART = 264, ABOVE_LINE = 128, PART_LABEL_PX = 80, LINE_LABEL_PX = 40
/** More rows of parts than this and trying every arrangement takes too long to do while a screen is being resized. */
const TRY_ALL = 8, MOST_ROWS = 5
/** Spare room goes between screens and, three times as much, between parts; past this it stops looking like one row. */
const MOST_STRETCH = 96

export interface SectionPlace { id: string; name: string; hue: number; rect: Rect }
export interface Layout { places: Record<string, Rect>; sections: SectionPlace[]; bounds: Rect }

interface Spot { id: string; width: number; height: number; gap: number }
interface Part { section: Section; lines: Spot[][]; width: number; height: number }

const widthOf = (line: Spot[]) => line.reduce((w, s) => w + s.gap + s.width, 0)
const heightOf = (line: Spot[]) => Math.max(...line.map(s => s.height))
const sum = (ns: number[]) => ns.reduce((a, b) => a + b, 0)
const rowWidth = (row: Part[]) => sum(row.map(p => p.width)) + SECTION_X * (row.length - 1)

/** Puts a part's screens side by side, on more than one line when there are too many for the canvas. */
const partOf = (section: Section, own: Board[], limit: number, aboveLine: number): Part => {
  const lines: Spot[][] = [[]]
  for (const b of own) {
    const d = deviceOf(b.device), line = lines.at(-1)!, gap = line.length ? (b.extra ? STATE_GAP : GAP) : 0
    if (line.length && widthOf(line) + gap + d.width > limit) lines.push([{ id: b.id, width: d.width, height: d.height, gap: 0 }])
    else line.push({ id: b.id, width: d.width, height: d.height, gap })
  }
  return { section, lines, width: Math.max(...lines.map(widthOf)), height: sum(lines.map(heightOf)) + aboveLine * (lines.length - 1) }
}

/** Every way to put the parts in this many rows, the first part always in the first. */
const arrangements = (parts: Part[], rows: number): Part[][][] => {
  let all: Part[][][] = [[[parts[0]!]]]
  for (const p of parts.slice(1)) all = all.flatMap(rs => [...rs.map((_, i) => rs.map((r, j) => (i === j ? [...r, p] : r))), ...(rs.length < rows ? [[...rs, [p]]] : [])])
  return all
}

/** In order, letting a later part move up when it fills the room that's left. */
const fill = (parts: Part[], limit: number): Part[][] => {
  const left = [...parts], rows: Part[][] = []
  while (left.length) {
    const row = [left.shift()!]
    for (;;) { const room = limit - rowWidth(row) - SECTION_X, next = left.filter(p => p.width <= room).sort((a, b) => b.width - a.width)[0]; if (!next) break; left.splice(left.indexOf(next), 1); row.push(next) }
    rows.push(row.sort((a, b) => parts.indexOf(a) - parts.indexOf(b)))
  }
  return rows
}

/** Parts that touch, in a row or across two, and share a colour. A part without one shares nothing. */
const clashes = (rows: Part[][]): number => {
  const ends = rows.map(row => { let x = 0; return row.map(p => { const at = { hue: p.section.hue, x, right: x + p.width }; x = at.right + SECTION_X; return at }) })
  const same = (a: { hue: number }, b?: { hue: number }) => !!b && a.hue >= 0 && a.hue === b.hue
  return sum(ends.map((row, i) => row.filter((p, j) => same(p, row[j + 1])).length + row.filter(p => ends[i + 1]?.some(q => same(p, q) && q.x < p.right && q.right > p.x)).length))
}

/** Changes the order inside rows until no two neighbours look like one part. Only a big app has more parts than colours. */
const apart = (rows: Part[][]): Part[][] => {
  let best = rows, least = clashes(rows)
  for (let again = true; again && least; ) {
    again = false
    for (let i = 0; i < best.length; i++) for (let a = 0; a < best[i]!.length; a++) for (let b = a + 1; b < best[i]!.length; b++) {
      const row = [...best[i]!]
      ;[row[a], row[b]] = [row[b]!, row[a]!]
      const next = best.with(i, row), n = clashes(next)
      if (n < least) { best = next; least = n; again = true }
    }
  }
  return best
}

/** Largest screens first, then rows that end level: a hole on one side makes a whole app look unfinished. */
const score = (rows: Part[][], aspect: number, abovePart: number) => {
  const width = Math.max(...rows.map(rowWidth)), height = sum(rows.map(r => Math.max(...r.map(p => p.height)))) + abovePart * (rows.length - 1) + 110
  const uneven = sum(rows.map(r => ((width - rowWidth(r)) / width) ** 2)) / rows.length
  return Math.min(aspect / width, 1 / height) * (1 - uneven * 2.2) * 0.6 ** clashes(rows)
}

/** `height` is the canvas's own, in pixels. A big app shows small, so its rows are set again with room for the labels. */
export const layOut = (project: Project, boards: Board[], aspect: number, height: number): Layout => {
  const first = arrange(project, boards, aspect, ABOVE_PART, ABOVE_LINE), z = Math.min((height * aspect - 80) / first.bounds.width, (height - 80) / first.bounds.height)
  return ABOVE_PART * z >= PART_LABEL_PX * 0.86 ? first : arrange(project, boards, aspect, Math.max(ABOVE_PART, PART_LABEL_PX / z), Math.max(ABOVE_LINE, LINE_LABEL_PX / z))
}

const arrange = (project: Project, boards: Board[], aspect: number, abovePart: number, aboveLine: number): Layout => {
  const columns = Math.max(3, Math.ceil(Math.sqrt(boards.length * aspect * 2.4))), limit = columns * 474 - GAP
  const parts = project.sections.flatMap(s => { const own = boards.filter(b => project.screens.find(x => x.id === b.screen)?.section === s.id); return own.length ? [partOf(s, own, limit, aboveLine)] : [] })
  if (!parts.length) return { places: {}, sections: [], bounds: { x: 0, y: 0, width: 1, height: 1 } }

  const options = parts.length <= TRY_ALL ? arrangements(parts, MOST_ROWS) : [0.7, 0.8, 0.9, 1, 1.15, 1.3].map(k => apart(fill(parts, Math.max(limit * k, ...parts.map(p => p.width)))))
  const rows = options.map(r => ({ r, s: score(r, aspect, abovePart) })).reduce((a, b) => (b.s > a.s ? b : a)).r, width = Math.max(...rows.map(rowWidth))

  /** The first row has names above it too. */
  const top = Math.max(110, abovePart * 0.3)
  const places: Layout["places"] = {}, sections: SectionPlace[] = []
  let y = 0
  for (const row of rows) {
    const inner = sum(row.map(p => Math.max(...p.lines.map(l => l.length)) - 1)), units = inner + (row.length - 1) * 3, stretch = units ? (width - rowWidth(row)) / units : 0, more = stretch <= MOST_STRETCH ? stretch : 0
    let x = 0
    for (const p of row) {
      let top = y, wide = 0
      for (const line of p.lines) {
        let at = x
        for (const s of line) { at += s.gap + (s.gap ? more : 0); places[s.id] = { x: at, y: top, width: s.width, height: s.height }; at += s.width }
        wide = Math.max(wide, at - x)
        top += heightOf(line) + aboveLine
      }
      sections.push({ ...p.section, rect: { x, y, width: wide, height: p.height } })
      x += wide + SECTION_X + more * 3
    }
    y += Math.max(...row.map(p => p.height)) + abovePart
  }
  return { places, sections, bounds: { x: 0, y: -top, width, height: y - abovePart + top } }
}
