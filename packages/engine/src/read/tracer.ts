import type * as t from "@babel/types"
import { parseId, type ElementRef, type Through } from "@splay/protocol"
import { attribute, attributeValue, calleeName, isFunction, keyName, memberName, unwrap, type Node } from "../source/ast.ts"
import type { Binding, SourceFile } from "../source/source-file.ts"
import type { Workspace } from "../source/workspace.ts"
import type { ElementReader } from "./elements.ts"
import { returnStatements, type Env, type Evaluator, type Value } from "./evaluator.ts"
import type { Above } from "./styles.ts"
import { holdsElements, textPieces } from "./text.ts"
import type { UsageIndex } from "./usage.ts"

// ---------- What is known ---------- //

/** What a function was given for one of its parameters. */
type Given =
  /** A component's props, as written on the element that draws it. */
  | { kind: "props"; element: t.JSXElement; tag: string; scope: Scope; through?: Through }
  /** An argument of an ordinary call. */
  | { kind: "node"; node: Node; scope: Scope }

/** A file being read, with what is known about the functions around the place being read. */
export interface Scope {
  file: SourceFile
  given: Map<Node, Given[]>
  /** Rows of lists that are known, by the callback that draws them. */
  rows: Map<Node, number>
}

/** The last thing a value went through on its way from where it is written. It decides what to tell people. */
export type Via =
  | { kind: "prop"; element: t.JSXElement; tag: string; name: string; scope: Scope }
  /** The component's own default. `element` is the use that left the prop out, when known. */
  | { kind: "default"; name: string; element?: t.JSXElement; tag?: string; scope?: Scope }
  | { kind: "constant"; name: string; list: boolean }

/** One place a value can be written. */
export interface Source {
  node: Node
  scope: Scope
  /** `children`: the words between an element's tags. `template`: words around computed parts. */
  kind: "value" | "children" | "template"
  when?: string
  via?: Via
}

/** Every place a value can come from. `lost` says why there may be others that can't be seen. */
export interface Traced {
  sources: Source[]
  lost?: string
  missing: boolean
  /** The element can show more than this value: `{label}{note ? <Text>…</Text> : null}`. */
  beside?: boolean
}

/** A step into a value: a property or index, or any item of a list or table, with the question that picks one. */
type Step = string | { any: string }

/** What following carries along. */
interface Trail { scope: Scope; when?: string; via?: Via; depth: number }

/** List methods whose result holds the same items, in some order. */
const SAME_ITEMS = new Set(["filter", "sort", "toSorted", "reverse", "toReversed", "slice"])
/** List methods that pick one item. */
const ONE_ITEM = new Set(["find", "findLast", "at", "pop", "shift"])
/** Calls that hand back what they are given. */
const SAME_VALUE = new Set(["freeze", "memo", "seal", "useDeferredValue"])
/** Components that draw their rows with a function, and the prop holding the rows. */
const ROW_PROPS: Record<string, { from: string; path: string }> = { renderItem: { from: "data", path: "item" }, renderSectionHeader: { from: "sections", path: "section" }, renderSectionFooter: { from: "sections", path: "section" } }

// ---------- Tracer ---------- //

/**
 * Follows a value back through props, defaults, constants, conditions and lists to every place it can be written.
 * It reports all of them and never picks one, so the caller can tell whether the answer is certain.
 */
export class Tracer {
  private readonly workspace: Workspace
  private readonly evaluator: Evaluator
  private readonly elements: ElementReader
  private readonly usage: UsageIndex
  private readonly envs = new WeakMap<Scope, Env>()
  private steps = 0
  private stop: ((node: Node, file: SourceFile) => boolean) | undefined

  /** Reads through the model's parts. */
  constructor(workspace: Workspace, evaluator: Evaluator, elements: ElementReader, usage: UsageIndex) {
    this.workspace = workspace
    this.evaluator = evaluator
    this.elements = elements
    this.usage = usage
  }

