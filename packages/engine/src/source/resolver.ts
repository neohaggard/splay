import { join, posix } from "node:path"
import { isFile } from "./layout.ts"
import type { Layout } from "./layout.ts"
import { readJson } from "./json.ts"
import type { SourceFile } from "./source-file.ts"
import { keyName, unwrap, walk } from "./ast.ts"

/** Endings tried when an import leaves one out, in the order that suits reading: shared code before platform variants. */
const ENDINGS = [".tsx", ".ts", ".jsx", ".js", ".mjs", ".cjs", ".native.tsx", ".native.ts", ".ios.tsx", ".ios.ts", ".web.tsx", ".web.ts", ".android.tsx", ".android.ts", ".native.js", ".ios.js", ".web.js", ".json"]

/** One alias, such as `@/*` → `./src/*`. Targets are absolute patterns. */
interface Alias { prefix: string; suffix: string; exact: boolean; targets: string[] }

/** Only what alias reading needs from a tsconfig. */
interface TsConfig { extends?: string | string[]; compilerOptions?: { baseUrl?: string; paths?: Record<string, string[]> } }

/**
 * Turns import strings into files of the project: relative paths, tsconfig and Babel aliases, and
 * local packages of a monorepo. Installed packages resolve to nothing, since they aren't edited.
 */
export class Resolver {
  private readonly layout: Layout
  private readonly aliases = new Map<string, Alias[]>()
  private readonly cache = new Map<string, string | null>()
  private readonly read: (file: string) => SourceFile | null

  /** `read` loads a file relative to the app, to look inside babel.config.js. */
  constructor(layout: Layout, read: (file: string) => SourceFile | null) {
    this.layout = layout
    this.read = read
  }

  /** Forgets everything, after files were added or removed. */
  reset(): void {
    this.cache.clear()
    this.aliases.clear()
  }

  /** The file an import points at, relative to the app, or null when it isn't part of the project. */
  resolve(from: string, source: string): string | null {
    const key = `${posix.dirname(from)}\0${source}`
    const known = this.cache.get(key)
    if (known !== undefined) return known
    const found = this.find(from, source)
    const file = found === null ? null : this.layout.relative(found)
    this.cache.set(key, file)
    return file
  }

  /** The import string other code would use to reach `target` from `from`, preferring the project's alias. */
  specifier(from: string, target: string): string {
    const absolute = join(this.layout.app, target).replace(/(\/index)?\.[cm]?[jt]sx?$/, "")
    const home = this.homeOf(from)
    for (const alias of this.aliasesOf(home)) {
      for (const pattern of alias.targets) {
        const [before = "", after = ""] = pattern.split("*")
        if (!alias.exact && absolute.startsWith(before) && absolute.endsWith(after)) return alias.prefix + absolute.slice(before.length, absolute.length - after.length) + alias.suffix
      }
    }
    const relative = posix.relative(posix.dirname(from), this.layout.relative(absolute))
    return relative.startsWith(".") ? relative : `./${relative}`
  }

  /** Tries relative paths, then aliases, then local packages. */
  private find(from: string, source: string): string | null {
    if (source.startsWith(".")) return this.file(join(this.layout.app, posix.dirname(from), source))
    for (const alias of this.aliasesOf(this.homeOf(from))) {
      const matches = alias.exact ? source === alias.prefix : source.startsWith(alias.prefix) && source.endsWith(alias.suffix) && source.length >= alias.prefix.length + alias.suffix.length
      if (!matches) continue
      const middle = source.slice(alias.prefix.length, source.length - alias.suffix.length)
      for (const target of alias.targets) {
        const found = this.file(alias.exact ? target : target.replace("*", () => middle))
        if (found) return found
      }
    }
    return this.localPackage(source)
  }

  /** Completes a path without an ending. */
  private file(path: string): string | null {
    if (isFile(path)) return path
    for (const ending of ENDINGS) if (isFile(path + ending)) return path + ending
    for (const ending of ENDINGS) if (isFile(join(path, `index${ending}`))) return join(path, `index${ending}`)
    return null
  }

