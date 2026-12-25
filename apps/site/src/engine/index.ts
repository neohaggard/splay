/** Splay's own engine, on the sample's own source, in this tab. Loaded only when someone gets to the live screen. */
import { Engine } from "@splay/engine"
import { mount, readFileSync } from "./shims/fs"

export type { Engine }
const ROOT = "/shoal"

export async function openEngine(source: string): Promise<Engine> {
  const files = await fetch(source).then((response) => response.json() as Promise<Record<string, string>>)
  mount(ROOT, files)
  return Engine.open(ROOT, { isSample: true, watch: false })
}

/** A source file as it is now, edits included. */
export const read = (file: string): string => readFileSync(`${ROOT}/${file}`, "utf8") as string
