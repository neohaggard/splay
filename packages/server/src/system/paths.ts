import { isAbsolute, relative, sep } from "node:path"

/** Whether `path` is `folder` or inside it, judged by name alone. */
export function inside(folder: string, path: string): boolean {
  const from = relative(folder, path)
  return from === "" || (from !== ".." && !from.startsWith(`..${sep}`) && !isAbsolute(from))
}
