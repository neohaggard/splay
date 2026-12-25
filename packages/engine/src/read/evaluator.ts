import type * as t from "@babel/types"
import { calleeName, isFunction, keyName, memberName, startOf, unwrap, type Node } from "../source/ast.ts"
import type { Binding, SourceFile } from "../source/source-file.ts"
import type { Workspace } from "../source/workspace.ts"

// ---------- Values ---------- //

/** What a function's parameters stand for while its body is being read. */
export type Env = Map<Node, Value[]>

/** A place in source: a node, its file, and the arguments of the functions around it. */
export interface Place { file: SourceFile; node: Node; env: Env }

/**
 * A value worked out from source without running it. `at` is where it is written, which survives copying
 * through objects, arrays, functions and template strings, so a theme colour can be traced to its literal.
 * `slot` is the object property the value was read from, which names it: `primary: palette.blue` has its own slot.
 */
export type Value = { slot?: Place } & (
  | { kind: "scalar"; value: string | number | boolean | null | undefined; at?: Place }
  | { kind: "object"; entries: Map<string, Value>; complete: boolean; at?: Place }
  | { kind: "array"; items: Value[]; at?: Place }
  | { kind: "function"; at: Place }
  | { kind: "native"; call: (args: Value[]) => Value; at?: Place }
  | { kind: "unknown"; reason: string; at?: Place }
)

/** How many steps one evaluation may take before giving up, so odd code can't hang the engine. */
const BUDGET = 60_000

/** Shorthand for a value nobody can know without running the app. */
const unknown = (reason: string, at?: Place): Value => ({ kind: "unknown", reason, ...(at ? { at } : {}) })

/** Wraps a plain value. */
const scalar = (value: string | number | boolean | null | undefined, at?: Place): Value => ({ kind: "scalar", value, ...(at ? { at } : {}) })

/** Calls that hand back their first argument, as far as its shape goes. */
const TRANSPARENT = new Set(["create", "freeze", "useMemo", "memo", "useCallback", "seal", "defineTokens", "createTheme"])

/** What `StyleSheet.absoluteFill` holds. */
const ABSOLUTE_FILL: Value = { kind: "object", complete: true, entries: new Map<string, Value>([["position", scalar("absolute")], ["left", scalar(0)], ["right", scalar(0)], ["top", scalar(0)], ["bottom", scalar(0)]]) }

// ---------- Evaluator ---------- //

/**
 * Reads values out of source: constants, theme objects, config files, simple functions.
 * It never runs the project's code; anything it can't follow is `unknown`, with a reason.
 */
export class Evaluator {
  private readonly workspace: Workspace
  private steps = 0
  /** Names being resolved, to stop at cycles. */
  private readonly active = new Set<Node>()
  /** Values of top-level names already worked out, with the files they were read from. */
  private readonly memo = new Map<Binding, { value: Value; files: Set<string> }>()
  /** Sets being filled with the files the current work reads. */
  private readonly watching: Set<string>[] = []

  /** Reads through `workspace`, so drafts are seen. */
  constructor(workspace: Workspace) {
    this.workspace = workspace
  }

  /** Forgets worked-out values. Call when any file changed. */
  reset(): void {
    this.memo.clear()
  }

  /** Runs `work` and reports every file it read values from, so callers can tell when the result goes out of date. */
  tracking<T>(work: () => T): { result: T; files: Set<string> } {
    const files = new Set<string>()
    this.watching.push(files)
    try {
      return { result: work(), files }
    } finally {
      this.watching.pop()
    }
  }

  /** Notes that a file took part in the current work. */
  private note(file: string): void {
    for (const files of this.watching) files.add(file)
  }

  /** Works out an expression. */
  evaluate(node: Node, file: SourceFile, env: Env = new Map()): Value {
    this.steps = 0
    return this.value(node, { file, node, env })
  }

  /** The value a file exports under `name`. */
  exported(file: string, name: string): Value {
    this.steps = 0
    const source = this.workspace.source(file)
    if (!source) return unknown(`${file} can't be read`)
    return this.exportValue(file, name, { file: source, node: source.ast.program, env: new Map() })
  }

  // ---------- Finding definitions ---------- //