  /** The entry, or a subpath, of a package in the same monorepo. */
  private localPackage(source: string): string | null {
    const local = this.layout.packages.find((candidate) => source === candidate.name || source.startsWith(`${candidate.name}/`))
    if (!local) return null
    const sub = source.slice(local.name.length + 1)

    // exports: { "./cycle": "./src/cycle.ts", "./*": "./src/*.ts" }
    const exported = local.pkg.exports
    if (exported && typeof exported === "object") {
      const key = sub ? `./${sub}` : "."
      for (const [pattern, value] of Object.entries(exported as Record<string, unknown>)) {
        const target = firstPath(value)
        if (!target) continue
        if (pattern === key) return this.file(join(local.dir, target))
        const star = pattern.indexOf("*")
        if (star !== -1 && key.startsWith(pattern.slice(0, star)) && key.endsWith(pattern.slice(star + 1))) return this.file(join(local.dir, target.replace("*", key.slice(star, key.length - (pattern.length - star - 1)))))
      }
    }
    if (typeof exported === "string" && !sub) return this.file(join(local.dir, exported))
    if (sub) return this.file(join(local.dir, sub)) ?? this.file(join(local.dir, "src", sub))
    const entries = [local.pkg.main, local.pkg.types, "src/index", "index"]
    for (const entry of entries) {
      const found = entry && this.file(join(local.dir, entry))
      if (found) return found
    }
    return null
  }

  /** The package folder a file belongs to, whose tsconfig applies to it. */
  private homeOf(from: string): string {
    const absolute = join(this.layout.app, from)
    return this.layout.packages.find((local) => absolute.startsWith(`${local.dir}/`))?.dir ?? this.layout.app
  }

  /** Aliases from tsconfig, jsconfig and babel's module-resolver, most specific first. */
  private aliasesOf(dir: string): Alias[] {
    const known = this.aliases.get(dir)
    if (known) return known
    const aliases = [...this.fromTsconfig(join(dir, "tsconfig.json")), ...this.fromTsconfig(join(dir, "jsconfig.json")), ...this.fromBabel(dir)].sort((a, b) => b.prefix.length - a.prefix.length)
    this.aliases.set(dir, aliases)
    return aliases
  }

  /** Reads `compilerOptions.paths`, following `extends` within the project. */
  private fromTsconfig(path: string, depth = 0): Alias[] {
    const config = readJson<TsConfig>(path)
    if (!config || depth > 5) return []
    const dir = posix.dirname(path)
    const { paths, baseUrl } = config.compilerOptions ?? {}
    if (paths) {
      const base = join(dir, baseUrl ?? ".")
      return Object.entries(paths).map(([pattern, targets]) => {
        const [prefix = "", suffix = ""] = pattern.split("*")
        return { prefix, suffix, exact: !pattern.includes("*"), targets: targets.map((target) => join(base, target)) }
      })
    }
    for (const parent of [config.extends ?? []].flat()) if (parent.startsWith(".")) {
      const inherited = this.fromTsconfig(join(dir, parent.endsWith(".json") ? parent : `${parent}.json`), depth + 1)
      if (inherited.length) return inherited
    }
    return []
  }

  /** Reads `alias: { "@": "./src" }` from a Babel config. */
  private fromBabel(dir: string): Alias[] {
    const config = this.read(this.layout.relative(join(dir, "babel.config.js"))) ?? this.read(this.layout.relative(join(dir, ".babelrc.js")))
    const aliases: Alias[] = []
    if (config) walk(config.ast.program, (node) => {
      if (keyName(node) !== "alias" || node.type !== "ObjectProperty") return
      const table = unwrap(node.value)
      if (table.type !== "ObjectExpression") return
      for (const property of table.properties) {
        const name = keyName(property)
        if (!name || property.type !== "ObjectProperty" || property.value.type !== "StringLiteral" || !property.value.value.startsWith(".")) continue
        const target = join(dir, property.value.value)
        aliases.push({ prefix: name, suffix: "", exact: true, targets: [target] }, { prefix: `${name}/`, suffix: "", exact: false, targets: [`${target}/*`] })
      }
    })
    return aliases
  }
}

/** The first file path inside a package.json `exports` value. */
function firstPath(value: unknown): string | null {
  if (typeof value === "string") return value
  if (!value || typeof value !== "object") return null
  for (const inner of Object.values(value)) {
    const found = firstPath(inner)
    if (found && !found.endsWith(".d.ts")) return found
  }
  return null
}
