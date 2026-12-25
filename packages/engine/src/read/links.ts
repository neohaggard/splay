import { posix } from "node:path"
import type * as t from "@babel/types"
import type { ElementRef, ScreenLink } from "@splay/protocol"
import { attribute, attributeValue, calleeName, isFunction, unwrap, walk, type Node } from "../source/ast.ts"
import type { SourceFile } from "../source/source-file.ts"
import type { Model } from "./model.ts"
import type { RouteInfo } from "./routes.ts"

/** Stands for a part of a path that is worked out while the app runs. */
const ANY = "\u0000"

/** A place in code that goes somewhere. */
interface Jump { path: string; ref?: ElementRef }

/** Whether a function only goes somewhere because there is nothing to go back to. */
const FALLBACK = /canGoBack|canDismiss/

/** Router methods that open a screen. */
const OPENS = new Set(["push", "replace", "navigate", "dismissTo"])

/** Finds which screens lead to which, by following links in each screen and in the components it shows. */
export class LinkReader {
  private readonly model: Model
  private readonly jumps = new WeakMap<SourceFile, Jump[]>()

  /** Keeps what it finds per file version, so reading again is cheap. */
  constructor(model: Model) {
    this.model = model
  }

  /** Every link between two screens, once each. */
  read(routes: RouteInfo[]): ScreenLink[] {
    const links = new Map<string, ScreenLink>()
    const pages = new Set(routes.map((route) => route.screen.file))
    const imports = new Map<string, string[]>()
    for (const { screen } of routes) for (const file of this.shown(screen.file, pages, imports)) {
      const source = this.model.workspace.source(file)
      for (const jump of source ? this.jumpsIn(source) : []) {
        // Code that runs by itself in a shared helper says nothing about this screen
        if (!jump.ref && file !== screen.file) continue
        const to = match(jump.path, screen.id, routes)
        if (!to || to === screen.id) continue
        const key = `${screen.id}\0${to}`
        if (!links.has(key)) links.set(key, { from: screen.id, to, ...(jump.ref ? { ref: jump.ref } : {}) })
      }
    }
    return [...links.values()]
  }

