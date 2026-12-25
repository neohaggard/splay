import { join, posix } from "node:path"
import type { Screen, Section } from "@splay/protocol"
import { calleeName, keyName, unwrap, walk, type Node } from "../source/ast.ts"
import { readJson } from "../source/json.ts"
import type { SourceFile } from "../source/source-file.ts"
import { isFolder } from "../source/layout.ts"
import type { Model } from "./model.ts"
import { ownTitle, readLayout, type LayoutEntry, type LayoutInfo } from "./layouts.ts"

/** A screen with the details links need. */
export interface RouteInfo { screen: Screen; segments: string[] }

/** Files in the routes folder that aren't screens. */
const NOT_SCREENS = /^(_layout|\+html|\+not-found|\+native-intent|\+middleware)$|\+api$/

/** Screens people see before the app proper, which belong together. */
const FIRST_RUN = /^(onboarding|welcome|intro|get-?started|sign-?(in|up)|log-?in|register|auth|splash)$/i

/** Names that need the folder's name to make sense: `plan/edit` is “Edit plan”. */
const ACTIONS = /^(new|edit|create|add|import|share|pick|select|choose|scan|search|view|manage|preview|active|current|recent|past|upcoming)$/

/** Better words than the folder name, for common groups. */
const FRIENDLY: Record<string, string> = { auth: "Sign in", app: "App", main: "Main", tabs: "Tabs", home: "Home", public: "Public", modals: "Modals", modal: "Modals", protected: "App", authenticated: "App", onboarding: "Onboarding" }

/** The router's folder for an app, relative to it, or null when there is none. */
function routesFolder(model: Model): string | null {
  const { app } = model.workspace.layout
  const config = readJson<{ expo?: { plugins?: unknown[] } }>(join(app, "app.json"))
  for (const plugin of config?.expo?.plugins ?? []) if (Array.isArray(plugin) && plugin[0] === "expo-router" && typeof plugin[1]?.root === "string") return posix.normalize(plugin[1].root)
  return ["app", "src/app"].find((folder) => isFolder(join(app, folder))) ?? null
}

/** Reads the screens and the parts they belong to from the routes folder and its layouts. */
export function readRoutes(model: Model): { routes: RouteInfo[]; sections: Section[] } {
  const folder = routesFolder(model)
  if (!folder) return { routes: [], sections: [] }
  const { workspace, evaluator } = model

  // Sort files into layouts and screens. `home.ios.tsx` only counts when there is no plain `home.tsx`
  const layouts = new Map<string, LayoutInfo>()
  const pages = new Map<string, string>()
  for (const file of workspace.scripts()) {
    if (!file.startsWith(`${folder}/`)) continue
    const route = file.slice(folder.length + 1).replace(/\.[cm]?[jt]sx?$/, "")
    const plain = route.replace(/\.(ios|android|native|web)$/, "")
    const name = posix.basename(plain)
    if (name === "_layout") {
      const source = workspace.source(file)
      if (source && (plain === route || !layouts.has(dirOf(plain)))) layouts.set(dirOf(plain), readLayout(source, evaluator))
    } else if (!NOT_SCREENS.test(name) && (plain === route || !pages.has(plain))) pages.set(plain, file)
  }

  // Folders with one screen don't make a part of the app
  const sizes = new Map<string, number>()
  for (const route of pages.keys()) sizes.set(route.split("/")[0] as string, (sizes.get(route.split("/")[0] as string) ?? 0) + 1)

  const sections = new Map<string, Section>()
  const routes: RouteInfo[] = []
  const taken = new Set<string>()
  const examples = new ExampleFinder(model)
  const tabs = [...layouts.values()].filter((layout) => layout.kind === "tabs").flatMap((layout) => layout.entries).map((entry) => ({ id: sectionId(entry.name), name: entry.title ?? words(sectionId(entry.name)) }))
  for (const [route, file] of pages) for (const variant of expandArrays(route)) {
    const levels = levelsOf(variant, layouts)
    const id = idOf(variant, taken)
    taken.add(id)
    const title = titleOf(model, file, variant, levels)
    const section = sectionOf(variant, levels, sizes, tabs)
    if (!sections.has(section.id)) sections.set(section.id, { id: section.id, name: section.name, hue: -1 })
    const params = paramsOf(id).map((name) => ({ name, ...examples.find(name, id, file) }))
    routes.push({
      segments: id.split("/").filter(Boolean),
      screen: { id, title, file, section: section.id, presentation: presentationOf(levels), params, path: fillPath(id, Object.fromEntries(params.map((param) => [param.name, param.example]))) },
    })
  }

  // Tabs first, in the order the tab bar shows them; then first-run screens, then the rest
  const order = tabs.map((tab) => tab.id)
  const rank = (id: string): number => (order.includes(id) ? order.indexOf(id) : id === "more" ? 1000 : FIRST_RUN.test(id) ? 100 : 200)
  const ordered = [...sections.values()].sort((a, b) => rank(a.id) - rank(b.id) || inOrder(a.name, b.name))
  // What is left over isn't a part of its own, so it has no colour
  for (const [index, section] of ordered.filter((one) => one.id !== "more").entries()) section.hue = (index % 6) as Section["hue"]
  const place = new Map(ordered.map((section, index) => [section.id, index]))
  const depth: Record<Screen["presentation"], number> = { tab: 0, stack: 1, sheet: 2, modal: 3 }
  routes.sort((a, b) => (place.get(a.screen.section) as number) - (place.get(b.screen.section) as number) || depth[a.screen.presentation] - depth[b.screen.presentation] || inOrder(a.screen.id, b.screen.id))
  separateTitles(model, routes, ordered)
  return { routes, sections: ordered }
}