  /** Where an exported name is really defined, through any number of re-exports. */
  exportPlace(file: string, name: string, seen = new Set<string>()): Place | null {
    const key = `${file}\0${name}`
    if (seen.has(key)) return null
    seen.add(key)
    const source = this.workspace.source(file)
    if (!source) return null
    this.note(file)
    const table = source.exports()
    const entry = table.get(name)
    if (entry?.kind === "node") {
      // module.exports = { colors } and export default Button point on at a local name
      const target = unwrap(entry.node)
      const bound = target.type === "Identifier" ? source.lookup(target.name, target) : undefined
      return bound ? this.bindingPlace(bound, source, seen) ?? { file: source, node: entry.node, env: new Map() } : { file: source, node: entry.node, env: new Map() }
    }
    if (entry?.kind === "local") {
      const bound = source.topLevel().get(entry.name)
      return bound ? this.bindingPlace(bound, source, seen) : null
    }
    if (entry?.kind === "from") {
      const next = this.workspace.resolver.resolve(file, entry.source)
      return next && entry.name !== "*" ? this.exportPlace(next, entry.name, seen) : null
    }
    // export * from "./x"
    for (const [star, from] of table) if (star.startsWith("*") && from.kind === "from") {
      const next = this.workspace.resolver.resolve(file, from.source)
      const found = next && this.exportPlace(next, name, seen)
      if (found) return found
    }
    return null
  }

  /** Where a name is defined, following imports. Null for parameters, destructured names and installed packages. */
  bindingPlace(bound: Binding, file: SourceFile, seen = new Set<string>()): Place | null {
    if (bound.kind === "import") {
      const target = this.workspace.resolver.resolve(file.file, bound.source)
      return target && bound.imported !== "*" ? this.exportPlace(target, bound.imported, seen) : null
    }
    if (bound.kind === "var") return bound.init && !bound.path.length ? { file, node: bound.init, env: new Map() } : null
    if (bound.kind === "function" || bound.kind === "other") return { file, node: bound.node, env: new Map() }
    return null
  }

  // ---------- Expressions ---------- //

  /** Works out one node. `place.env` carries the arguments of enclosing calls. */
  value(input: Node, place: Place): Value {
    if (++this.steps > BUDGET) return unknown("It takes too many steps to follow", place)
    const node = unwrap(input)
    const here: Place = { file: place.file, node, env: place.env }
    const sub = (child: Node): Value => this.value(child, here)
    switch (node.type) {
      case "StringLiteral":
      case "NumericLiteral":
      case "BooleanLiteral":
        return scalar(node.value, here)
      case "NullLiteral":
        return scalar(null, here)
      case "TemplateLiteral":
        return this.template(node, here)
      case "UnaryExpression":
        return this.unary(node, here)
      case "BinaryExpression":
        return this.binary(node, here)
      case "ConditionalExpression": {
        const test = sub(node.test)
        const known = truthiness(test)
        if (known !== null) return sub(known ? node.consequent : node.alternate)
        return this.pickTheme(sub(node.alternate), sub(node.consequent), node.test, here) ?? unknown(`It depends on \`${short(here.file.raw(node.test))}\``, here)
      }
      case "LogicalExpression": {
        const left = sub(node.left)
        const known = node.operator === "??" ? (left.kind === "unknown" ? null : left.kind !== "scalar" || (left.value !== null && left.value !== undefined)) : truthiness(left)
        if (known === null) return unknown(`It depends on \`${short(here.file.raw(node.left))}\``, here)
        return node.operator === "&&" ? (known ? sub(node.right) : left) : known ? left : sub(node.right)
      }
      case "ObjectExpression":
        return this.object(node, here)
      case "ArrayExpression": {
        const items: Value[] = []
        for (const element of node.elements) {
          if (!element) items.push(scalar(undefined))
          else if (element.type === "SpreadElement") {
            const spread = sub(element.argument)
            if (spread.kind !== "array") return unknown("It is built from another list", here)
            items.push(...spread.items)
          } else items.push(sub(element))
        }
        return { kind: "array", items, at: here }
      }
      case "Identifier":
        return this.identifier(node, here)
      case "MemberExpression":
      case "OptionalMemberExpression":
        return this.member(node, here)
      case "CallExpression":
      case "OptionalCallExpression":
        return this.call(node, here)
      case "ArrowFunctionExpression":
      case "FunctionExpression":
      case "FunctionDeclaration":
      case "ObjectMethod":
        return { kind: "function", at: here }
      default:
        return unknown("It is worked out while the app runs", here)
    }
  }

