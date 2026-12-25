import type * as t from "@babel/types"
import type { StyleValue } from "@splay/protocol"
import { refuse } from "../errors.ts"
import { nearestElements } from "../read/elements.ts"
import type { Model } from "../read/model.ts"
import { propWords } from "../read/props.ts"
import { attribute, attributeValue, endOf, isFunction, memberName, startOf, tagName, unwrap, type Node } from "../source/ast.ts"
import type { SourceFile } from "../source/source-file.ts"

/** Styles by name. */
type Look = Record<string, StyleValue>

/** What has to be set so that an element looks the same inside a new View. */
export interface Fit {
  /** For the new View: the element's own place and size among its neighbours. */
  outer: Look
  /** For the element: how it fills the View. */
  inner: Look
  /** The element's position, now the View's. */
  loosen: ["position" | (typeof OFFSETS)[number], StyleValue][]
  /** How far below the wrapped element the one to style is, for a provider or gesture around it. */
  depth: number
  /** Whether touches go past the element to what is under it, which the View may not stop. */
  letsTouchesThrough: boolean
}

/** The styles of an element, and whether it draws words. `unclear` holds the styles that depend on something. */
interface Box { styles: Map<string, StyleValue>; unclear: Set<string>; isText: boolean }

const OFFSETS = ["top", "right", "bottom", "left", "start", "end", "inset"] as const
/** How much of the free space around it an element takes, and where it sits in it. */
const SHARE = ["flex", "flexGrow", "flexShrink", "flexBasis", "alignSelf"] as const
const SIZES = ["width", "minWidth", "maxWidth", "height", "minHeight", "maxHeight"] as const
const SIDEWAYS = ["marginLeft", "marginRight", "marginHorizontal", "marginStart", "marginEnd"]
const UPRIGHT = ["marginTop", "marginBottom", "marginVertical"]
/** What makes the edges of a text visible, so that its width matters. */
const EDGES = ["backgroundColor", "borderWidth", "borderBottomWidth", "borderTopWidth", "borderLeftWidth", "borderRightWidth", "boxShadow"]

/** Components that are only as big as what they draw, wherever they are. */
const OWN_SIZE = /(Icon|Icons|Ionicons|SymbolView|Switch|Checkbox)$/
/** Components that give the element inside them no box of their own. */
const NO_BOX = /(Provider|Boundary|Detector|Fragment|Suspense)$/

const isPercent = (value: StyleValue | undefined): value is string => typeof value === "string" && value.endsWith("%")

/**
 * Works out how to keep an element's look when a View goes around it. A column stretches its children sideways and a row
 * doesn't, percentages count from the parent, and an element's share of its parent's space has to become the View's.
 */
export class FitReader {
  private readonly model: Model

  /** Reads through the model. */
  constructor(model: Model) {
    this.model = model
  }