/** A path with its params filled in. */
export function fillPath(id: string, params: Record<string, string>): string {
  const path = id.replace(/\[(?:\.\.\.)?([^\]]+)\]/g, (_, name: string) => (params[name] ?? "1").split("/").map(encodeURIComponent).join("/"))
  return path || "/"
}

/** The names of the dynamic parts of a route. */
export function paramsOf(id: string): string[] {
  return [...id.matchAll(/\[(?:\.\.\.)?([^\]]+)\]/g)].map((match) => match[1] as string)
}

// ---------- Reading a route ---------- //

/** One layout a route passes through, with the name it has there. */
interface Level { layout: LayoutInfo; name: string; entry?: LayoutEntry }

/** The layouts around a route, outermost first. */
function levelsOf(route: string, layouts: Map<string, LayoutInfo>): Level[] {
  const parts = route.split("/")
  const starts: number[] = []
  for (let depth = 0; depth < parts.length; depth++) if (layouts.has(parts.slice(0, depth).join("/"))) starts.push(depth)
  return starts.map((start, index) => {
    const end = starts[index + 1] ?? parts.length
    const name = parts.slice(start, end).join("/")
    const layout = layouts.get(parts.slice(0, start).join("/")) as LayoutInfo
    const entry = layout.entries.find((candidate) => candidate.name === name || candidate.name === `${name}/index` || `${candidate.name}/index` === name)
    return { layout, name, ...(entry ? { entry } : {}) }
  })
}

/** The URL of a route: groups and `index` left out, made unique when two groups share a URL. */
function idOf(route: string, taken: Set<string>): string {
  const parts = route.split("/")
  const shown = parts.filter((part, index) => !/^\(.*\)$/.test(part) && !(part === "index" && index === parts.length - 1))
  const id = `/${shown.join("/")}`
  return taken.has(id) ? `/${parts.filter((part) => part !== "index").join("/")}` : id
}

/** `(home,search)/detail` is one file shown in two groups. */
function expandArrays(route: string): string[] {
  const match = /\(([^()]*,[^()]*)\)/.exec(route)
  return match ? (match[1] as string).split(",").flatMap((name) => expandArrays(route.replace(match[0], `(${name.trim()})`))) : [route]
}

/** How a screen appears, following every layout from the outside in. */
function presentationOf(levels: Level[]): Screen["presentation"] {
  let shown: Screen["presentation"] = "stack"
  for (const level of levels) {
    const special = level.entry?.presentation ?? level.layout.presentation
    if (special) shown = special
    else if (shown === "modal" || shown === "sheet") continue
    else if (level.layout.kind === "tabs") shown = "tab"
    // The first screen of a stack inside a tab is what the tab shows
    else if (shown === "tab" && level.layout.kind === "stack" && !/(^|\/)index$/.test(level.name)) shown = "stack"
  }
  return shown
}

