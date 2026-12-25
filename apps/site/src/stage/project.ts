import type { Screen, Section } from "@splay/protocol"
import project from "../data/project.json"

export interface SampleProject { name: string; expoVersion: string; screens: Screen[]; sections: Section[]; links: { from: string; to: string }[] }

/** The sample, as Splay's engine read it from its files. Written by `bun run sample`. */
export const sample = project as SampleProject
export const PHONE = { width: 402, height: 874, radius: 48 }

/** `/crew/[id]` in light is `crew-id-light`, the name of its picture. */
export const pictureOf = (screen: Screen, scheme: "light" | "dark"): string => `${screen.id.replace(/[[\]]/g, "").replace(/^\//, "").replaceAll("/", "-") || "today"}-${scheme}`
export const hueOf = (screen: Screen): number => sample.sections.find((section) => section.id === screen.section)?.hue ?? -1
