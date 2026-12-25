import type { Project, Rect } from "@splay/protocol"
import { layOut as arrange, type Layout } from "../../../studio/src/canvas/layout"
import { sample, type SampleProject } from "./project"

export type { Layout, Rect }

/** The studio's own arrangement of the canvas, for the sample's screens on the phone the studio starts with. */
export function layOut(project: SampleProject, room: { width: number; height: number }): Layout {
  const boards = project.screens.map((screen) => ({ id: screen.id, screen: screen.id, device: "iphone" }))
  return arrange(project as unknown as Project, boards as unknown as Parameters<typeof arrange>[1], room.width / room.height, room.height)
}

/** Lines between neighbours: which screen opens which. */
export function neighbours(project: SampleProject, { places }: Layout): { from: Rect; to: Rect; hue: number }[] {
  return project.links.flatMap(({ from, to }) => {
    const a = places[from], b = places[to], target = project.screens.find((screen) => screen.id === to), source = project.screens.find((screen) => screen.id === from)
    if (!a || !b || !target || target.section !== source?.section || a.y !== b.y || b.x <= a.x) return []
    if (sample.screens.some(({ id }) => { const one = places[id]!; return one.y === a.y && one.x > a.x && one.x < b.x })) return []
    return [{ from: a, to: b, hue: project.sections.find((section) => section.id === target.section)?.hue ?? -1 }]
  })
}
