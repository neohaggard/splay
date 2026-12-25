import { readFileSync } from "node:fs"

/** The parts of a package.json the engine reads. */
export interface PackageJson {
  name?: string
  version?: string
  main?: string
  types?: string
  exports?: unknown
  workspaces?: string[] | { packages?: string[] }
  dependencies?: Record<string, string>
  devDependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
}

/** Reads a JSON file that may have comments and trailing commas, as tsconfig files do. Null when missing or broken. */
export function readJson<T>(path: string): T | null {
  let text: string
  try {
    text = readFileSync(path, "utf8")
  } catch {
    return null
  }
  try {
    return JSON.parse(text) as T
  } catch {
    // Drop comments and trailing commas, leaving strings alone
    const plain = text.replace(/"(?:\\.|[^"\\])*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (part) => (part[0] === '"' ? part : "")).replace(/"(?:\\.|[^"\\])*"|,(?=\s*[}\]])/g, (part) => (part[0] === '"' ? part : ""))
    try {
      return JSON.parse(plain) as T
    } catch {
      return null
    }
  }
}

/** Every dependency a package names, of any kind. */
export function allDependencies(pkg: PackageJson | null): Record<string, string> {
  return { ...pkg?.peerDependencies, ...pkg?.devDependencies, ...pkg?.dependencies }
}