  // ---------- Where we are ---------- //

  /**
   * What is known at an element, from the elements it was drawn through. Each link of the chain is checked against the
   * source: one that doesn't draw the component around the next is left out. Without a chain, a component used once is certain too.
   */
  scope(file: SourceFile, element: t.JSXElement, through?: Through): Scope {
    let above: { file: SourceFile; element: t.JSXElement; tag: string; scope: Scope; through?: Through } | undefined
    const enter = (source: SourceFile, node: t.JSXElement, item: number | undefined): Scope => {
      const scope: Scope = { file: source, given: new Map(), rows: new Map() }
      const component = outerFunction(source, node)
      if (component) {
        const props = above && this.draws(above.file, above.element, above.tag, component) ? above : this.onlyUse(source, component)
        if (props) scope.given.set(component, [{ kind: "props", element: props.element, tag: props.tag, scope: props.scope, ...(props === above && above.through ? { through: above.through } : {}) }])
      }
      const row = item === undefined ? null : rowFunction(source, node)
      if (row && item !== undefined && drawnAsIs(source, row)) scope.rows.set(row, item)
      return scope
    }
    for (const [index, owner] of (through?.owners ?? []).entries()) {
      const found = this.elementOf(parseId(owner.id))
      const own: Through = { owners: (through as Through).owners.slice(0, index), ...(owner.item === undefined ? {} : { item: owner.item }) }
      above = found ? { ...found, scope: enter(found.file, found.element, owner.item), through: own } : undefined
    }
    return enter(file, element, through?.item)
  }

  /** The element a reference from the screen means now, or null when its file changed too much. */
  private elementOf(ref: ElementRef | null): { file: SourceFile; element: t.JSXElement; tag: string } | null {
    if (!ref || !this.workspace.isSource(ref.file) || !this.workspace.files().includes(ref.file)) return null
    const file = this.workspace.source(ref.file)
    const found = file?.elements[ref.index]
    if (!file || !found || (ref.hash && ref.hash !== file.hash)) return null
    return { file, element: found.node, tag: found.tag }
  }

  /** The one element that uses a component, when there is only one in the project. */
  private onlyUse(file: SourceFile, component: Node, depth = 0): { file: SourceFile; element: t.JSXElement; tag: string; scope: Scope } | undefined {
    const uses = this.usesOf(file, component)
    const [only] = uses
    if (uses.length !== 1 || !only || depth > 6) return undefined
    const source = this.workspace.source(only.file)
    const found = source?.elements[only.index]
    if (!source || !found) return undefined
    const scope: Scope = { file: source, given: new Map(), rows: new Map() }
    const outer = outerFunction(source, found.node)
    const above = outer && outer !== component ? this.onlyUse(source, outer, depth + 1) : undefined
    if (outer && above) scope.given.set(outer, [{ kind: "props", element: above.element, tag: above.tag, scope: above.scope }])
    return { file: source, element: found.node, tag: found.tag, scope }
  }

  /** Every element that draws the component a function is. */
  usesOf(file: SourceFile, component: Node): ElementRef[] {
    return this.usage.ofComponent(`${file.file}#${definition(file, component).start}`)
  }

  /** Whether an element draws the component a function is. */
  private draws(file: SourceFile, element: t.JSXElement, tag: string, component: Node): boolean {
    const target = this.elements.component(file, element, tag)
    return Boolean(target && this.elements.functionOf(target) === component)
  }

  /** The same knowledge in the evaluator's terms, for working out conditions. */
  env(scope: Scope): Env {
    const known = this.envs.get(scope)
    if (known) return known
    const env: Env = new Map()
    this.envs.set(scope, env)
    for (const [fn, given] of scope.given) env.set(fn, given.map((one) => (one.kind === "node" ? this.evaluator.evaluate(one.node, one.scope.file, this.env(one.scope)) : this.propsValue(one))))
    for (const [fn, row] of scope.rows) {
      const list = listOf(scope.file, fn)
      const value = list ? this.evaluator.evaluate(list, scope.file, env) : null
      const item = value?.kind === "array" ? value.items[row] : undefined
      if (item) env.set(fn, [item, { kind: "scalar", value: row }])
    }
    return env
  }

