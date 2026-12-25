import type { Project, Screen } from "@splay/protocol"

/** The sample's own screens, as they really look. `bun run covers` takes them again after the sample changes. */
export const slugOf = (screen: string) => screen.replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "") || "home"
export const coverOf = (screen: string) => `/covers/${slugOf(screen)}.webp`

/** Held on the start page, front card first. The same cards are then dealt onto the canvas. */
export const HELD = ["/", "/tides", "/spots", "/spots/[id]", "/crew", "/crew/[id]", "/seasons", "/welcome", "/meets/[id]"]

/** Two screens can share a name; then the address tells them apart. */
export const alsoCalled = (screen: Screen, project: Project) => project.screens.some(s => s.id !== screen.id && s.title === screen.title)