  /** The value of a name: a constant, an argument, a parameter's default, or something imported. */
  private identifier(node: t.Identifier, here: Place): Value {
    if (node.name === "undefined") return scalar(undefined, here)
    const bound = here.file.lookup(node.name, node)
    if (!bound) return unknown(`\`${node.name}\` isn't defined in the project`, here)
    return this.bound(bound, here)
  }

  /** The value of a binding seen from a place. */
  bound(bound: Binding, here: Place): Value {
    if (bound.kind === "param") {
      const args = here.env.get(bound.fn)
      const given = args?.[bound.index]
      if (given && !bound.rest) {
        const reached = this.reach(given, bound.path)
        const missing = reached.kind === "scalar" && reached.value === undefined
        if (!missing || !bound.fallback) return reached
        return this.value(bound.fallback, { ...here, node: bound.fallback })
      }
      return unknown(`It comes in through \`${bound.name}\`, set where this component is used`, here)
    }
    if (bound.kind === "var") {
      if (bound.reassigned) return unknown(`\`${bound.name}\` changes while the app runs`, here)
      if (!bound.init) return unknown(`\`${bound.name}\` has no starting value`, here)
      if (this.active.has(bound.node)) return unknown(`\`${bound.name}\` refers to itself`, here)
      const known = this.memo.get(bound)
      if (known) {
        for (const file of known.files) this.note(file)
        return known.value
      }
      const { init, path } = bound
      this.active.add(bound.node)
      try {
        const { result, files } = this.tracking(() => this.reach(this.value(init, { ...here, node: init }), path))
        if (here.file.isTopLevel(bound)) this.memo.set(bound, { value: result, files })
        return result
      } finally {
        this.active.delete(bound.node)
      }
    }
    if (bound.kind === "function") return { kind: "function", at: { ...here, node: bound.node } }
    if (bound.kind === "import") {
      if (bound.imported === "*") {
        const target = this.workspace.resolver.resolve(here.file.file, bound.source)
        return target ? this.namespace(target, here) : unknown(`It comes from the package ${bound.source}`, here)
      }
      const target = this.workspace.resolver.resolve(here.file.file, bound.source)
      if (!target) return unknown(`It comes from the package ${bound.source}`, here)
      if (target.endsWith(".json")) return unknown(`It comes from ${target}`, here)
      // Destructured exports have no single defining node, so go through the binding itself
      return this.exportValue(target, bound.imported, here)
    }
    return unknown(`\`${bound.name}\` can't be read as a value`, here)
  }

  /** The value of an export, including destructured ones. */
  private exportValue(file: string, name: string, here: Place): Value {
    const place = this.exportPlace(file, name)
    if (place) {
      // Go through the name when there is one, so the work is shared
      const above = place.file.parent(place.node)
      const bound = above?.type === "VariableDeclarator" && above.id.type === "Identifier" ? place.file.topLevel().get(above.id.name) : undefined
      if (bound?.kind === "var") return this.bound(bound, { ...place, node: bound.node })
    }
    if (place) {
      if (this.active.has(place.node)) return unknown(`\`${name}\` refers to itself`, here)
      this.active.add(place.node)
      try {
        return this.value(place.node, place)
      } finally {
        this.active.delete(place.node)
      }
    }
    const source = this.workspace.source(file)
    const entry = source?.exports().get(name)
    const bound = entry?.kind === "local" ? source?.topLevel().get(entry.name) : undefined
    return source && bound?.kind === "var" ? this.bound(bound, { file: source, node: bound.node, env: new Map() }) : unknown(`\`${name}\` can't be followed`, here)
  }

  /** Everything a file exports, as one object. */
  private namespace(file: string, here: Place): Value {
    const source = this.workspace.source(file)
    if (!source) return unknown("It can't be read", here)
    const entries = new Map<string, Value>()
    for (const name of source.exports().keys()) if (!name.startsWith("*")) entries.set(name, this.exportValue(file, name, here))
    return { kind: "object", entries, complete: true, at: { file: source, node: source.ast.program, env: new Map() } }
  }