  /** The props of an element as a value. */
  private propsValue({ element, scope }: Given & { kind: "props" }): Value {
    const entries = new Map<string, Value>()
    let complete = true
    for (const attr of element.openingElement.attributes) {
      if (attr.type === "JSXSpreadAttribute") {
        const spread = this.evaluator.evaluate(attr.argument, scope.file, this.env(scope))
        if (spread.kind === "object") for (const [name, value] of spread.entries) entries.set(name, value)
        if (spread.kind !== "object" || !spread.complete) complete = false
        continue
      }
      const name = attr.name.type === "JSXIdentifier" ? attr.name.name : ""
      const value = attributeValue(attr)
      if (name) entries.set(name, value ? this.evaluator.evaluate(value, scope.file, this.env(scope)) : { kind: "scalar", value: true })
    }
    if (shownChildren(element).length) entries.set("children", { kind: "unknown", reason: "It is what is inside the element" })
    return { kind: "object", entries, complete }
  }

  // ---------- Following ---------- //

  /** Every place an expression's value can be written. Following ends early where `stop` says so, such as at a token. */
  trace(node: Node, scope: Scope, stop?: (node: Node, file: SourceFile) => boolean): Traced {
    this.steps = 0
    this.stop = stop
    try {
      return this.follow(node, [], { scope, depth: 0 })
    } finally {
      this.stop = undefined
    }
  }

  /** The element whose `style` or `className` an expression passes on, by name or in a spread, when it is exactly that. */
  passes(node: Node, scope: Scope): Above | null {
    const at = unwrap(node)
    const name = at.type === "Identifier" ? at : at.type === "MemberExpression" && at.object.type === "Identifier" ? at.object : null
    const bound = name && scope.file.lookup(name.name, name)
    if (!name || bound?.kind !== "param") return null
    const given = scope.given.get(bound.fn)?.[bound.index]
    if (given?.kind !== "props") return null
    const path = [...bound.path.filter((part) => part !== "..."), ...(at.type === "MemberExpression" ? [memberName(at)] : [])]
    const all = ["style", "className"] as const
    const spread = scope.file.parent(at)?.type === "JSXSpreadAttribute" ? scope.file.enclosingElement(at) : undefined
    const attributes = spread && !path.length ? all.filter((one) => !attribute(spread, one) && !(bound.rest && takenBeside(bound).includes(one))) : path.length === 1 ? all.filter((one) => one === path[0]) : []
    if (!attributes.length) return null
    const { file } = given.scope
    return { file, element: given.element, ref: { file: file.file, index: file.indexOf(given.element), hash: file.hash }, attributes, ...(given.through ? { through: given.through } : {}) }
  }

  /** Every place the words of an element can come from, when none are written between its own tags. Null when it shows no single value. */
  words(element: t.JSXElement, scope: Scope): Traced | null {
    this.steps = 0
    const inside = shownChildren(element)
    const texts = inside.length > 1 ? inside.filter((child) => !(child.type === "JSXExpressionContainer" && holdsElements(child.expression))) : inside
    if (texts.length > 1 || (inside.length && !texts.length)) return null
    const [only] = texts
    if (only && inside.length > 1) return only.type === "JSXExpressionContainer" ? { ...this.follow(only.expression as Node, [], { scope, depth: 0 }), beside: true } : null
    if (only) return only.type === "JSXExpressionContainer" ? this.follow(only.expression as Node, [], { scope, depth: 0 }) : null
    // <Text {...props} /> and <Text children={…} />
    return this.prop({ kind: "props", element, tag: "", scope }, ["children"], { scope, depth: 0 }, false)
  }

