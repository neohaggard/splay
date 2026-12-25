import { execFileSync } from "node:child_process"
import { basename, join } from "node:path"
import { hashSource, type Project, type Screen, type ScreenLink, type Section, type Token } from "@splay/protocol"
import { allDependencies, readJson } from "../source/json.ts"
import { LinkReader } from "./links.ts"
import type { Model } from "./model.ts"
import { readRoutes } from "./routes.ts"

/** Reads the project as a whole: screens, sections, links, tokens. */
export class ProjectReader {
  private readonly model: Model
  private readonly links: LinkReader
  private readonly isSample: boolean
  private git: { at: number; value: Project["git"] } | null = null

  /** `isSample` marks the app that ships with Splay. */
  constructor(model: Model, isSample: boolean) {
    this.model = model
    this.links = new LinkReader(model)
    this.isSample = isSample
  }

  /** Everything about the project, as it is now. */
  read(): Project {
    const { layout } = this.model.workspace
    const config = readJson<{ expo?: { name?: string }; name?: string }>(join(layout.app, "app.json"))
    const { routes, sections } = readRoutes(this.model)
    const expo = allDependencies(layout.pkg)["expo"]?.replace(/^[^\d]*/, "")
    const git = this.readGit()
    const links = this.links.read(routes)
    const screens = routes.map((route) => route.screen)
    this.settle(screens, sections, links)
    return {
      id: hashSource(layout.app), name: config?.expo?.name ?? config?.name ?? layout.pkg.name ?? basename(layout.app), root: layout.app,
      ...(expo ? { expoVersion: expo } : {}), styling: this.styling(),
      screens, sections, links, tokens: this.tokens(), isSample: this.isSample, ...(git ? { git } : {}),
    }
  }

  /** Gives loose screens to the part of the app that leads to them, when only one does. */
  private settle(screens: Screen[], sections: Section[], links: ScreenLink[]): void {
    const home = new Map(screens.map((screen) => [screen.id, screen.section]))
    for (const screen of screens) {
      if (screen.section !== "more") continue
      const from = new Set(links.filter((link) => link.to === screen.id).map((link) => home.get(link.from) as string))
      if (from.size === 1 && !from.has("more")) screen.section = [...from][0] as string
    }
    const last = sections.findIndex((section) => section.id === "more")
    if (last !== -1 && !screens.some((screen) => screen.section === "more")) sections.splice(last, 1)
    const order = new Map(sections.map((section, index) => [section.id, index]))
    screens.sort((a, b) => (order.get(a.section) as number) - (order.get(b.section) as number))
  }

  /** Tokens in the protocol's shape, with how many places use each. */
  tokens(): Token[] {
    return this.model.tokens.tokens.map((token) => ({
      name: token.name, group: token.group, value: token.value, ...(token.dark !== undefined ? { dark: token.dark } : {}), file: token.file, uses: this.model.usage.ofToken(token.name).length, editable: true,
    }))
  }

  /** The ways this project styles things, judged by what its code does. */
  private styling(): Project["styling"] {
    const dependencies = allDependencies(this.model.workspace.layout.pkg)
    const found: Project["styling"] = []
    if ("nativewind" in dependencies) found.push("nativewind")
    if ("uniwind" in dependencies) found.push("uniwind")
    const sheets = this.model.workspace.scripts().some((file) => this.model.workspace.text(file)?.includes("StyleSheet.create("))
    if (sheets || !found.length) found.push("stylesheet")
    return found
  }

  /** The branch and the number of uncommitted files. Read-only, and remembered for a moment. */
  private readGit(): Project["git"] {
    if (this.git && Date.now() - this.git.at < 3000) return this.git.value
    let value: Project["git"]
    try {
      // Without optional locks, looking never gets in the way of the person's own git commands
      const out = execFileSync("git", ["--no-optional-locks", "status", "--porcelain", "--branch", "--", "."], { cwd: this.model.workspace.layout.app, encoding: "utf8", timeout: 2000, stdio: ["ignore", "pipe", "ignore"], maxBuffer: 8 << 20 })
      const [head = "", ...files] = out.split("\n").filter(Boolean)
      const branch = /^## (?:No commits yet on )?(.+?)(?:\.\.\.|$| \[)/.exec(head)?.[1] ?? "HEAD"
      value = { branch, dirty: files.length }
    } catch {
      value = undefined
    }
    this.git = { at: Date.now(), value }
    return value
  }
}
