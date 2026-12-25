import { icon, scene, tide } from "./art"
import { dataFor, screens } from "./shoal"
import { walk, type Model, type Node, type Val } from "./model"

/** Draws a sample screen as DOM, the way React Native Web would: flex columns by default, inline styles only. */

type Scope = Record<string, unknown>
type Scheme = "light" | "dark"
export interface Meta { key: string; id: string; name: string; uid: string; owners: { id: string; name: string }[]; text?: string }

const PX = new Set(["flex", "opacity", "zIndex", "fontWeight", "aspectRatio", "flexGrow", "flexShrink"])
const PAIRS: Record<string, string[]> = {
  paddingHorizontal: ["paddingLeft", "paddingRight"], paddingVertical: ["paddingTop", "paddingBottom"], marginHorizontal: ["marginLeft", "marginRight"], marginVertical: ["marginTop", "marginBottom"],
}
const ORDER = ["padding", "margin", "borderWidth", "borderRadius", "borderColor", "paddingHorizontal", "paddingVertical", "marginHorizontal", "marginVertical"]

const lookup = (scope: Scope, path: string): unknown => {
  const at = path.match(/^(.+)\[(\d+)\]$/)
  if (at) return (lookup(scope, at[1]!) as string)?.[Number(at[2])]
  return path.split(".").reduce<unknown>((v, k) => (v as Scope)?.[k], scope)
}
const fill = (text: string, scope: Scope) => text.replace(/\{([^}]+)\}/g, (_, p: string) => String(lookup(scope, p) ?? ""))

export const tokenValue = (m: Model, name: string, scheme: Scheme) => { const tk = m.tokens.find(x => x.name === name); return scheme === "dark" ? tk?.dark ?? tk?.value : tk?.value }

/** Refs count elements in written order; ids carry a hash that changes with the file. */
export const idOf = (m: Model, file: string, uid: string) => `${file}#${walk(m.files[file]!.root).findIndex(n => n.uid === uid)}@${hashOf(m, file)}`

const hashOf = (m: Model, file: string) => {
  let hash = 5381
  for (const c of JSON.stringify([m.files[file]!.styles, m.files[file]!.root])) hash = ((hash * 33) ^ c.charCodeAt(0)) >>> 0
  return hash.toString(36)
}

export class Renderer {
  constructor(private readonly doc: Document, private readonly model: Model, private readonly scheme: Scheme, private readonly path: string) {}

  readonly nodes = new Map<string, { el: HTMLElement; meta: Meta }>()
  private readonly ids = new Map<string, string>()
  private readonly seen = new Set<string>()

  screen(): HTMLElement {
    const data = dataFor(this.path), root = this.doc.createElement("div")
    ;(data.tabs as { active: boolean; tint?: string }[]).forEach(x => (x.tint = String(tokenValue(this.model, x.active ? "colors.coral" : "colors.muted", this.scheme))))
    Object.assign(root.style, { position: "absolute", inset: "0", display: "flex", flexDirection: "column", overflow: "hidden", fontFamily: "-apple-system, system-ui, sans-serif", background: String(tokenValue(this.model, "colors.page", this.scheme)) })
    const route = matchRoute(this.path)
    if (!route) { root.textContent = "This route doesn't exist"; return root }
    root.append(...this.file(route.file, data, [], "s"))
    if (data.showTabs) root.append(...this.file("components/TabBar.tsx", data, [], "t"))
    return root
  }

  private file(path: string, scope: Scope, owners: Meta["owners"], key: string) {
    if (!this.seen.has(path)) {
      const hash = hashOf(this.model, path)
      walk(this.model.files[path]!.root).forEach((n, i) => this.ids.set(n.uid, `${path}#${i}@${hash}`))
      this.seen.add(path)
    }
    return this.node(path, this.model.files[path]!.root, scope, owners, key)
  }

  private node(file: string, n: Node, scope: Scope, owners: Meta["owners"], key: string): HTMLElement[] {
    if (n.each) return ((lookup(scope, n.each.list) as unknown[]) ?? []).flatMap((item, i) => this.one(file, n, { ...scope, [n.each!.as]: item }, owners, `${key}:${i}`))
    return this.one(file, n, scope, owners, key)
  }