  /** Follows one expression, then the steps still to take into its value. */
  private follow(input: Node, path: Step[], trail: Trail): Traced {
    const node = unwrap(input)
    const { scope } = trail
    if (++this.steps > 4000 || trail.depth > 40) return lost("It takes too many steps to follow")
    const next = (to: Node, steps = path, more: Partial<Trail> = {}): Traced => this.follow(to, steps, { ...trail, ...more, depth: trail.depth + 1 })
    const [step, ...rest] = path
    if (!path.length && this.stop?.(node, scope.file)) return found(node, trail, "value")

    switch (node.type) {
      case "StringLiteral":
      case "NumericLiteral":
        return path.length ? lost("It is worked out from other values") : found(node, trail, "value")
      case "UnaryExpression":
        return !path.length && node.operator === "-" && node.argument.type === "NumericLiteral" ? found(node, trail, "value") : lost(this.reason(node, scope))
      case "TemplateLiteral":
        return path.length ? lost("It is worked out from other values") : found(node, trail, node.expressions.length ? "template" : "value")
      case "NullLiteral":
      case "BooleanLiteral":
        return nothing()
      case "ConditionalExpression": {
        const test = truth(this.evaluator.evaluate(node.test, scope.file, this.env(scope)))
        if (test !== null) return next(test ? node.consequent : node.alternate)
        const condition = oneLine(scope.file.raw(node.test))
        return join([next(node.consequent, path, { when: both(trail.when, condition) }), next(node.alternate, path, { when: both(trail.when, `!(${condition})`) })])
      }
      case "LogicalExpression": {
        if (node.operator === "&&") {
          const test = truth(this.evaluator.evaluate(node.left, scope.file, this.env(scope)))
          if (test === false) return nothing()
          const right = next(node.right, path, test ? {} : { when: both(trail.when, oneLine(scope.file.raw(node.left))) })
          return test ? right : { ...right, missing: true }
        }
        // `title ?? "Untitled"`: the fallback only counts when the first can be missing
        const left = next(node.left)
        if (!left.missing && !left.lost) return left
        return join([{ ...left, missing: false }, next(node.right)])
      }
      case "Identifier":
        return this.name(node, path, trail)
      case "MemberExpression":
      case "OptionalMemberExpression": {
        const name = memberName(node)
        if (name !== null) return next(node.object, [name, ...path])
        const key = this.evaluator.evaluate(node.property, scope.file, this.env(scope))
        return next(node.object, [key.kind === "scalar" ? String(key.value) : { any: oneLine(scope.file.raw(node.property)) }, ...path])
      }
      case "ObjectExpression":
        return step === undefined ? lost("It is made of several values") : this.object(node, step, rest, trail)
      case "ArrayExpression": {
        if (step === undefined) return lost("It is made of several values")
        if (typeof step === "string") {
          if (!/^\d+$/.test(step)) return lost("It is built from a list")
          const item = node.elements[Number(step)]
          // After `...others` nothing has a known number any more
          if (node.elements.slice(0, Number(step) + 1).some((element) => element?.type === "SpreadElement")) return next(node, [{ any: "" }, ...rest])
          return item ? next(item, rest) : nothing()
        }
        return join(node.elements.map((element) => (!element ? nothing() : element.type === "SpreadElement" ? next(element.argument, path) : next(element, rest))))
      }
      case "CallExpression":
      case "OptionalCallExpression":
        return this.call(node, path, trail)
      default:
        return lost(this.reason(node, scope))
    }
  }