  /** What to set on the View and on the element. Refuses when its place is only known while the app runs. */
  read(source: SourceFile, wrapped: t.JSXElement, direction: "row" | "column"): Fit {
    const { node, depth } = this.inside(source, wrapped)
    const tag = tagName(node)
    const box = this.boxOf(source, node)
    const get = (prop: string): StyleValue | undefined => box.styles.get(prop)
    const parent = this.parentOf(source, wrapped)

    // Whatever decides the element's place must be known
    const isAbsolute = get("position") === "absolute"
    for (const prop of ["position", ...SHARE, ...(isAbsolute ? OFFSETS : [])]) if (box.unclear.has(prop)) refuse(`The ${propWords(prop)} of this \`${tag}\` depends on something while the app runs, so a View around it could move it.`, "Wrap it in code.")

    const outer: Look = {}
    const inner: Look = {}
    const loosen: Fit["loosen"] = []
    const grows = !isAbsolute && (Number(get("flex") ?? 0) > 0 || Number(get("flexGrow") ?? 0) > 0)
    const isRow = direction === "row"

    // ---------- What the View takes over ---------- //

    if (isAbsolute) {
      outer.position = "absolute"
      loosen.push(["position", "relative"])
      for (const prop of OFFSETS) {
        const value = get(prop)
        if (value === undefined) continue
        outer[prop] = value
        loosen.push([prop, 0])
      }
    } else for (const prop of SHARE) {
      const value = get(prop)
      if (value !== undefined && value !== 0 && value !== "auto") outer[prop] = value
    }
    if (typeof get("zIndex") === "number") outer.zIndex = get("zIndex") as number
    // `margin: "auto"` pushes against the free space of the parent
    const isAuto = (...props: string[]): boolean => props.some((prop) => get(prop) === "auto")
    for (const prop of ["margin", ...SIDEWAYS, ...UPRIGHT]) if (isAuto(prop)) outer[prop] = "auto"

    // ---------- What the element filled ---------- //

    const stretches = !isAbsolute && (get("alignSelf") ?? "auto") === "auto" ? parent.stretches : get("alignSelf") === "stretch"
    const has = (...props: string[]): boolean => props.some((prop) => get(prop) !== undefined || box.unclear.has(prop))
    const ownSize = OWN_SIZE.test(tag)
    const across = stretches && !ownSize && !isAuto("margin", ...(parent.isRow ? UPRIGHT : SIDEWAYS))
    const both = (from: string, to: string): boolean => has("inset") || (has(from) && has(to))
    const fillsWidth = isAbsolute ? !has("width") && (both("left", "right") || both("start", "end")) : parent.isRow ? grows : across && !has("width")
    const fillsHeight = isAbsolute ? !has("height") && both("top", "bottom") : parent.isRow ? across && !has("height") : grows

    // Along the View the element has to grow; across it, it stretches unless it says otherwise
    const isPlainText = box.isText && !EDGES.some((prop) => has(prop)) && /^(left|auto|undefined)$/.test(String(get("textAlign")))
    const fillsAlong = isRow ? fillsWidth : fillsHeight
    const fillsAcross = isRow ? fillsHeight : fillsWidth
    const hasFlex = !isAbsolute && Number(get("flex") ?? 0) > 0
    if (fillsAlong && !hasFlex && !(grows && parent.isRow === isRow) && !(isPlainText && !(grows && isRow))) inner.flex = 1
    // Words still have to wrap where they did: a column holds them in, and a row lets them run on
    const isFixed = has("width", "flexShrink") && !isPercent(get("width"))
    if (!isFixed && !hasFlex) {
      if (isRow && inner.flex === undefined && !has("width") && (box.isText || ((isAbsolute || !parent.isRow) && this.holdsWords(source, node)))) inner.flexShrink = 1
      if (parent.isRow && !isAbsolute && box.isText) outer.flexShrink = 1
    }
    if (fillsAcross && !["stretch", "auto", undefined].includes(get("alignSelf") as string | undefined)) inner.alignSelf = "stretch"
    if (parent.isRow !== isRow && outer.flexBasis !== undefined) inner.flexBasis = "auto"

    // As wide as its height says, where the row gives the height
    const ratio = get("aspectRatio")
    if (parent.isRow && fillsHeight && !has("width") && ratio !== undefined) outer.aspectRatio = ratio

    // Percentages count from the parent, which is now the View
    for (const prop of SIZES) {
      const value = get(prop)
      const isWide = /width/i.test(prop)
      if (!isPercent(value)) continue
      // The View is as wide as the parent already
      if (isWide && !isAbsolute && !parent.isRow && across) continue
      outer[prop] = value
      if (value !== "100%") inner[prop] = "100%"
    }
    const touches = attribute(node, "pointerEvents")
    const value = touches && attributeValue(touches)
    const letsTouchesThrough = value ? !(value.type === "StringLiteral" && /^(auto|box-only)$/.test(value.value)) : has("pointerEvents") && !/^(auto|box-only)$/.test(String(get("pointerEvents")))
    return { outer, inner, loosen, depth, letsTouchesThrough }
  }

  // ---------- Reading ---------- //

  /** Whether words in an element could need more than one line. */
  private holdsWords(source: SourceFile, node: t.JSXElement): boolean {
    if (this.model.elements.kind(source, node, tagName(node)) === "component") return true
    return source.elements.some((one) => startOf(one.node) > startOf(node) && endOf(one.node) < endOf(node) && ["text", "component"].includes(this.model.elements.kind(source, one.node, one.tag)))
  }

