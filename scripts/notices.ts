/**
 * Writes the licences of everything a build carries. The list comes from the bundler, so it holds what is really in the
 * files and nothing else, and a package without a licence stops the build instead of being left out quietly.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs"
import path from "node:path"

const LICENCE_FILE = /^(licen[cs]e|copying|unlicense|notice|ofl)([.-].*)?$/i

/** One package in a build. */
interface Package { name: string; version: string; license?: string; author?: string; folder: string }

/** What a page's bundle needs named: fonts come in through CSS, where the bundler doesn't say whose they are. */
export interface PageNotices { title: string; fonts?: string[]; /** Where a font package's own files are. */ resolve: (name: string) => string }

/** The little of a bundler plugin's context that is used here. */
interface PluginContext { environment?: { name: string }; emitFile(file: { type: "asset"; fileName: string; source: string }): unknown }

/** Collects packages from the files that went into a bundle, and writes one text for all of them. */
export class Notices {
  readonly #packages = new Map<string, Package>()

  /** Adds the package each file belongs to. Files that are ours have none. */
  add(files: string[]): this {
    for (const file of files) {
      const clean = file.replace(/^\0+/, "").split("?")[0]!
      const at = clean.lastIndexOf("node_modules/")
      if (at < 0) continue
      const parts = clean.slice(at + "node_modules/".length).split("/")
      const folder = `${clean.slice(0, at)}node_modules/${parts.slice(0, parts[0]!.startsWith("@") ? 2 : 1).join("/")}`
      const manifest = path.join(folder, "package.json")
      if (!existsSync(manifest)) continue
      const { name, version, license, author } = JSON.parse(readFileSync(manifest, "utf8"))
      if (name && !name.startsWith("@splay/")) this.#packages.set(`${name}@${version}`, { name, version, license: typeof license === "string" ? license : license?.type, author: typeof author === "string" ? author : author?.name, folder: realpathSync(folder) })
    }
    return this
  }

  /** How many packages there are. */
  get size(): number { return this.#packages.size }

  /** The whole text. Packages that share a licence word for word are listed above one copy of it. */
  text(title: string): string {
    const groups = new Map<string, string[]>()
    for (const one of [...this.#packages.values()].sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version))) {
      const own = readdirSync(one.folder).filter((file) => LICENCE_FILE.test(file)).sort().map((file) => readFileSync(path.join(one.folder, file), "utf8").trim()).join("\n\n")
      if (!own && !one.license) throw new Error(`${one.name} ${one.version} doesn't say what its licence is, so it can't be shipped.`)
      const text = own || `${one.license} licence. ${one.author ? `Copyright ${one.author}.` : "The package includes no copy of it."}`
      groups.set(text, [...(groups.get(text) ?? []), `${one.name} ${one.version}${one.license ? ` (${one.license})` : ""}`])
    }
    const line = "-".repeat(80)
    return `${title}\n\n${[...groups].map(([text, names]) => `${line}\n${names.join("\n")}\n${line}\n\n${text}\n`).join("\n")}`
  }

  /** Writes the text to a file. */
  write(file: string, title: string): void {
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, this.text(title))
  }
}

/** For Vite and Astro: puts the licences of what is in the page beside it. */
export function noticesPlugin({ title, fonts = [], resolve }: PageNotices) {
  const notices = new Notices()
  return {
    name: "splay:notices",
    apply: "build" as const,
    generateBundle(this: PluginContext, _options: unknown, bundle: Record<string, { type: string; modules?: Record<string, unknown> }>) {
      if (this.environment && this.environment.name !== "client") return
      for (const chunk of Object.values(bundle)) if (chunk.modules) notices.add(Object.keys(chunk.modules))
      notices.add(fonts.map(resolve))
      this.emitFile({ type: "asset", fileName: "THIRD_PARTY_NOTICES.txt", source: notices.text(title) })
    },
  }
}