  /** One property of an object literal, or every one of them. */
  private object(node: t.ObjectExpression, step: Step, rest: Step[], trail: Trail): Traced {
    const next = (to: Node, steps: Step[], when?: string): Traced => this.follow(to, steps, { ...trail, when: both(trail.when, when), depth: trail.depth + 1 })
    if (typeof step !== "string") {
      return join(node.properties.map((property) => {
        const key = keyName(property)
        if (property.type === "SpreadElement") return next(property.argument, [step, ...rest])
        if (property.type !== "ObjectProperty" || key === null) return lost("It is built while the app runs")
        return next(property.value, rest, step.any ? `${step.any} === ${JSON.stringify(key)}` : undefined)
      }))
    }
    // The last one written wins
    for (const property of [...node.properties].reverse()) {
      if (property.type === "SpreadElement") {
        const spread = next(property.argument, [step, ...rest])
        if (spread.missing && !spread.sources.length && !spread.lost) continue
        return spread
      }
      if (keyName(property) === null) return lost("It is built while the app runs")
      if (keyName(property) !== step) continue
      return property.type === "ObjectProperty" ? next(property.value, rest) : lost("It is worked out by a function")
    }
    return nothing()
  }

  /** A name: an argument, a variable, or something imported. */
  private name(node: t.Identifier, path: Step[], trail: Trail): Traced {
    const { scope } = trail
    if (node.name === "undefined") return nothing()
    const bound = scope.file.lookup(node.name, node)
    if (!bound) return lost(`\`${node.name}\` isn't defined in the project`)
    if (bound.kind === "param") return this.argument(bound, path, trail)
    if (bound.kind === "var") {
      if (bound.reassigned) return lost(`\`${bound.name}\` changes while the app runs`)
      if (!bound.init || bound.path.includes("...")) return lost(`\`${bound.name}\` can't be followed`)
      const via = this.constant(bound, scope.file, path, trail.via)
      return this.withDefault(this.follow(bound.init, [...bound.path, ...path], { ...trail, ...(via ? { via } : {}), depth: trail.depth + 1 }), bound, path, trail)
    }
    if (bound.kind === "import") {
      const target = this.workspace.resolver.resolve(scope.file.file, bound.source)
      if (!target) return lost(`It comes from the package ${bound.source}`)
      // import * as copy from "./copy"
      const [first, ...rest] = path
      const [name, steps] = bound.imported === "*" && typeof first === "string" ? [first, rest] : [bound.imported, path]
      const place = name === "*" ? null : this.evaluator.exportPlace(target, name)
      if (!place) return lost(`\`${bound.name}\` can't be followed`)
      const via: Via = { kind: "constant", name: bound.imported === "default" ? bound.name : name, list: isItem(steps[0]) }
      return this.follow(place.node, steps, { ...trail, scope: { file: place.file, given: new Map(), rows: new Map() }, via, depth: trail.depth + 1 })
    }
    return lost(`\`${bound.name}\` is worked out while the app runs`)
  }

  /** What to say about a value found under a variable. One that only passes something on doesn't count. */
  private constant(bound: Binding & { kind: "var" }, file: SourceFile, path: Step[], before: Via | undefined): Via | undefined {
    const init = bound.init && unwrap(bound.init)
    if (!file.isTopLevel(bound) && !/^(ObjectExpression|ArrayExpression|StringLiteral|NumericLiteral|TemplateLiteral|ConditionalExpression)$/.test(init?.type ?? "")) return before
    return { kind: "constant", name: bound.name, list: init?.type === "ArrayExpression" || isItem(path[0]) }
  }

