import type { Project } from "@splay/protocol"
import { expect, test } from "@playwright/test"

import { layOut } from "../src/canvas/layout"
import { byFamily, fontFile } from "../src/lib/styles"
import type { Board } from "../src/state/store"

/** An app with this many screens in each part, coloured the way the engine does it: six in turn, none for the leftovers. */
const app = (sizes: number[]) => {
  const sections = sizes.map((_, i) => ({ id: `s${i}`, name: `Part ${i}`, hue: i === sizes.length - 1 ? -1 : i % 6 }))
  const screens = sizes.flatMap((n, i) => Array.from({ length: n }, (_, k) => ({ id: `/${i}/${k}`, title: `${i} ${k}`, section: `s${i}` })))
  return { project: { sections, screens, links: [] } as unknown as Project, boards: screens.map(s => ({ id: s.id, screen: s.id, device: "iphone", scheme: "light" }) as unknown as Board) }
}

test("parts beside or above each other never share a colour", () => {
  for (const sizes of [[1, 2, 2, 1, 1, 1, 2, 5, 7, 6, 2, 4, 2], [2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2], [3, 1, 1, 1, 1, 1, 3, 1]]) for (const aspect of [0.8, 1.2, 1.9]) {
    const { project, boards } = app(sizes), { sections } = layOut(project, boards, aspect, 800), all = sections.map(s => ({ ...s, right: s.rect.x + s.rect.width, foot: s.rect.y + s.rect.height }))
    const rows = [...new Set(all.map(s => s.rect.y))].sort((a, b) => a - b), clash: string[] = []
    for (const a of all) for (const b of all) {
      if (a.id >= b.id || a.hue < 0 || a.hue !== b.hue) continue
      const beside = a.rect.y === b.rect.y && !all.some(c => c.rect.y === a.rect.y && c.rect.x > Math.min(a.rect.x, b.rect.x) && c.rect.x < Math.max(a.rect.x, b.rect.x))
      const above = Math.abs(rows.indexOf(a.rect.y) - rows.indexOf(b.rect.y)) === 1 && a.rect.x < b.right && b.rect.x < a.right
      if (beside || above) clash.push(`${a.name} and ${b.name}`)
    }
    expect(clash, `${sizes.length} parts at ${aspect}`).toEqual([])
  }
})

test("a family that only repeats its heading has none", () => {
  const token = (name: string, group: "color" | "space") => ({ name, group, uses: 1, value: 1, editable: true }) as never
  expect(byFamily([token("palette2.sky", "color"), token("colors.ink", "color")]).map(([family]) => family)).toEqual(["", "Palette2"])
  expect(byFamily([token("spacing.sm", "space"), token("inset.top", "space")]).map(([family]) => family)).toEqual(["", "Inset"])
})

test("a font file is told from the phone's own font", () => {
  expect(["HankenGrotesk-Bold", "\"DelaGothicOne\", sans-serif", "Inter_600SemiBold"].map(fontFile)).toEqual(["Hanken Grotesk Bold", "Dela Gothic One", "Inter Semi Bold"])
  expect(["-apple-system, system-ui", "system-ui", "", undefined, "Helvetica Neue"].map(fontFile)).toEqual([undefined, undefined, undefined, undefined, undefined])
})