  /** A screen's file and everything it uses, not crossing into other screens. */
  private shown(start: string, pages: Set<string>, imports: Map<string, string[]>): Set<string> {
    const seen = new Set([start])
    const queue = [start]
    for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
      let targets = imports.get(file)
      if (!targets) imports.set(file, (targets = this.importsOf(file)))
      for (const target of targets) if (!seen.has(target) && !pages.has(target) && !/(^|\/)_layout\.[jt]sx?$/.test(target)) {
        seen.add(target)
        queue.push(target)
      }
    }
    return seen
  }

  /** The files a file really uses, seen through `index.ts` files that only re-export. */
  private importsOf(file: string): string[] {
    const source = this.model.workspace.source(file)
    const targets = new Set<string>()
    for (const bound of source?.topLevel().values() ?? []) {
      if (bound.kind !== "import" || bound.typeOnly) continue
      const direct = this.model.workspace.resolver.resolve(file, bound.source)
      if (!direct) continue
      const place = bound.imported === "*" ? null : this.model.evaluator.exportPlace(direct, bound.imported)
      targets.add(place?.file.file ?? direct)
    }
    return [...targets]
  }

  /** Every link, redirect and router call in a file. */
  private jumpsIn(file: SourceFile): Jump[] {
    const known = this.jumps.get(file)
    if (known) return known
    const found: Jump[] = []
    walk(file.ast.program, (node) => {
      // <Link href="…">, <Redirect href="…">, <Button href="…">
      if (node.type === "JSXElement") {
        const attr = attribute(node, "href")
        const value = attr && attributeValue(attr)
        if (value) for (const path of this.paths(value, file)) found.push({ path, ref: { file: file.file, index: file.indexOf(node), hash: file.hash } })
        return
      }
      if (node.type !== "CallExpression" || node.callee.type !== "MemberExpression" || !OPENS.has(calleeName(node) ?? "")) return
      const first = node.arguments[0]
      if (!first || !this.isRouter(node.callee.object, file) || this.isFallback(node, file)) return
      const element = this.trigger(node, file)
      for (const path of this.paths(first, file)) found.push({ path, ...(element ? { ref: { file: file.file, index: file.indexOf(element), hash: file.hash } } : {}) })
    })
    this.jumps.set(file, found)
    return found
  }

  /** True for `router`, `useRouter()` and names holding them. */
  private isRouter(node: Node, file: SourceFile): boolean {
    const at = unwrap(node)
    if (at.type === "CallExpression") return /^use(Router|Navigation)$/.test(calleeName(at) ?? "")
    if (at.type !== "Identifier") return false
    const bound = file.lookup(at.name, at)
    if (bound?.kind === "import") return bound.imported === "router"
    if (bound?.kind === "var" && bound.init) return this.isRouter(bound.init, file)
    return /^(router|navigation)$/.test(at.name)
  }

  /** True for `router.canGoBack() ? router.back() : router.replace("/")`, which is a back button, not a link. */
  private isFallback(call: Node, file: SourceFile): boolean {
    for (const above of file.ancestors(call)) {
      if ((above.type === "ConditionalExpression" || above.type === "IfStatement") && FALLBACK.test(file.raw(above.test))) return true
      if (isFunction(above)) return above.body.type === "BlockStatement" && above.body.body.some((statement) => statement.type === "IfStatement" && FALLBACK.test(file.raw(statement.test)))
    }
    return false
  }

  /** The paths an expression can stand for. */
  private paths(input: Node, file: SourceFile, depth = 0): string[] {
    const node = unwrap(input)
    if (depth > 6) return []
    if (node.type === "ConditionalExpression") return [...this.paths(node.consequent, file, depth + 1), ...this.paths(node.alternate, file, depth + 1)]
    if (node.type === "LogicalExpression") return [...this.paths(node.left, file, depth + 1), ...this.paths(node.right, file, depth + 1)]
    if (node.type === "StringLiteral") return [node.value]
    if (node.type === "TemplateLiteral") {
      const path = node.quasis.map((quasi, index) => {
        const expression = node.expressions[index]
        const value = expression ? this.model.evaluator.evaluate(expression, file) : null
        return quasi.value.raw + (value ? (value.kind === "scalar" && value.value !== null && value.value !== undefined ? String(value.value) : ANY) : "")
      }).join("")
      return [path]
    }
    if (node.type === "ObjectExpression") {
      const pathname = node.properties.find((property): property is t.ObjectProperty => property.type === "ObjectProperty" && property.key.type === "Identifier" && property.key.name === "pathname")
      return pathname ? this.paths(pathname.value, file, depth + 1) : []
    }
    const value = this.model.evaluator.evaluate(node, file)
    if (value.kind === "scalar") return typeof value.value === "string" ? [value.value] : []
    if (value.kind === "object") {
      const pathname = value.entries.get("pathname")
      return pathname?.kind === "scalar" && typeof pathname.value === "string" ? [pathname.value] : []
    }
    // A name whose value has branches
    const bound = node.type === "Identifier" ? file.lookup(node.name, node) : undefined
    return bound?.kind === "var" && bound.init && !bound.path.length ? this.paths(bound.init, file, depth + 1) : []
  }

  /** The element that sets off a router call: the one around it, or the one its function is handed to. */
  private trigger(call: Node, file: SourceFile): t.JSXElement | null {
    const around = file.enclosingElement(call)
    if (around) return around
    for (const above of file.ancestors(call)) {
      if (!isFunction(above)) continue
      const holder = file.parent(above)
      const name = above.type === "FunctionDeclaration" ? above.id?.name : holder?.type === "VariableDeclarator" && holder.id.type === "Identifier" ? holder.id.name : holder?.type === "CallExpression" && file.parent(holder)?.type === "VariableDeclarator" ? nameOf(file.parent(holder)) : undefined
      const user = name ? file.references(name).map((node) => file.enclosingElement(node)).find(Boolean) : undefined
      if (user) return user
    }
    return null
  }
}

/** The name a declarator introduces. */
function nameOf(node: Node | undefined): string | undefined {
  return node?.type === "VariableDeclarator" && node.id.type === "Identifier" ? node.id.name : undefined
}

/** The screen a path opens. Exact names win over dynamic parts. */
function match(path: string, from: string, routes: RouteInfo[]): string | null {
  if (/^[a-z][\w+.-]*:|^#/i.test(path) || path.startsWith(ANY)) return null
  const clean = path.replace(/[?#].*$/, "")
  // Relative paths go from the folder the current address is in, as in a browser
  const absolute = clean.startsWith("/") ? clean : posix.resolve(posix.dirname(from), clean)
  const parts = absolute.split("/").filter((part) => part && !/^\([^()]*\)$/.test(part) && part !== "index")
  let best: { id: string; score: number } | null = null
  for (const { screen, segments } of routes) {
    const shown = segments.filter((segment) => !/^\(.*\)$/.test(segment))
    const rest = shown.at(-1)?.startsWith("[...") ?? false
    if (rest ? parts.length < shown.length : parts.length !== shown.length) continue
    let score = 0
    const fits = shown.every((segment, index) => {
      const part = parts[index] as string
      if (segment === part) return (score += 3) > 0
      if (segment.startsWith("[")) return (score += part.includes(ANY) ? 2 : 1) > 0
      return false
    })
    if (fits && (!best || score > best.score)) best = { id: screen.id, score }
  }
  return best?.id ?? null
}