  /** A function's argument: a component's prop, the row of a list, or what a call passed. */
  private argument(bound: Binding & { kind: "param" }, path: Step[], trail: Trail): Traced {
    const { scope } = trail
    const steps: Step[] = [...bound.path.filter((part) => part !== "..."), ...path]
    const given = scope.given.get(bound.fn)?.[bound.index]
    if (given?.kind === "props") {
      const [name] = steps
      // { label, ...rest }: what was taken by name isn't in the rest
      if (bound.rest && typeof name === "string" && takenBeside(bound).includes(name)) return nothing()
      return this.withDefault(this.prop(given, steps, trail, true), bound, path, trail)
    }
    if (given) return this.withDefault(this.follow(given.node, steps, { ...trail, scope: given.scope, depth: trail.depth + 1 }), bound, path, trail)
    if (bound.index === 0) {
      // LIST.map((item) => …)
      const list = listOf(scope.file, bound.fn)
      const row = scope.rows.get(bound.fn)
      if (list) return this.follow(list, [row === undefined ? { any: "" } : String(row), ...steps], { ...trail, depth: trail.depth + 1 })
      // <FlatList data={LIST} renderItem={({ item }) => …} />
      const drawn = rowsOf(scope.file, bound.fn)
      if (drawn && steps[0] === drawn.path) return this.follow(drawn.list, [{ any: "" }, ...steps.slice(1)], { ...trail, depth: trail.depth + 1 })
    }
    const uses = this.usesOf(scope.file, bound.fn).length
    return lost(uses > 1 ? `It comes in through \`${bound.name}\`, and each of the ${uses} places that use this sets its own` : `It comes in through \`${bound.name}\`, set where this is used`)
  }

  /** A prop of a component, from the element that draws it. */
  private prop(given: Given & { kind: "props" }, steps: Step[], trail: Trail, named: boolean): Traced {
    const [name, ...rest] = steps
    const { element, tag, scope } = given
    if (typeof name !== "string") return lost("It is made of several values")
    const via: Via | undefined = named ? { kind: "prop", element, tag, name, scope } : trail.via
    const inner: Trail = { ...trail, scope, ...(via ? { via } : {}), depth: trail.depth + 1 }

    // Words between the tags win over a `children` attribute
    const inside = name === "children" ? shownChildren(element) : []
    if (inside.length) {
      const [only] = inside
      if (inside.length === 1 && only?.type === "JSXExpressionContainer") return this.follow(only.expression as Node, rest, inner)
      const pieces = textPieces(scope.file, element)
      if (!pieces || rest.length || !pieces.some((piece) => piece.kind !== "hole" && piece.value.trim())) return lost("It is made of several parts")
      return found(element, inner, "children")
    }
    for (const attr of [...element.openingElement.attributes].reverse()) {
      if (attr.type === "JSXSpreadAttribute") {
        const spread = this.follow(attr.argument, [name, ...rest], inner)
        if (spread.missing && !spread.sources.length && !spread.lost) continue
        return spread
      }
      if (attr.name.type !== "JSXIdentifier" || attr.name.name !== name) continue
      const value = attributeValue(attr)
      return value ? this.follow(value, rest, inner) : lost(`\`${name}\` is only switched on`)
    }
    return nothing()
  }

  /** Adds a parameter's default when the value can be missing. */
  private withDefault(traced: Traced, bound: Binding & { kind: "param" | "var" }, path: Step[], trail: Trail): Traced {
    if (!traced.missing || !bound.fallback) return traced
    const given = bound.kind === "param" ? trail.scope.given.get(bound.fn)?.[bound.index] : undefined
    const name = String(bound.path.at(-1) ?? bound.name)
    const via: Via = given?.kind === "props" && !path.length && bound.path.length === 1 ? { kind: "default", name, element: given.element, tag: given.tag, scope: given.scope } : { kind: "default", name }
    return join([{ ...traced, missing: false }, this.follow(bound.fallback, path, { ...trail, via, depth: trail.depth + 1 })])
  }