  /** Walks into a value by property names. */
  reach(value: Value, path: string[]): Value {
    let at = value
    for (const key of path) {
      if (at.kind === "object") at = at.entries.get(key) ?? (at.complete ? scalar(undefined) : unknown(`\`${key}\` can't be followed`))
      else if (at.kind === "array") at = /^\d+$/.test(key) ? at.items[Number(key)] ?? scalar(undefined) : key === "length" ? scalar(at.items.length) : unknown(`\`${key}\` can't be followed`)
      else return at.kind === "unknown" ? at : unknown(`\`${key}\` can't be followed`)
    }
    return at
  }

  /** `a.b` and `a[b]`. */
  private member(node: t.MemberExpression | t.OptionalMemberExpression, here: Place): Value {
    const name = memberName(node)
    if (node.object.type === "Identifier" && node.object.name === "StyleSheet" && name?.startsWith("absoluteFill")) return { ...ABSOLUTE_FILL, at: here }
    const base = this.value(node.object, here)
    if (name !== null) return this.reach(base, [name])
    const key = this.value(node.property, here)
    if (key.kind === "scalar") return this.reach(base, [String(key.value)])

    // colors[scheme]: the light half stands for both
    if (base.kind === "object") {
      const light = base.entries.get("light")
      if (light && base.entries.has("dark")) return light
    }
    return unknown(`It depends on \`${short(here.file.raw(node.property))}\``, here)
  }

  /**
   * When a condition only chooses between a light and a dark theme, the light one stands for both.
   * The choice is recognised by the shape: two objects with the same keys, or a test about the colour scheme.
   */
  private pickTheme(second: Value, first: Value, test: Node, here: Place): Value | null {
    if (first.kind !== second.kind || (first.kind !== "object" && first.kind !== "scalar")) return null
    const about = here.file.raw(test)
    if (!/dark|scheme|appearance/i.test(about)) return null
    return /!==?|!\w/.test(about) !== /light/i.test(about) ? first : second
  }

  /** Object literals, spreads included. */
  private object(node: t.ObjectExpression, here: Place): Value {
    const entries = new Map<string, Value>()
    let complete = true
    for (const property of node.properties) {
      if (property.type === "SpreadElement") {
        const spread = this.value(property.argument, here)
        if (spread.kind === "object") {
          for (const [name, value] of spread.entries) entries.set(name, value)
          complete &&= spread.complete
        } else if (spread.kind !== "scalar") complete = false
        continue
      }
      const computed = property.computed ? this.value(property.key, here) : null
      const name = keyName(property) ?? (computed?.kind === "scalar" ? String(computed.value) : null)
      if (name === null) complete = false
      else entries.set(name, { ...(property.type === "ObjectMethod" ? { kind: "function" as const, at: { ...here, node: property } } : this.value(property.value, here)), slot: { ...here, node: property } })
    }
    return { kind: "object", entries, complete, at: here }
  }

  /** Template strings. With a single known part, the result still points at where that part is written. */
  private template(node: t.TemplateLiteral, here: Place): Value {
    let text = node.quasis[0]?.value.cooked ?? ""
    let origin: Place | undefined = node.expressions.length ? undefined : here
    for (const [index, expression] of node.expressions.entries()) {
      const part = this.value(expression, here)
      if (part.kind !== "scalar") return part.kind === "unknown" ? part : unknown("It is put together from several parts", here)
      text += String(part.value) + (node.quasis[index + 1]?.value.cooked ?? "")
      origin = node.expressions.length === 1 ? part.at : undefined
    }
    return scalar(text, origin ?? here)
  }

  /** `-x`, `!x`, `typeof x`. */
  private unary(node: t.UnaryExpression, here: Place): Value {
    const value = this.value(node.argument, here)
    if (node.operator === "!") {
      const known = truthiness(value)
      return known === null ? unknown(`It depends on \`${short(here.file.raw(node.argument))}\``, here) : scalar(!known, here)
    }
    if (value.kind !== "scalar" || typeof value.value !== "number") return value.kind === "unknown" ? value : unknown("It is worked out while the app runs", here)
    return node.operator === "-" ? scalar(-value.value, here) : node.operator === "+" ? scalar(value.value, here) : unknown("It is worked out while the app runs", here)
  }