  private one(file: string, n: Node, scope: Scope, owners: Meta["owners"], key: string): HTMLElement[] {
    if (n.when && !lookup(scope, n.when)) return []
    const id = this.ids.get(n.uid)!, props = Object.fromEntries(Object.entries(n.props).map(([k, v]) => [k, this.value(v, scope)]))
    const component = `components/${n.tag}.tsx`
    if (this.model.files[component]) return this.file(component, { ...scope, props }, [...owners, { id, name: n.tag }], `${key}/${n.uid}`)

    const el = this.doc.createElement(n.tag === "Text" ? "span" : "div"), meta: Meta = { key: `${key}/${n.uid}`, id, uid: n.uid, name: n.tag, owners }
    Object.assign(el.style, { boxSizing: "border-box", position: "relative", display: "flex", flexDirection: "column", flexShrink: "0", minWidth: "0", margin: "0", ...(n.tag === "Text" ? { display: "block", whiteSpace: "pre-wrap", flexShrink: "1" } : {}), ...(n.tag === "ScrollView" ? { overflowY: "auto", scrollbarWidth: "none" } : {}) })
    applyStyles(el, this.stylesOf(file, n, scope))
    if (n.tag === "Scene") { Object.assign(el.style, { position: "absolute", inset: "0" }); el.innerHTML = scene(String(props.kind)) }
    if (n.tag === "Icon") el.innerHTML = icon(String(props.name), Number(props.size), String(props.color))
    if (n.tag === "TideCurve") { el.style.flex = "1"; el.innerHTML = tide(String(props.color), String(props.color) + "26", String(tokenValue(this.model, "colors.coral", this.scheme))) }
    if (n.text !== undefined) { el.textContent = fill(n.text, scope); meta.text = el.textContent }
    if (props.href) el.dataset.href = String(props.href)
    n.children.forEach(c => el.append(...this.node(file, c, scope, owners, meta.key)))
    el.dataset.key = meta.key
    this.nodes.set(meta.key, { el, meta })
    return [el]
  }

  private value(v: Val, scope: Scope): unknown {
    if (typeof v === "object") return "t" in v ? tokenValue(this.model, v.t, this.scheme) : this.expression(v.e, scope)
    return typeof v === "string" ? fill(v, scope) : v
  }

  private expression(source: string, scope: Scope): unknown {
    if (source.startsWith("week.metres")) return Math.round((Number(lookup(scope, "week.metres")) / Number(scope.best)) * 64)
    if (source.startsWith("active ?")) return lookup(scope, "tab.tint")
    return lookup(scope, source)
  }

  private stylesOf(file: string, n: Node, scope: Scope) {
    const merged: Record<string, unknown> = {}
    for (const layer of [...n.sheets.map(s => this.model.files[file]!.styles[s] ?? {}), n.inline]) for (const [k, v] of Object.entries(layer)) merged[k] = this.value(v, scope)
    return merged
  }
}

/** Writes React Native style names onto an element, broad ones first so `paddingTop` beats `padding`. */
export const applyStyles = (el: HTMLElement, styles: Record<string, unknown>) => {
  const rank = (k: string) => { const i = ORDER.indexOf(k); return i < 0 ? ORDER.length : i }
  for (const [k, v] of Object.entries(styles).sort(([a], [b]) => rank(a) - rank(b))) {
    if (v === null || v === undefined) continue
    const css = typeof v === "number" && !PX.has(k) ? `${v}px` : String(v)
    if (k === "borderWidth" || /^border.+Width$/.test(k)) el.style.setProperty(k === "borderWidth" ? "border-style" : k.replace("Width", "Style").replace(/[A-Z]/g, c => "-" + c.toLowerCase()), "solid")
    if (k === "flex") el.style.flex = `${v} 1 0%`
    else for (const p of PAIRS[k] ?? [k]) (el.style as unknown as Record<string, string>)[p] = css
  }
}

export const matchRoute = (path: string) => {
  const parts = path.split("/")
  const fits = (id: string) => { const q = id.split("/"); return q.length === parts.length && q.every((x, i) => x === parts[i] || x.startsWith("[")) }
  return screens.find(s => s.id === path) ?? screens.find(s => fits(s.id))
}

/** A still of a screen as an SVG data URL. Stands in for the simulator's screen. */
export const picture = (model: Model, path: string, scheme: Scheme = "light", width = 393, height = 852, decorate?: (root: HTMLElement) => void): string => {
  const root = new Renderer(document, model, scheme, path).screen()
  decorate?.(root)
  root.setAttribute("xmlns", "http://www.w3.org/1999/xhtml")
  Object.assign(root.style, { position: "relative", width: `${width}px`, height: `${height}px`, inset: "auto" })
  const html = new XMLSerializer().serializeToString(root)
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><foreignObject width="100%" height="100%">${html}</foreignObject></svg>`)}`
}