  /** Calls that pick from a list, pass something on, or are the project's own small functions. */
  private call(node: t.CallExpression | t.OptionalCallExpression, path: Step[], trail: Trail): Traced {
    const { scope } = trail
    const name = calleeName(node)
    const first = node.arguments[0]
    const next = (to: Node, steps = path): Traced => this.follow(to, steps, { ...trail, depth: trail.depth + 1 })
    if (name && SAME_VALUE.has(name) && first) return next(first)
    if (name === "useMemo" && first && isFunction(first)) return this.returns(first, null, path, trail)

    // Lists
    const callee = node.callee
    if ((callee.type === "MemberExpression" || callee.type === "OptionalMemberExpression") && name) {
      const [step, ...rest] = path
      const owner = callee.object.type === "Identifier" && !scope.file.lookup(callee.object.name, callee) ? callee.object.name : null
      if (owner === "Object" && first) {
        if (name === "values" && isItem(step)) return next(first, [{ any: "" }, ...rest])
        if (name === "entries" && isItem(step) && rest[0] === "1") return next(first, [{ any: "" }, ...rest.slice(1)])
        return lost(this.reason(node, scope))
      }
      if (ONE_ITEM.has(name)) return next(callee.object, [{ any: "" }, ...path])
      if (SAME_ITEMS.has(name) && isItem(step)) return next(callee.object, [{ any: "" }, ...rest])
      if (name === "map" && first && isFunction(first) && isItem(step)) {
        const inner: Scope = { ...scope, rows: new Map(scope.rows) }
        if (typeof step === "string") inner.rows.set(first, Number(step))
        return this.returns(first, null, rest, { ...trail, scope: inner })
      }
    }

    // The project's own functions
    if (callee.type === "Identifier") {
      const target = this.evaluator.evaluate(callee, scope.file, this.env(scope))
      if (target.kind === "function" && isFunction(target.at.node)) {
        const args = node.arguments.map((argument): Given => ({ kind: "node", node: argument as Node, scope }))
        return this.returns(target.at.node, args, path, { ...trail, scope: target.at.file === scope.file ? scope : { file: target.at.file, given: new Map(), rows: new Map() } })
      }
    }
    return lost(this.reason(node, scope))
  }

  /** Everything a function can return. `args` is null when its parameters are already known. */
  private returns(fn: Node, args: Given[] | null, path: Step[], trail: Trail): Traced {
    if (!isFunction(fn)) return lost("It can't be followed")
    const scope: Scope = args ? { ...trail.scope, given: new Map(trail.scope.given).set(fn, args) } : trail.scope
    const next = (to: Node): Traced => this.follow(to, path, { ...trail, scope, depth: trail.depth + 1 })
    if (fn.body.type !== "BlockStatement") return next(fn.body)
    const statements = returnStatements(fn)
    return statements.length ? join(statements.map((statement) => (statement.argument ? next(statement.argument) : nothing()))) : nothing()
  }

  /** Why the evaluator can't know a value, in its words. */
  private reason(node: Node, scope: Scope): string {
    const value = this.evaluator.evaluate(node, scope.file, this.env(scope))
    return value.kind === "unknown" ? value.reason : `It is worked out by \`${oneLine(scope.file.raw(node)).slice(0, 48)}\``
  }
}

// ---------- Helpers ---------- //

/** One source. */
function found(node: Node, trail: Trail, kind: Source["kind"]): Traced {
  return { sources: [{ node, scope: trail.scope, kind, ...(trail.when ? { when: trail.when } : {}), ...(trail.via ? { via: trail.via } : {}) }], missing: false }
}

/** A value that isn't there. */
function nothing(): Traced {
  return { sources: [], missing: true }
}

/** A value from somewhere that can't be seen. */
function lost(reason: string): Traced {
  return { sources: [], lost: reason, missing: false }
}

/** Every source of several possibilities, each place once. */
function join(parts: Traced[]): Traced {
  const sources: Source[] = []
  for (const part of parts) for (const source of part.sources) if (!sources.some((other) => other.node === source.node)) sources.push(source)
  const reason = parts.find((part) => part.lost)?.lost
  return { sources, missing: parts.some((part) => part.missing), ...(reason ? { lost: reason } : {}) }
}

/** Whether a step goes into a list: any item, or a numbered one. */
function isItem(step: Step | undefined): boolean {
  return step !== undefined && (typeof step !== "string" || /^\d+$/.test(step))
}

/** Children that show something: not blank text, not comments. */
function shownChildren(element: t.JSXElement): t.JSXElement["children"] {
  return element.children.filter((child) => !(child.type === "JSXText" && !child.value.trim()) && !(child.type === "JSXExpressionContainer" && child.expression.type === "JSXEmptyExpression"))
}