  /** Arithmetic, joining strings, and comparisons of known values. */
  private binary(node: t.BinaryExpression, here: Place): Value {
    const left = this.value(node.left, here)
    const right = this.value(node.right, here)
    if (left.kind !== "scalar") return left.kind === "unknown" ? left : unknown("It is worked out while the app runs", here)
    if (right.kind !== "scalar") return right.kind === "unknown" ? right : unknown("It is worked out while the app runs", here)
    const a = left.value
    const b = right.value
    if (node.operator === "===" || node.operator === "==") return scalar(a === b, here)
    if (node.operator === "!==" || node.operator === "!=") return scalar(a !== b, here)
    if (node.operator === "+" && (typeof a === "string" || typeof b === "string")) return scalar(`${a}${b}`, here)
    if (typeof a !== "number" || typeof b !== "number") return unknown("It is worked out while the app runs", here)
    switch (node.operator) {
      case "+": return scalar(a + b, here)
      case "-": return scalar(a - b, here)
      case "*": return scalar(a * b, here)
      case "/": return scalar(a / b, here)
      case "%": return scalar(a % b, here)
      case "**": return scalar(a ** b, here)
      case ">": return scalar(a > b, here)
      case "<": return scalar(a < b, here)
      case ">=": return scalar(a >= b, here)
      case "<=": return scalar(a <= b, here)
      default: return unknown("It is worked out while the app runs", here)
    }
  }

  // ---------- Calls ---------- //

  /** Calls to known helpers, and to the project's own functions when they simply return something. */
  private call(node: t.CallExpression | t.OptionalCallExpression, here: Place): Value {
    const name = calleeName(node)
    const first = node.arguments[0]
    if (node.callee.type === "Identifier" && node.callee.name === "require" && first?.type === "StringLiteral") return this.required(first.value, here)
    if (node.callee.type === "MemberExpression" || node.callee.type === "OptionalMemberExpression") {
      const known = this.method(node, node.callee, name, here)
      if (known) return known
    }

    // The project's own function, before guessing from its name
    const callee = node.callee.type === "V8IntrinsicIdentifier" ? null : this.value(node.callee, here)
    const args = node.arguments.map((argument) => (argument.type === "SpreadElement" ? unknown("It is spread from a list", here) : this.value(argument, here)))
    if (callee?.kind === "function") return this.invoke(callee, args, here)
    if (callee?.kind === "native") return callee.call(args)

    if (name && TRANSPARENT.has(name) && args[0]) {
      const only = args[0]
      return only.kind === "function" && name === "useMemo" ? this.invoke(only, [], here) : only
    }
    if (name === "useContext" || name === "use") {
      // A default is only a fair stand-in for a theme; other contexts hold live data
      return args[0]?.kind === "object" && /theme|colou?r|palette|token/i.test(here.file.raw(node)) ? args[0] : unknown("It comes from a context", here)
    }
    if (name === "createContext") return args[0]?.kind === "object" ? args[0] : unknown("It comes from a context", here)
    return unknown(`It is worked out by \`${short(here.file.raw(node.callee))}\` while the app runs`, here)
  }

  /** `Object.entries(x)`, `list.map(f)`, `Platform.select({...})` and friends. Null when it isn't one of them. */
  private method(node: t.CallExpression | t.OptionalCallExpression, callee: t.MemberExpression | t.OptionalMemberExpression, name: string | null, here: Place): Value | null {
    const argument = (index: number): Value => {
      const at = node.arguments[index]
      return at && at.type !== "SpreadElement" ? this.value(at, here) : unknown("It is missing", here)
    }
    const owner = callee.object.type === "Identifier" && !here.file.lookup(callee.object.name, callee) ? callee.object.name : null
    if (owner === "Object") {
      const target = argument(0)
      if (name === "fromEntries" && target.kind === "array") {
        const entries = new Map<string, Value>()
        for (const pair of target.items) {
          const key = this.reach(pair, ["0"])
          if (key.kind !== "scalar") return unknown("It is built from a list", here)
          entries.set(String(key.value), this.reach(pair, ["1"]))
        }
        return { kind: "object", entries, complete: true, at: here }
      }
      if (name === "assign") {
        const parts = node.arguments.map((_, index) => argument(index))
        const entries = new Map<string, Value>()
        for (const part of parts) if (part.kind === "object") for (const [key, value] of part.entries) entries.set(key, value)
        return { kind: "object", entries, complete: parts.every((part) => part.kind === "object" && part.complete), at: here }
      }
      if (target.kind === "object") {
        if (name === "keys") return { kind: "array", items: [...target.entries.keys()].map((key) => scalar(key)), at: here }
        if (name === "values") return { kind: "array", items: [...target.entries.values()], at: here }
        if (name === "entries") return { kind: "array", items: [...target.entries].map(([key, value]) => ({ kind: "array" as const, items: [scalar(key), value] })), at: here }
      }
      return null
    }
    if (owner === "String" || owner === "Number") return null
    if (name === "select" && /Platform$/.test(here.file.raw(callee.object))) return unknown("It is different on each platform", here)
    if (name === "map" || name === "filter" || name === "slice") {
      const list = this.value(callee.object, here)
      if (list.kind !== "array") return null
      if (name === "slice") {
        const [from, to] = [argument(0), argument(1)]
        return from.kind === "scalar" && typeof from.value === "number" ? { kind: "array", items: list.items.slice(from.value, to.kind === "scalar" && typeof to.value === "number" ? to.value : undefined), at: here } : null
      }
      const fn = argument(0)
      if (fn.kind !== "function" || name === "filter") return null
      return { kind: "array", items: list.items.slice(0, 400).map((item, index) => this.invoke(fn, [item, scalar(index)], here)), at: here }
    }
    return null
  }

