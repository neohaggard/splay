/**
 * Packs the built command into one file anyone can install: `node scripts/pack.ts`, after `bun run build`. With a tag,
 * such as `node scripts/pack.ts v0.2.0`, it also stops unless the version and the changelog agree with it, and writes the
 * release's notes. The result is in `.artifacts/release`.
 */
import { execFileSync } from "node:child_process"
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"

const repo = resolve(import.meta.dirname, "..")
const command = join(repo, "packages/cli"), out = join(repo, ".artifacts/release")

/** One release of the `splay` command. */
class Release {
  private readonly manifest = JSON.parse(readFileSync(join(command, "package.json"), "utf8")) as Record<string, unknown> & { version: string }

  /** What the changelog says about this version. */
  notes(tag: string): string {
    if (tag !== `v${this.manifest.version}`) throw new Error(`The tag is ${tag}, but packages/cli/package.json says ${this.manifest.version}.`)
    const sections = readFileSync(join(repo, "CHANGELOG.md"), "utf8").split(/^## /m).slice(1)
    const section = sections.find((one) => one.startsWith(`${this.manifest.version} `) || one.startsWith(`${this.manifest.version}\n`))
    if (!section) throw new Error(`CHANGELOG.md has no section for ${this.manifest.version}.`)
    return section.slice(section.indexOf("\n")).trim()
  }

  /** Writes `splay.tgz`. Everything it runs on is already bundled, so it names no other packages. */
  pack(): string {
    for (const part of ["main.js", "preview", "studio/index.html", "sample/shoal"]) if (!existsSync(join(command, "dist", part))) throw new Error(`packages/cli/dist has no ${part}. Run bun run build first.`)
    const folder = join(out, "package"), file = join(out, "splay.tgz")
    rmSync(out, { recursive: true, force: true })
    mkdirSync(folder, { recursive: true })
    for (const part of ["bin", "dist", "README.md"]) cpSync(join(command, part), join(folder, part), { recursive: true, filter: (from) => !from.endsWith("main.js.map") })
    cpSync(join(repo, "LICENSE"), join(folder, "LICENSE"))
    const { private: _private, scripts: _scripts, dependencies: _dependencies, devDependencies: _devDependencies, ...manifest } = this.manifest
    writeFileSync(join(folder, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`)
    // Without this, a Mac adds a hidden twin of every file
    execFileSync("tar", ["-czf", file, "-C", out, "package"], { env: { ...process.env, COPYFILE_DISABLE: "1" } })
    rmSync(folder, { recursive: true })
    return file
  }
}

const release = new Release(), tag = process.argv[2]
const notes = tag ? release.notes(tag) : undefined
const file = release.pack()
if (notes) writeFileSync(join(out, "notes.md"), `${notes}\n`)
console.log(`${file.slice(repo.length + 1)}, ${(statSync(file).size / 1e6).toFixed(1)} MB`)
