import type * as t from "@babel/types"
import { attribute, attributeValue, calleeName, isFunction, startOf, type Node } from "../source/ast.ts"
import type { SourceFile } from "../source/source-file.ts"
import type { Env, Evaluator, Value } from "./evaluator.ts"
import { textPieces } from "./text.ts"

/** What a layout says about one of its screens. */
export interface LayoutEntry {
  /** The route's name inside the layout: `index`, `food/[id]`, `(tabs)`. */
  name: string
  title?: string
  presentation?: "modal" | "sheet" | "stack"
  /** Left out of the tab bar with `href: null`. */
  hidden: boolean
}

/** One `_layout` file: how it shows its screens, and what it says about each. */
export interface LayoutInfo { kind: "tabs" | "stack" | "slot"; entries: LayoutEntry[]; presentation?: LayoutEntry["presentation"] }

/** Expo Router's presentation names, in Splay's words. */
const PRESENTATIONS: Record<string, "modal" | "sheet"> = { modal: "modal", fullScreenModal: "modal", transparentModal: "modal", containedModal: "modal", containedTransparentModal: "modal", pageSheet: "modal", formSheet: "sheet" }

/** Reads a layout file: which navigator it uses and the options it gives each screen. */
export function readLayout(file: SourceFile, evaluator: Evaluator): LayoutInfo {
  const info: LayoutInfo = { kind: "slot", entries: [] }
  for (const { node, tag } of file.elements) {
    const [root = "", part] = tag.split(".")
    if (!part && /^(Tabs|NativeTabs|BottomTabs|MaterialTopTabs|TopTabs)$/.test(root)) info.kind = "tabs"
    else if (!part && /^(Stack|Drawer|JsStack|NativeStack)$/.test(root) && info.kind === "slot") info.kind = "stack"
    if (!part && /^(Tabs|NativeTabs|Stack|Drawer)$/.test(root)) {
      const shared = optionsOf(node, "screenOptions", file, evaluator, new Map())
      const presentation = shared && PRESENTATIONS[text(shared, "presentation") ?? ""]
      if (presentation && info.kind === "stack") info.presentation = presentation
    }

    // <Stack.Screen name="…">, <NativeTabs.Trigger name="…">, <TabTrigger name="…" href="…">
    if (part !== "Screen" && part !== "Trigger" && root !== "TabTrigger") continue
    if (root === "TabTrigger") info.kind = "tabs"
    for (const env of itemEnvs(node, file, evaluator)) {
      const name = attributeText(node, "name", file, evaluator, env)
      if (!name) continue
      const options = optionsOf(node, "options", file, evaluator, env)
      const title = (options && (text(options, "title") ?? text(options, "tabBarLabel") ?? text(options, "headerTitle") ?? text(options, "drawerLabel"))) || labelIn(node, file, evaluator, env)
      const presentation = options ? PRESENTATIONS[text(options, "presentation") ?? ""] : undefined
      const href = options?.kind === "object" ? options.entries.get("href") : undefined
      info.entries.push({ name, hidden: href?.kind === "scalar" && href.value === null, ...(title ? { title } : {}), ...(presentation ? { presentation } : {}) })
    }
  }
  return info
}

/** The title a screen gives itself with `<Stack.Screen options={{ title }} />` or a titled page component. */
export function ownTitle(file: SourceFile, evaluator: Evaluator): string | null {
  for (const { node, tag } of file.elements) if (/^(Stack|Tabs|Drawer)\.Screen$/.test(tag)) {
    const options = optionsOf(node, "options", file, evaluator, new Map())
    const title = options && (text(options, "title") ?? text(options, "headerTitle"))
    if (title) return title
  }
  // <Screen title="Your data">, <SheetHeader title="Log symptoms">, near the top of the page
  for (const { node, tag } of file.elements) {
    const page = /(Screen|Page)$/.test(tag)
    if (!page && !/^(Sheet|Screen|Page|Nav|Top|App)?(Header|Bar|Toolbar)$/.test(tag)) continue
    let depth = 0
    for (const above of file.ancestors(node)) if (above.type === "JSXElement") depth++
    const title = depth <= (page ? 1 : 3) ? attributeText(node, "title", file, evaluator, new Map()) : null
    if (title && title.length < 40 && !/^\d/.test(title)) return title
  }
  return null
}

/** The arguments an element is drawn with: one empty set normally, or one per item inside `LIST.map(…)`. */
function itemEnvs(element: t.JSXElement, file: SourceFile, evaluator: Evaluator): Env[] {
  for (const above of file.ancestors(element)) {
    if (!isFunction(above)) continue
    const call = file.parent(above)
    if (call?.type !== "CallExpression" || calleeName(call) !== "map" || call.callee.type !== "MemberExpression") return [new Map()]
    const list = evaluator.evaluate(call.callee.object, file)
    return list.kind === "array" ? list.items.map((item, index) => new Map([[above as Node, [item, { kind: "scalar", value: index }]]])) : []
  }
  return [new Map()]
}

/** An attribute's string, when it can be worked out. */
function attributeText(element: t.JSXElement, name: string, file: SourceFile, evaluator: Evaluator, env: Env): string | null {
  const attr = attribute(element, name)
  const value = attr && attributeValue(attr)
  const read = value && evaluator.evaluate(value, file, env)
  return read && read.kind === "scalar" && typeof read.value === "string" ? read.value : null
}

/** An options object, also when it is returned by a function. */
function optionsOf(element: t.JSXElement, name: string, file: SourceFile, evaluator: Evaluator, env: Env): (Value & { kind: "object" }) | null {
  const attr = attribute(element, name)
  const value = attr && attributeValue(attr)
  if (!value) return null
  let read = evaluator.evaluate(value, file, env)
  if (read.kind === "function") read = evaluator.invoke(read, [], { file, node: value, env })
  return read.kind === "object" ? read : null
}

/** A string property of an options object. */
function text(options: Value & { kind: "object" }, name: string): string | undefined {
  const value = options.entries.get(name)
  return value?.kind === "scalar" && typeof value.value === "string" && value.value ? value.value : undefined
}

/** The words in a tab's `<Label>`. */
function labelIn(element: t.JSXElement, file: SourceFile, evaluator: Evaluator, env: Env): string | undefined {
  const label = file.elements.find(({ node, tag }) => /(^|\.)Label$/.test(tag) && startOf(node) > startOf(element) && (node.end as number) < (element.end as number))
  if (!label) return undefined
  const [piece, ...more] = textPieces(file, label.node) ?? []
  if (!piece || more.length) return undefined
  if (piece.kind !== "hole") return piece.value.trim()
  const container = label.node.children.find((child) => child.type === "JSXExpressionContainer")
  const read = container && evaluator.evaluate(container.expression, file, env)
  return read?.kind === "scalar" && typeof read.value === "string" ? read.value : undefined
}