  /** What a function returns for the given arguments, when it has one way out. */
  invoke(fn: Value & { kind: "function" }, args: Value[], here: Place): Value {
    const returned = this.returned(fn.at, args)
    if (!returned) return unknown(`It is worked out by \`${short(here.file.raw(here.node))}\` while the app runs`, here)
    if (this.active.has(fn.at.node)) return unknown("It refers to itself", here)
    this.active.add(fn.at.node)
    try {
      return this.value(returned.node, returned)
    } finally {
      this.active.delete(fn.at.node)
    }
  }

  /** The one expression a function returns, or null when there are several or none. */
  returned(place: Place, args: Value[]): Place | null {
    const fn = place.node
    if (!isFunction(fn)) return null
    const env: Env = new Map(place.env).set(fn, args)
    if (fn.body.type !== "BlockStatement") return { file: place.file, node: fn.body, env }
    const returns = returnStatements(fn)
    const only = returns.length === 1 ? returns[0] : undefined
    return only?.argument && fn.body.body.includes(only) ? { file: place.file, node: only.argument, env } : null
  }

  /** `require("./tokens")`, used by config files. */
  private required(source: string, here: Place): Value {
    const target = this.workspace.resolver.resolve(here.file.file, source)
    const file = target ? this.workspace.source(target) : null
    if (!target || !file) return unknown(`It comes from ${source}`, here)
    this.note(target)
    const whole = file.exports().get("default")
    return whole?.kind === "node" ? this.value(whole.node, { file, node: whole.node, env: new Map() }) : this.namespace(target, here)
  }
}

// ---------- Helpers ---------- //

/** A function's own return statements, not those of functions inside it. */
export function returnStatements(fn: Node): t.ReturnStatement[] {
  const found: t.ReturnStatement[] = []
  const visit = (node: Node): void => {
    if (node.type === "ReturnStatement") found.push(node)
    for (const key of ["body", "consequent", "alternate", "block", "finalizer", "handler", "cases"]) {
      const inner = (node as unknown as Record<string, unknown>)[key]
      for (const child of Array.isArray(inner) ? inner : [inner]) if (child && typeof (child as Node).type === "string" && !isFunction(child as Node) && /Statement|SwitchCase|CatchClause/.test((child as Node).type)) visit(child as Node)
    }
  }
  if (isFunction(fn)) visit(fn.body)
  return found.sort((a, b) => startOf(a) - startOf(b))
}

/** Whether a value is truthy, or null when that isn't known. */
function truthiness(value: Value): boolean | null {
  if (value.kind === "unknown") return null
  return value.kind === "scalar" ? Boolean(value.value) : true
}

/** One line of source, short enough for a sentence. */
export function short(raw: string, limit = 48): string {
  const line = raw.replace(/\s+/g, " ").trim()
  // By character, so an emoji is never cut in half
  const characters = [...line]
  return characters.length > limit ? `${characters.slice(0, limit - 1).join("").trimEnd()}…` : line
}