/** A name for a screen: what its layout calls it, what it calls itself, or what its file is called. */
function titleOf(model: Model, file: string, route: string, levels: Level[]): string {
  const last = levels.at(-1)
  if (last?.entry?.title) return last.entry.title
  // A tab's own title covers the first screen in it
  if (/(^|\/)index$/.test(route)) for (const level of [...levels].reverse()) if (level.entry?.title && level.layout.kind === "tabs") return level.entry.title
  const source = model.workspace.source(file)
  // A detail screen is named after the thing it shows, which its component usually says: `SwimmerScreen`
  if (/\[/.test(posix.basename(route))) return (source && componentWords(source)) ?? nameFromRoute(route)
  return (source && ownTitle(source, model.evaluator)) ?? nameFromRoute(route)
}

/** Words from the name of a page's component: `SwimmerScreen` → `Swimmer`. Null when it says nothing. */
function componentWords(source: SourceFile): string | null {
  const entry = source.exports().get("default")
  const node = entry?.kind === "node" ? unwrap(entry.node) : null
  const name = entry?.kind === "local" ? entry.name : node?.type === "Identifier" ? node.name : node?.type === "FunctionDeclaration" ? node.id?.name : undefined
  const bare = name?.replace(/(Screen|Page|Route|View|Modal|Sheet)+$/, "") ?? ""
  return !bare || /^(Index|Detail|Details|Id|Slug|App|Default|Home)$/i.test(bare) ? null : words(bare)
}

/** Gives every screen a title of its own. The first of a set keeps the plain one, plain routes before detail screens. */
function separateTitles(model: Model, routes: RouteInfo[], sections: Section[]): void {
  const taken = new Set<string>()
  const detail = (route: RouteInfo): boolean => route.segments.at(-1)?.startsWith("[") ?? false
  for (const route of [...routes].sort((a, b) => Number(detail(a)) - Number(detail(b)))) {
    const { screen, segments } = route
    const plain = screen.title
    const above = segments.slice(0, -1).findLast((segment) => !/^[[(]/.test(segment))
    const source = model.workspace.source(screen.file)
    const options = [
      plain,
      source && componentWords(source),
      detail(route) && above ? words(singular(above)) : null,
      detail(route) ? `${plain} detail` : null,
      above ? `${words(singular(above))} ${plain.toLowerCase()}` : null,
      `${plain} in ${sections.find((section) => section.id === screen.section)?.name ?? screen.section}`,
    ]
    let title = options.find((option): option is string => Boolean(option) && !taken.has((option as string).toLowerCase()))
    for (let n = 2; !title; n++) if (!taken.has(`${plain} ${n}`.toLowerCase())) title = `${plain} ${n}`
    screen.title = title
    taken.add(title.toLowerCase())
  }
}

/** Sorts names as a person would, with `Page 2` before `Page 10`. */
const inOrder = (a: string, b: string): number => a.localeCompare(b, "en", { numeric: true })

/** Words for a route without a title: `food/[id]` → `Food`, `food/new` → `New food`, `quick-add` → `Quick add`. */
function nameFromRoute(route: string): string {
  const parts = route.split("/").filter((part) => !/^\(.*\)$/.test(part))
  const last = parts.at(-1) ?? "index"
  const before = parts.slice(0, -1).findLast((part) => !part.startsWith("["))
  if (last === "index") return before ? nameFromRoute(parts.slice(0, -1).join("/")) : "Home"
  if (last.startsWith("[")) return before ? words(singular(before)) : words(last.replace(/[[\].]/g, ""))
  if (before && ACTIONS.test(last)) return `${words(last)} ${words(singular(before)).toLowerCase()}`
  return words(last)
}

/** The part of the app a route belongs to. */
function sectionOf(route: string, levels: Level[], sizes: Map<string, number>, tabs: { id: string; name: string }[]): { id: string; name: string } {
  const tab = levels.findLast((level) => level.layout.kind === "tabs")
  if (tab) {
    const id = sectionId(tab.name)
    const bare = tab.name.split("/")[0]?.replace(/[()]/g, "") ?? ""
    return { id, name: tab.entry?.title ?? (bare === "index" ? "Home" : words(bare)) }
  }
  const [first = "", ...rest] = route.split("/")
  const bare = first.replace(/[()]/g, "")
  // `recipe/[id]` belongs with the Recipes tab
  const kin = rest.length ? tabs.find((candidate) => singular(candidate.id) === singular(bare.toLowerCase())) : undefined
  if (kin) return kin
  if (FIRST_RUN.test(bare)) return { id: bare.toLowerCase(), name: FRIENDLY[bare.toLowerCase()] ?? words(bare) }
  if (rest.length && (sizes.get(first) ?? 0) > 1) return { id: sectionId(first), name: FRIENDLY[bare.toLowerCase()] ?? words(bare) }
  // In an app without tabs, loose screens are its main part
  return levels.some((level) => level.layout.entries.some((entry) => entry.name === "(tabs)")) ? { id: "more", name: "More" } : { id: "main", name: "Main" }
}

/** One id for a tab and a folder with the same name. */
function sectionId(name: string): string {
  return (name.split("/")[0] ?? "").replace(/[()]/g, "").toLowerCase()
}

/** `quick-add` → `Quick add`, `workoutHistory` → `Workout history`. */
function words(name: string): string {
  const text = name.replace(/([a-z\d])([A-Z])/g, "$1 $2").replace(/[-_]+/g, " ").trim().toLowerCase()
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** `recipes` → `recipe`, well enough for a title. */
function singular(name: string): string {
  return /ies$/.test(name) ? `${name.slice(0, -3)}y` : /(ss|us|is)$/.test(name) ? name : /(ches|shes|xes|sses)$/.test(name) ? name.slice(0, -2) : name.replace(/s$/, "")
}

/** The folder part of a route. */
function dirOf(route: string): string {
  const dir = posix.dirname(route)
  return dir === "." ? "" : dir
}

// ---------- Example params ---------- //

/** Finds values that make a dynamic screen show something real: from the data it looks its param up in, then from data with a fitting name. */
class ExampleFinder {
  private readonly model: Model
  private lists: { name: string; file: string; node: Node; items: Map<string, string>[] }[] | null = null

  /** Looks through the model's workspace. */
  constructor(model: Model) {
    this.model = model
  }

  /** An example for one param of a route. `guessed` when nothing in the project suggested it. */
  find(param: string, id: string, file: string): { example: string; guessed: boolean } {
    const subject = singular(id.split("/").filter((part) => part && !part.startsWith("[")).at(-1) ?? "").replace(/-/g, "").toLowerCase()
    const field = param.toLowerCase().endsWith("id") ? "id" : param
    const looked = this.lookedUp(param, file)
    let best: { value: string; score: number } | null = null
    for (const list of this.sampleLists()) {
      const value = list.items[0]?.get(param) ?? list.items[0]?.get(field)
      if (!value) continue
      // Best is the list the screen searches with its param. Otherwise it has to be about this screen by name,
      // and being imported by the screen settles ties
      const named = subject.length > 2 && list.name.replace(/[_-]/g, "").toLowerCase().includes(subject) ? 4 : subject.length > 2 && singular(posix.basename(list.file).replace(/\..*$/, "").replace(/-/g, "").toLowerCase()) === subject ? 2 : 0
      const score = (looked.has(list.node) ? 8 : 0) + named + (this.imports(file, list.file) ? 1 : 0)
      if (score > 1 && (!best || score > best.score)) best = { value, score }
    }
    return best ? { example: best.value, guessed: best.score < 4 } : { example: "1", guessed: true }
  }

  /** The lists a screen passes its param to: `spots.find((spot) => spot.id === id)`, or the same inside `findSpot(id)`. */
  private lookedUp(param: string, file: string): Set<Node> {
    const found = new Set<Node>()
    const source = this.model.workspace.source(file)
    if (!source) return found
    const { evaluator } = this.model
    const collect = (root: Node, where: SourceFile): void => walk(root, (node) => {
      if (node.type !== "CallExpression" || node.callee.type !== "MemberExpression" || !/^(find|filter|findLast)$/.test(calleeName(node) ?? "")) return
      const list = unwrap(node.callee.object)
      const bound = list.type === "Identifier" ? where.lookup(list.name, list) : undefined
      const place = bound && evaluator.bindingPlace(bound, where)
      if (place) found.add(place.node)
    })
    // Only calls that are given the param: as an argument, or inside the search
    for (const use of source.references(param)) {
      let call: Node | undefined
      for (const above of source.ancestors(use)) if (above.type === "CallExpression" && (call = above)) break
      if (call?.type !== "CallExpression") continue
      if (call.callee.type === "MemberExpression") collect(call, source)
      else if (call.callee.type === "Identifier" && call.arguments.some((argument) => argument === use)) {
        const bound = source.lookup(call.callee.name, call)
        const place = bound && evaluator.bindingPlace(bound, source)
        if (place) collect(place.node, place.file)
      }
    }
    return found
  }

  /** Lists of plain records with string or number fields, such as `MOCK_RECIPES`. */
  private sampleLists(): { name: string; file: string; node: Node; items: Map<string, string>[] }[] {
    if (this.lists) return this.lists
    this.lists = []
    for (const file of this.model.workspace.scripts()) {
      const source = this.model.workspace.source(file)
      if (!source) continue
      for (const bound of source.topLevel().values()) {
        const list = bound.kind === "var" && bound.init ? unwrap(bound.init) : null
        const items = list?.type === "ArrayExpression" ? list.elements : list?.type === "ObjectExpression" ? list.properties.map((property) => (property.type === "ObjectProperty" ? property.value : null)) : []
        const first = items[0] && unwrap(items[0])
        if (first?.type !== "ObjectExpression") continue
        const fields = new Map<string, string>()
        if (list?.type === "ObjectExpression" && list.properties[0]) fields.set("id", keyName(list.properties[0]) ?? "")
        for (const property of first.properties) {
          const name = keyName(property)
          if (name && property.type === "ObjectProperty" && (property.value.type === "StringLiteral" || property.value.type === "NumericLiteral")) fields.set(name, String(property.value.value))
        }
        if ([...fields.keys()].some((name) => /id$|slug|key|code/i.test(name))) this.lists.push({ name: bound.name, file, node: (bound as { init: Node }).init, items: [fields] })
      }
    }
    return this.lists
  }

  /** Whether a file imports another. */
  private imports(from: string, to: string): boolean {
    return Boolean(this.model.workspace.source(from)?.imports().some((node) => this.model.workspace.resolver.resolve(from, node.source.value) === to))
  }
}