/** The function component around a place: the outermost function. */
export function outerFunction(source: SourceFile, at: Node): Node | null {
  let outer: Node | null = null
  for (const above of source.ancestors(at)) if (isFunction(above)) outer = above
  return outer
}

/** The nearest function around an element that draws one row of a list. */
function rowFunction(source: SourceFile, at: Node): Node | null {
  for (const above of source.ancestors(at)) if (isFunction(above) && listOf(source, above)) return above
  return null
}

/** Whether what `.map()` gives goes straight on screen, so a row's number there is its number in the list. */
function drawnAsIs(source: SourceFile, fn: Node): boolean {
  const call = source.parent(fn)
  let above = call && source.parent(call)
  while (above?.type === "LogicalExpression" || above?.type === "ConditionalExpression" || above?.type === "TSAsExpression") above = source.parent(above)
  return above?.type === "JSXExpressionContainer"
}

/** The list a function is mapped over, or null when it isn't a `.map()` callback. */
function listOf(source: SourceFile, fn: Node): Node | null {
  const call = source.parent(fn)
  if ((call?.type !== "CallExpression" && call?.type !== "OptionalCallExpression") || !/^(map|flatMap)$/.test(calleeName(call) ?? "") || call.arguments[0] !== fn) return null
  return call.callee.type === "MemberExpression" || call.callee.type === "OptionalMemberExpression" ? call.callee.object : null
}

/** The rows a list component draws with a function, whether the function is written in place or named. */
function rowsOf(source: SourceFile, fn: Node): { list: Node; path: string } | null {
  const holders: Node[] = [fn]
  let above = source.parent(fn)
  if (above?.type === "CallExpression" && calleeName(above) === "useCallback") above = source.parent(above)
  const name = fn.type === "FunctionDeclaration" ? fn.id?.name : above?.type === "VariableDeclarator" && above.id.type === "Identifier" ? above.id.name : undefined
  if (name) holders.push(...source.references(name))
  for (const holder of holders) {
    const container = source.parent(holder)
    const attr = container && source.parent(container)
    if (attr?.type !== "JSXAttribute" || attr.name.type !== "JSXIdentifier") continue
    const rows = ROW_PROPS[attr.name.name]
    const opening = rows && source.parent(attr)
    const data = opening?.type === "JSXOpeningElement" ? opening.attributes.find((other): other is t.JSXAttribute => other.type === "JSXAttribute" && other.name.name === rows?.from) : undefined
    const list = data && attributeValue(data)
    if (rows && list) return { list, path: rows.path }
  }
  return null
}

/** The names destructured beside a `...rest`. */
function takenBeside(bound: Binding & { kind: "param" }): string[] {
  const param = isFunction(bound.fn) ? bound.fn.params[bound.index] : undefined
  const pattern = param?.type === "AssignmentPattern" ? param.left : param
  return pattern?.type === "ObjectPattern" ? pattern.properties.flatMap((property) => keyName(property) ?? []) : []
}

/** The node a component is known by: the whole `memo(…)` or `forwardRef(…)` around its function. */
function definition(source: SourceFile, fn: Node): Node {
  let node = fn
  for (let above = source.parent(node); above?.type === "CallExpression" && /^(memo|forwardRef|observer)$/.test(calleeName(above) ?? ""); above = source.parent(node)) node = above
  return node
}

/** Whether a value counts as true, or null when that isn't known. */
function truth(value: Value): boolean | null {
  return value.kind === "unknown" ? null : value.kind === "scalar" ? Boolean(value.value) : true
}

/** Joins two conditions. */
function both(a: string | undefined, b: string | undefined): string | undefined {
  return a && b ? `${a} && ${b}` : a ?? b
}

/** Source on one line. */
function oneLine(raw: string): string {
  return raw.replace(/\s+/g, " ").trim()
}