  /** The element that has the box: past providers, and past a Link that hands everything on. */
  private inside(source: SourceFile, element: t.JSXElement): { node: t.JSXElement; depth: number } {
    let node = element
    for (;;) {
      if (!NO_BOX.test(tagName(node)) && !attribute(node, "asChild")) break
      const next = nearestElements({ type: "JSXFragment", children: node.children } as unknown as Node)
      if (next.length !== 1) break
      node = next[0] as t.JSXElement
    }
    return { node, depth: source.indexOf(node) - source.indexOf(element) }
  }

  /** An element's styles. For an app's own component, those of the element it draws, with what is set here on top. */
  private boxOf(source: SourceFile, node: t.JSXElement, depth = 0): Box {
    const { elements, styles, workspace } = this.model
    const target = elements.component(source, node, tagName(node))
    const component = target && elements.functionOf(target)
    const home = target?.file ? workspace.source(target.file) : null
    const root = component && home && isFunction(component) && depth < 5 ? nearestElements(component.body).at(-1) : undefined
    const box: Box = home && root ? this.boxOf(home, this.inside(home, root).node, depth + 1) : { styles: new Map(), unclear: new Set(), isText: elements.kind(source, node, tagName(node)) === "text" }
    for (const decl of styles.read(source, node).decls) {
      if (decl.owner) continue
      box.styles.delete(decl.prop)
      box.unclear.delete(decl.prop)
      if (decl.when || decl.value === null || decl.layer.animated) box.unclear.add(decl.prop)
      else box.styles.set(decl.prop, decl.value)
    }
    return box
  }

  /** How the parent lays out its children. Outside this file nothing is known, and a column that stretches is what React Native does. */
  private parentOf(source: SourceFile, element: t.JSXElement): { isRow: boolean; stretches: boolean } {
    const above = source.enclosingElement(element)
    if (!above) return { isRow: false, stretches: true }
    const tag = tagName(above)
    if (NO_BOX.test(tag)) return this.parentOf(source, above)
    const isFlag = (name: string): boolean => {
      const attr = attribute(above, name)
      const value = attr && attributeValue(attr)
      return Boolean(attr && (!value || !(value.type === "BooleanLiteral" && !value.value)))
    }
    const isList = /(List|ScrollView|Carousel)$/.test(tag)
    if (isList) {
      // The style is the window's. What is in it is laid out by another one
      const content = this.contentOf(source, above)
      const isRow = isFlag("horizontal") || isFlag("numColumns") || String(content("flexDirection")).startsWith("row")
      return { isRow, stretches: isStretch(content("alignItems")) }
    }
    const { styles } = this.boxOf(...this.holderOf(source, above))
    return { isRow: String(styles.get("flexDirection")).startsWith("row"), stretches: isStretch(styles.get("alignItems")) }
  }

  /** Values of a list's `contentContainerStyle`. */
  private contentOf(source: SourceFile, list: t.JSXElement): (prop: string) => unknown {
    const attr = attribute(list, "contentContainerStyle")
    const node = attr && attributeValue(attr)
    const value = node ? this.model.evaluator.evaluate(node, source) : null
    const parts = value?.kind === "array" ? value.items : value ? [value] : []
    return (prop) => {
      for (const part of [...parts].reverse()) {
        const found = part.kind === "object" ? part.entries.get(prop) : undefined
        if (found?.kind === "scalar") return found.value
      }
      return undefined
    }
  }

  /** The element that children really go into: for `<Card>`, the one inside Card that holds `{children}`. */
  private holderOf(source: SourceFile, node: t.JSXElement, depth = 0): [SourceFile, t.JSXElement] {
    const { elements, workspace } = this.model
    const target = elements.component(source, node, tagName(node))
    const component = target && elements.functionOf(target)
    const home = target?.file ? workspace.source(target.file) : null
    if (!component || !home || depth > 4) return [source, node]
    const holder = home.elements.find((one) => startOf(one.node) >= startOf(component) && endOf(one.node) <= endOf(component) && one.node.children.some((child) => {
      const held = child.type === "JSXExpressionContainer" && child.expression.type !== "JSXEmptyExpression" ? unwrap(child.expression) : null
      return held && ((held.type === "Identifier" && held.name === "children") || (held.type === "MemberExpression" && memberName(held) === "children"))
    }))
    return holder ? this.holderOf(home, holder.node, depth + 1) : [source, node]
  }
}

/** Whether a parent's `alignItems` makes its children as wide as itself. */
function isStretch(alignItems: unknown): boolean {
  return alignItems === undefined || alignItems === "stretch"
}
