import type * as t from "@babel/types"
import type { ElementInfo, ElementRef, Origin, StyleEntry, StyleOrigin, StyleValue, Through } from "@splay/protocol"
import { attribute, attributeValue, calleeName, endOf, isFunction, keyName, memberName, startOf, unwrap, walk, type Node } from "../source/ast.ts"
import type { SourceFile } from "../source/source-file.ts"
import type { Workspace } from "../source/workspace.ts"
import type { ParsedClass, TailwindClasses } from "../tailwind/classes.ts"
import { returnStatements, short, type Env, type Evaluator, type Place, type Value } from "./evaluator.ts"
import type { TokenDef, TokenTable } from "./tokens.ts"
import type { Source } from "./tracer.ts"

// ---------- Layers ---------- //

/** One source of an element's look, in the order they are applied. Later layers win. */
export interface Layer {
  /** `object`: style objects. `classes`: a piece of class text. `opaque`: something that can't be read. */
  kind: "object" | "classes" | "opaque"
  /** The attribute it comes through. */
  attribute: "style" | "className"
  place: Place
  /** The condition it needs, as written: `selected`, `!open`, `size === "lg"`. */
  when?: string
  /** The name it is shared under, e.g. `styles.card`. Absent when it is written on the element itself. */
  sheet?: string
  /** The expression inside the element's attribute that brings it in. */
  use: Node
  /** The part of `when` that is written in the attribute itself, as opposed to inside what it points at. */
  useWhen?: string
  /** Driven by an animation, so its values change on their own. */
  animated?: boolean
  /** Why an opaque layer can't be read. */
  reason?: string
  /** For opaque layers: comes from whoever renders this component. */
  passedIn?: boolean
}

/** Where a value is written, for changing it. */
export type Site =
  | { kind: "property"; place: Place; object?: t.ObjectExpression; property?: t.ObjectProperty; value: Node }
  /** The value arrives through `...other`; changing it means adding the property after the spread. */
  | { kind: "spread"; place: Place; object: t.ObjectExpression; spread: t.SpreadElement }
  | { kind: "class"; place: Place; start: number; end: number; parsed: ParsedClass }
  /** Set by something with no source in the project, such as `StyleSheet.absoluteFill`. Only an override can change it. */
  | { kind: "fixed" }

/** One style an element ends up with, and everything needed to change it. */
export interface StyleDecl {
  prop: string
  value: StyleValue
  raw: string
  origin: StyleOrigin
  when?: string
  token?: TokenDef
  editable: boolean
  reason?: string
  layer: Layer
  site: Site
  /** Identifies the declaration across elements that share it. */
  key: string
  /** The variable the value sits in, when the style only names it: `ground` in `{ backgroundColor: ground }`. */
  via?: string
  /** The element that draws this component, when the style is passed in from there. Changes are made on it. */
  owner?: Above
  /** Where the value is written, when following it led away from the element. */
  source?: Source
  from?: Origin
}

/** The element a component is drawn by, and what that one was drawn through in turn. */
export interface Above {
  file: SourceFile
  element: t.JSXElement
  ref: ElementRef
  /** Which of its attributes are passed on. */
  attributes: ("style" | "className")[]
  through?: Through
}

/** Everything known about how one element is styled. */
export interface ElementStyle {
  layers: Layer[]
  decls: StyleDecl[]
  styling: ElementInfo["styling"]
  /** Plain sentences about parts of the look that can't be seen from here. */
  notes: string[]
}

/** What the reader is in the middle of. */
interface Context {
  attribute: "style" | "className"
  place: Place
  when?: string
  sheet?: string
  /** Set once reading has left the element's own attribute. */
  use?: Node
  useWhen?: string
  depth: number
}

/** Helpers that join class names. */
const JOINERS = new Set(["cn", "clsx", "cx", "twMerge", "twJoin", "classNames", "classnames", "tw", "cnMerge", "mergeClasses"])

// ---------- Reader ---------- //

/** Works out how elements are styled, through every form people write styles in. */
export class StyleReader {
  private readonly workspace: Workspace
  private readonly evaluator: Evaluator
  private readonly tokens: TokenTable
  private readonly classes: TailwindClasses | null

  /** `classes` is null in projects without Tailwind. */
  constructor(workspace: Workspace, evaluator: Evaluator, tokens: TokenTable, classes: TailwindClasses | null) {
    this.workspace = workspace
    this.evaluator = evaluator
    this.tokens = tokens
    this.classes = classes
  }

  /** Reads one element. `passed` can supply the styles of a layer that comes in from outside. */
  read(file: SourceFile, element: t.JSXElement, passed?: (layer: Layer) => StyleDecl[] | null): ElementStyle {
    const layers = this.layers(file, element)
    const decls: StyleDecl[] = []
    for (const layer of layers) for (const decl of passed?.(layer) ?? this.declsOf(layer)) place(decls, decl)
    return { layers, decls, styling: this.stylingOf(element, layers), notes: this.notesOf(layers) }
  }

  /** The layers of an element: classes first, since `style` wins over them. */
  layers(file: SourceFile, element: t.JSXElement): Layer[] {
    const layers: Layer[] = []
    for (const name of ["className", "style"] as const) {
      const attr = attribute(element, name)
      const value = attr && attributeValue(attr)
      if (!value) continue
      const context: Context = { attribute: name, place: { file, node: value, env: new Map() }, depth: 0 }
      if (name === "className") this.classLayers(value, context, layers)
      else this.styleLayers(value, context, layers)
    }

    // {...rest} can carry styles too, unless they are taken out by name first
    for (const attr of element.openingElement.attributes) if (attr.type === "JSXSpreadAttribute" && !this.spreadIsPlain(file, attr)) {
      layers.push({ kind: "opaque", attribute: "style", place: { file, node: attr.argument, env: new Map() }, use: attr.argument, reason: `More props come in through \`${short(file.raw(attr))}\``, passedIn: true })
    }
    return layers
  }

  /** How the element is styled today. */
  private stylingOf(element: t.JSXElement, layers: Layer[]): ElementInfo["styling"] {
    if (attribute(element, "className")) return "class"
    if (layers.some((layer) => layer.kind === "object" && layer.sheet)) return "sheet"
    return attribute(element, "style") ? "inline" : "none"
  }

  /** Sentences about what can't be read. */
  private notesOf(layers: Layer[]): string[] {
    const notes = new Set<string>()
    for (const layer of layers) if (layer.kind === "opaque" && layer.reason) notes.add(`${layer.reason}.`)
    return [...notes]
  }

  /** True when `{...rest}` can't hold `style` or `className`, because they were destructured beside it. */
  private spreadIsPlain(file: SourceFile, attr: t.JSXSpreadAttribute): boolean {
    if (attr.argument.type !== "Identifier") return false
    const bound = file.lookup(attr.argument.name, attr)
    if (bound?.kind !== "param" || !bound.rest) return false
    const param = isFunction(bound.fn) ? bound.fn.params[bound.index] : undefined
    const pattern = param?.type === "AssignmentPattern" ? param.left : param
    const taken = pattern?.type === "ObjectPattern" ? pattern.properties.map((property) => keyName(property)) : []
    return taken.includes("style") && (taken.includes("className") || !this.classes)
  }

  // ---------- Style objects ---------- //

  /** Follows a `style` expression down to the objects it is made of. */
  private styleLayers(input: Node, context: Context, out: Layer[]): void {
    const node = unwrap(input)
    const here = { ...context, place: { ...context.place, node } }
    const use = context.use ?? node
    if (context.depth > 12) return
    const deeper = (child: Node, more: Partial<Context> = {}): void => this.styleLayers(child, { ...here, ...more, depth: context.depth + 1 }, out)
    if (this.followBranches(node, here, (child, when) => deeper(child, { when })) || isNothing(node)) return

    switch (node.type) {
      case "ObjectExpression":
        out.push(this.layer("object", here, use))
        return
      case "ArrayExpression":
        for (const element of node.elements) if (element) deeper(element.type === "SpreadElement" ? element.argument : element)
        return
      case "ArrowFunctionExpression":
      case "FunctionExpression":
        // style={({ pressed }) => …}
        this.followReturns({ ...here.place, node }, [], here, (place, when) => this.styleLayers(place.node, { ...here, place, when: both(here.when, when), depth: context.depth + 1 }, out))
        return
      case "CallExpression":
      case "OptionalCallExpression":
        this.styleCall(node, here, use, out)
        return
      case "Identifier":
      case "MemberExpression":
      case "OptionalMemberExpression":
        this.reference(node, here, use, out, (child, next) => this.styleLayers(child, next, out))
        return
      default:
        out.push(this.opaque(here, use, "Part of this is worked out while the app runs"))
    }
  }

  /** `StyleSheet.flatten`, `useAnimatedStyle`, and the project's own style functions. */
  private styleCall(node: t.CallExpression | t.OptionalCallExpression, here: Context, use: Node, out: Layer[]): void {
    const name = calleeName(node)
    const next = (place: Place, more: Partial<Context> = {}): void => this.styleLayers(place.node, { ...here, ...leaving(here, use), place, depth: here.depth + 1, ...more }, out)
    if (name === "flatten" || name === "compose") {
      for (const argument of node.arguments) if (argument.type !== "SpreadElement") this.styleLayers(argument, { ...here, place: { ...here.place, node: argument }, depth: here.depth + 1 }, out)
      return
    }
    const first = node.arguments[0]
    if (name === "useAnimatedStyle" || name === "useAnimatedProps") {
      const place = first && isFunction(first) ? this.evaluator.returned({ ...here.place, node: first }, []) : null
      const body = place && unwrap(place.node)
      if (place && body?.type === "ObjectExpression") out.push({ ...this.layer("object", { ...here, place: { ...place, node: body } }, use), animated: true })
      else out.push(this.opaque(here, use, "Part of this is animated"))
      return
    }
    if (name === "useMemo" && first && isFunction(first)) {
      this.followReturns({ ...here.place, node: first }, [], here, (place, when) => next(place, { when: both(here.when, when) }))
      return
    }
    const callee = node.callee.type === "V8IntrinsicIdentifier" ? null : this.evaluator.evaluate(node.callee, here.place.file, here.place.env)
    if (callee?.kind === "function") {
      const args = node.arguments.map((argument) => (argument.type === "SpreadElement" ? ({ kind: "unknown", reason: "It is spread from a list" } as const) : this.evaluator.evaluate(argument, here.place.file, here.place.env)))
      const sheet = `${short(here.place.file.raw(node.callee))}()`
      if (this.followReturns(callee.at, args, here, (place, when) => next(place, { sheet, when: both(here.when, when) }))) return
    }
    out.push(this.opaque(here, use, `Part of this is worked out by \`${short(here.place.file.raw(node.callee))}\``))
  }

  // ---------- Class names ---------- //

  /** Follows a `className` expression down to its pieces of class text. */
  private classLayers(input: Node, context: Context, out: Layer[]): void {
    const node = unwrap(input)
    const here = { ...context, place: { ...context.place, node } }
    const use = context.use ?? node
    if (context.depth > 12) return
    const deeper = (child: Node, more: Partial<Context> = {}): void => this.classLayers(child, { ...here, ...more, depth: context.depth + 1 }, out)
    if (this.followBranches(node, here, (child, when) => deeper(child, { when })) || isNothing(node)) return

    switch (node.type) {
      case "StringLiteral":
        out.push(this.layer("classes", here, use))
        return
      case "TemplateLiteral":
        // `base ${extra} more`: text and expressions in order
        for (const [index, quasi] of node.quasis.entries()) {
          if (quasi.value.raw.trim()) out.push({ ...this.layer("classes", { ...here, place: { ...here.place, node: quasi } }, use) })
          const expression = node.expressions[index]
          if (!expression) continue
          const glued = /\S$/.test(quasi.value.raw) || /^\S/.test(node.quasis[index + 1]?.value.raw ?? "")
          if (glued) out.push(this.opaque({ ...here, place: { ...here.place, node: expression } }, use, `A class is put together from \`${short(here.place.file.raw(expression))}\``))
          else deeper(expression)
        }
        return
      case "ArrayExpression":
        for (const element of node.elements) if (element && element.type !== "SpreadElement") deeper(element)
        return
      case "ObjectExpression":
        // clsx({ "bg-ink": active })
        for (const property of node.properties) if (property.type === "ObjectProperty" && property.key.type === "StringLiteral") out.push(this.layer("classes", { ...here, place: { ...here.place, node: property.key }, when: both(here.when, here.place.file.raw(property.value)) }, use))
        return
      case "CallExpression":
      case "OptionalCallExpression":
        this.classCall(node, here, use, out)
        return
      case "Identifier":
      case "MemberExpression":
      case "OptionalMemberExpression":
        this.reference(node, here, use, out, (child, next) => this.classLayers(child, next, out))
        return
      default:
        out.push(this.opaque(here, use, "Some of its classes are worked out while the app runs"))
    }
  }

  /** `cn(…)`, `[…].join(" ")`, and components made with `tv` or `cva`. */
  private classCall(node: t.CallExpression | t.OptionalCallExpression, here: Context, use: Node, out: Layer[]): void {
    const name = calleeName(node)
    const deeper = (child: Node, more: Partial<Context> = {}): void => this.classLayers(child, { ...here, depth: here.depth + 1, ...more }, out)
    if (this.joinsClasses(node, here.place.file)) {
      for (const argument of node.arguments) if (argument.type !== "SpreadElement") deeper(argument)
      return
    }
    // ["a", b && "c"].filter(Boolean).join(" ")
    if ((name === "join" || name === "filter") && node.callee.type === "MemberExpression") return deeper(node.callee.object)

    // const card = tv({ base, variants }); className={card({ size: "lg" })}
    const recipe = this.recipe(node, here.place)
    if (recipe) return this.recipeLayers(recipe, node, { ...here, ...leaving(here, use), sheet: short(here.place.file.raw(node.callee)) }, out)

    const callee = node.callee.type === "V8IntrinsicIdentifier" ? null : this.evaluator.evaluate(node.callee, here.place.file, here.place.env)
    if (callee?.kind === "function") {
      const args = node.arguments.map((argument) => (argument.type === "SpreadElement" ? ({ kind: "unknown", reason: "It is spread from a list" } as const) : this.evaluator.evaluate(argument, here.place.file, here.place.env)))
      const sheet = `${short(here.place.file.raw(node.callee))}()`
      if (this.followReturns(callee.at, args, here, (place, when) => this.classLayers(place.node, { ...here, ...leaving(here, use), sheet, place, when: both(here.when, when), depth: here.depth + 1 }, out))) return
    }
    out.push(this.opaque(here, use, `Some of its classes are worked out by \`${short(here.place.file.raw(node.callee))}\``))
  }

  /** True for `cn` and its relatives, including the project's own under another name. */
  joinsClasses(node: Node, file: SourceFile): boolean {
    const name = calleeName(node)
    if (!name || (node.type !== "CallExpression" && node.type !== "OptionalCallExpression") || node.callee.type !== "Identifier") return false
    return JOINERS.has(name) || this.mergesClasses(name, file) !== null
  }

  /** Whether a class helper drops earlier classes that later ones replace. Null when it isn't a class helper. */
  mergesClasses(name: string, file: SourceFile): boolean | null {
    if (name === "twMerge") return true
    const bound = file.topLevel().get(name)
    const place = bound && this.evaluator.bindingPlace(bound, file)
    if (!place || !isFunction(place.node)) return JOINERS.has(name) ? false : null
    const called = new Set<string>()
    walk(place.node, (inner) => {
      const callee = calleeName(inner)
      if (callee) called.add(callee)
    })
    if ([...called].some((callee) => /twMerge|extendTailwindMerge/.test(callee))) return true
    return called.has("clsx") || called.has("twJoin") || called.has("classNames") ? false : JOINERS.has(name) ? false : null
  }

  /** The `tv({…})` or `cva("…", {…})` call behind a class function. */
  private recipe(node: t.CallExpression | t.OptionalCallExpression, place: Place): { place: Place; call: t.CallExpression } | null {
    if (node.callee.type !== "Identifier") return null
    const bound = place.file.lookup(node.callee.name, node)
    const found = bound && this.evaluator.bindingPlace(bound, place.file)
    const call = found && unwrap(found.node)
    return found && call?.type === "CallExpression" && /^(tv|cva)$/.test(calleeName(call) ?? "") ? { place: found, call } : null
  }

  /** Base classes of a recipe, then each variant under its condition. */
  private recipeLayers(recipe: { place: Place; call: t.CallExpression }, use: t.CallExpression | t.OptionalCallExpression, here: Context, out: Layer[]): void {
    const [first, second] = recipe.call.arguments
    const { place } = recipe
    const config = calleeName(recipe.call) === "tv" ? first : second
    const at = (node: Node, when?: string): void => this.classLayers(node, { ...here, place: { ...place, node }, when: both(here.when, when), depth: here.depth + 1 }, out)
    if (calleeName(recipe.call) === "cva" && first) at(first)
    if (config?.type !== "ObjectExpression") return
    const property = (object: t.ObjectExpression, name: string): Node | undefined => object.properties.find((candidate): candidate is t.ObjectProperty => candidate.type === "ObjectProperty" && keyName(candidate) === name)?.value
    const base = property(config, "base")
    if (base) at(base)

    // The choice made here, or the default, applies always; others stay conditional
    const chosen = use.arguments[0]?.type === "ObjectExpression" ? use.arguments[0] : null
    const defaults = property(config, "defaultVariants")
    const variants = property(config, "variants")
    if (variants?.type === "ObjectExpression") for (const variant of variants.properties) {
      const name = keyName(variant)
      if (!name || variant.type !== "ObjectProperty" || variant.value.type !== "ObjectExpression") continue
      const given = chosen && property(chosen, name)
      const fallback = defaults?.type === "ObjectExpression" ? property(defaults, name) : undefined
      const picked = given ? this.evaluator.evaluate(given, here.place.file, here.place.env) : fallback ? this.evaluator.evaluate(fallback, place.file) : null
      for (const option of variant.value.properties) {
        const key = keyName(option)
        if (key === null || option.type !== "ObjectProperty") continue
        if (picked?.kind === "scalar") {
          if (String(picked.value) === key) at(option.value)
        } else if (given) at(option.value, `${name} === ${JSON.stringify(key)}`)
      }
    }
  }

  // ---------- Shared steps ---------- //

  /** Follows a name or a member to what it stands for. Lookups like `SIZES[size]` give every option, each under its condition. */
  private reference(node: t.Identifier | t.MemberExpression | t.OptionalMemberExpression, here: Context, use: Node, out: Layer[], next: (node: Node, context: Context) => void): void {
    const { file, env } = here.place
    const raw = short(file.raw(node))
    const go = (place: Place, sheet: string, when?: string): void => next(place.node, { ...here, place, ...leaving(here, use), sheet, when: both(here.when, when), depth: here.depth + 1 })

    // A plain name: a local or imported constant, kept unevaluated so conditions inside it survive
    if (node.type === "Identifier") {
      const bound = file.lookup(node.name, node)
      if (bound?.kind === "param") {
        const given = env.get(bound.fn)?.[bound.index]
        const value = given && this.evaluator.reach(given, bound.path)
        const written = value && writtenAt(value)
        if (written) return go(written, raw)
        out.push({ ...this.opaque(here, use, `More styling comes in through \`${node.name}\`, set by whoever uses this component`), passedIn: true })
        return
      }
      const place = bound && !(bound.kind === "var" && bound.reassigned) ? this.evaluator.bindingPlace(bound, file) : null
      if (place && !isFunction(place.node)) return go({ ...place, env: bound?.kind === "import" ? new Map() : env }, raw)
    }

    const value = this.evaluator.evaluate(node, file, env)
    const written = writtenAt(value)
    if (written) return go(written, raw)
    if (value.kind === "object" && value.at) {
      out.push(this.layer("object", { ...here, place: value.at, sheet: raw }, use))
      return
    }

    // SIZES[size], styles[`tone_${tone}`]
    if (node.type !== "Identifier" && memberName(node) === null) {
      const table = this.evaluator.evaluate(node.object, file, env)
      const property = unwrap(node.property)
      const options = table.kind === "object" ? [...table.entries].filter(([key]) => fitsTemplate(key, property)) : []
      const question = file.raw(node.property)
      for (const [key, option] of options) {
        const at = writtenAt(option)
        if (at) go(at, `${short(file.raw(node.object))}.${key}`, `${question} === ${JSON.stringify(key)}`)
      }
      if (options.length) return
    }
    const props = value.kind === "unknown" && /^(props|rest)$/.test(raw.split(".")[0] ?? "")
    out.push({ ...this.opaque(here, use, props ? `More styling comes in through \`${raw}\`, set by whoever uses this component` : `Part of this comes from \`${raw}\`, which can't be followed from here`), ...(props ? { passedIn: true } : {}) })
  }

  /** Handles `a ? b : c`, `a && b`, `a ?? b` for both kinds of styling. True when it did. */
  private followBranches(node: Node, here: Context, visit: (child: Node, when: string | undefined) => void): boolean {
    const { file, env } = here.place
    if (node.type === "ConditionalExpression") {
      const test = this.evaluator.evaluate(node.test, file, env)
      const known = test.kind === "scalar" ? Boolean(test.value) : null
      const condition = oneLine(file.raw(node.test))
      if (known !== false) visit(node.consequent, known ? here.when : both(here.when, condition))
      if (known !== true) visit(node.alternate, known === false ? here.when : both(here.when, negate(condition)))
      return true
    }
    if (node.type !== "LogicalExpression") return false
    const condition = oneLine(file.raw(node.left))
    if (node.operator === "&&") visit(node.right, both(here.when, condition))
    else {
      visit(node.left, here.when)
      visit(node.right, isNothing(unwrap(node.right)) ? here.when : both(here.when, negate(condition)))
    }
    return true
  }

  /** Visits each thing a function can return, with the condition it takes. False when there is nothing to visit. */
  private followReturns(fn: Place, args: Value[], here: Context, visit: (place: Place, when?: string) => void): boolean {
    if (!isFunction(fn.node)) return false
    const env: Env = new Map(fn.env).set(fn.node, args)
    if (fn.node.body.type !== "BlockStatement") {
      visit({ file: fn.file, node: fn.node.body, env })
      return true
    }
    const returns = returnStatements(fn.node).filter((statement) => statement.argument)
    const seen: string[] = []
    for (const statement of returns) {
      const tests: string[] = []
      for (const above of fn.file.ancestors(statement)) {
        if (above === fn.node) break
        if (above.type === "IfStatement") tests.unshift(startOf(statement) >= startOf(above.consequent) && endOf(statement) <= endOf(above.consequent) ? oneLine(fn.file.raw(above.test)) : negate(oneLine(fn.file.raw(above.test))))
      }
      const when = tests.length ? tests.join(" && ") : seen.length ? seen.map(negate).join(" && ") : undefined
      if (tests.length) seen.push(tests.join(" && "))
      visit({ file: fn.file, node: statement.argument as Node, env }, when)
    }
    return returns.length > 0 && here.depth < 12
  }

  /** Builds a readable layer. */
  private layer(kind: "object" | "classes", here: Context, use: Node): Layer {
    const useWhen = here.use ? here.useWhen : here.when
    return { kind, attribute: here.attribute, place: here.place, use, ...(here.when ? { when: here.when } : {}), ...(useWhen ? { useWhen } : {}), ...(here.sheet ? { sheet: here.sheet } : {}) }
  }

  /** Builds a layer that can't be read. */
  private opaque(here: Context, use: Node, reason: string): Layer {
    return { kind: "opaque", attribute: here.attribute, place: here.place, use, reason, ...(here.when ? { when: here.when } : {}), ...(here.sheet ? { sheet: here.sheet } : {}) }
  }

  // ---------- Declarations ---------- //

  /** Every style a layer sets. */
  private declsOf(layer: Layer): StyleDecl[] {
    if (layer.kind === "classes") return this.classDecls(layer)
    if (layer.kind === "opaque") return []
    return layer.place.node.type === "ObjectExpression" ? this.objectDecls(layer, layer.place, layer.place.node, layer.when) : this.fixedDecls(layer)
  }

  /** The styles in an object literal, following spreads and conditional values. */
  private objectDecls(layer: Layer, place: Place, object: t.ObjectExpression, when: string | undefined): StyleDecl[] {
    const decls: StyleDecl[] = []
    const origin: StyleOrigin = layer.sheet ? "sheet" : "inline"
    for (const property of object.properties) {
      if (property.type === "SpreadElement") {
        for (const decl of this.spreadDecls(layer, place, object, property, when)) decls.push(decl)
        continue
      }
      const prop = keyName(property)
      if (!prop || property.type !== "ObjectProperty") continue

      // Each branch of `active ? a : b` is its own value, editable where it is written
      const visit = (node: Node, condition: string | undefined): void => {
        const context: Context = { attribute: "style", place, depth: 0, ...(condition ? { when: condition } : {}) }
        if (!this.isThemeChoice(node, place) && this.followBranches(unwrap(node), context, visit)) return
        const read = this.valueOf(prop, node, place, layer)
        if (!read) return
        // `const ground = active ? a : b` further up: the choices are written there
        const choices = read.editable || via || layer.animated ? null : this.choices(node, place)
        if (choices) {
          via = short(place.file.raw(node))
          for (const choice of choices) visit(choice.node, both(condition, choice.when))
          via = undefined
          return
        }
        const site: Site = { kind: "property", place, object, property, value: node }
        decls.push({ prop, ...read, raw: oneLine(place.file.raw(node)), origin, layer, site, key: `${place.file.file}:${startOf(node)}`, ...(condition ? { when: condition } : {}), ...(via ? { via } : {}) })
      }
      let via: string | undefined
      visit(property.value, when)
    }
    return decls
  }

  /**
   * The options behind a name in the same file: the branches of `const ground = active ? a : b`, or each entry of
   * `const { ground } = looks[variant]`. Null when there is no choice, or the options are tokens in their own right.
   */
  private choices(node: Node, place: Place): { node: Node; when?: string }[] | null {
    const { file } = place
    const follow = (input: Node, path: string[], depth: number): { node: Node; when?: string }[] | null => {
      const at = unwrap(input)
      if (depth > 6) return null
      if (at.type === "Identifier") {
        const bound = file.lookup(at.name, at)
        if (bound?.kind !== "var" || bound.reassigned || !bound.init || bound.path.includes("...")) return path.length ? null : [{ node: at }]
        return follow(bound.init, [...bound.path, ...path], depth + 1)
      }
      if (at.type === "MemberExpression") {
        const name = memberName(at)
        if (name !== null) return path.length || depth ? follow(at.object, [name, ...path], depth + 1) ?? (path.length ? null : [{ node: at }]) : follow(at.object, [name], depth + 1)
        // looks[variant]
        const table = follow(at.object, [], depth + 1)
        const object = table?.length === 1 ? unwrap((table[0] as { node: Node }).node) : null
        if (object?.type !== "ObjectExpression") return null
        const question = oneLine(file.raw(at.property))
        const options = object.properties.map((property) => {
          const key = keyName(property)
          const found = key !== null && property.type === "ObjectProperty" ? follow(property.value, path, depth + 1) : null
          return found?.map((choice) => ({ node: choice.node, when: both(`${question} === ${JSON.stringify(key)}`, choice.when) as string })) ?? null
        })
        return options.some((option) => option === null) ? null : options.flatMap((option) => option as { node: Node; when?: string }[])
      }
      if (at.type === "ObjectExpression" && path.length) {
        const property = at.properties.find((candidate) => keyName(candidate) === path[0])
        return property?.type === "ObjectProperty" ? follow(property.value, path.slice(1), depth + 1) : null
      }
      return path.length ? null : [{ node: at }]
    }
    const start = unwrap(node)
    if (start.type !== "Identifier" && start.type !== "MemberExpression") return null
    const found = follow(start, [], 0)
    if (!found || (found.length === 1 && !["ConditionalExpression", "LogicalExpression"].includes(unwrap((found[0] as { node: Node }).node).type))) return null
    // `inks[spot.ink]` picks among the theme's own colours; changing one here would change it everywhere
    return found.some((choice) => this.definesToken(choice.node, file)) ? null : found
  }

  /** Styles that arrive through `...typography.body` or `...(wide && { width: 200 })`. */
  private spreadDecls(layer: Layer, place: Place, object: t.ObjectExpression, spread: t.SpreadElement, when: string | undefined): StyleDecl[] {
    const inner: Layer[] = []
    this.styleLayers(spread.argument, { attribute: "style", place: { ...place, node: spread.argument }, depth: 1, ...(when ? { when } : {}) }, inner)
    return inner.flatMap((nested) => {
      if (nested.kind !== "object") return []
      const own = !nested.sheet && nested.place.file === place.file && startOf(nested.place.node) >= startOf(spread) && endOf(nested.place.node) <= endOf(spread)
      const found = nested.place.node.type === "ObjectExpression" ? this.objectDecls({ ...nested, ...(layer.sheet ? { sheet: layer.sheet } : {}) }, nested.place, nested.place.node, nested.when) : this.fixedDecls(nested)
      if (own) return found.map((decl) => ({ ...decl, layer }))
      // Written elsewhere: to change it here, the property is added after the spread
      return found.map((decl) => ({
        ...decl, layer, raw: oneLine(place.file.raw(spread)), origin: layer.sheet ? ("sheet" as const) : ("inline" as const), editable: decl.editable || Boolean(decl.token), site: { kind: "spread" as const, place, object, spread }, key: `${place.file.file}:${startOf(spread)}:${decl.prop}`,
      }))
    })
  }

  /** The styles of `StyleSheet.absoluteFill`, which has no object literal in the project. */
  private fixedDecls(layer: Layer): StyleDecl[] {
    const { file, node, env } = layer.place
    const value = this.evaluator.evaluate(node, file, env)
    if (value.kind !== "object") return []
    return [...value.entries].map(([prop, inner]) => ({
      prop, value: inner.kind === "scalar" ? (inner.value as StyleValue) : null, raw: file.raw(node), origin: "sheet" as const, editable: true, layer, site: { kind: "fixed" as const }, key: `${file.file}:${startOf(node)}:${prop}`, ...(layer.when ? { when: layer.when } : {}),
    }))
  }

  /** The value a property is given. Null for `undefined` and `null`, which set nothing. */
  private valueOf(prop: string, node: Node, place: Place, layer: Layer): Pick<StyleDecl, "value" | "token" | "editable" | "reason"> | null {
    const value = this.evaluator.evaluate(node, place.file, place.env)
    if (value.kind === "scalar" && (value.value === undefined || value.value === null)) return null
    const token = this.tokens.of(value) ?? this.hookToken(node, place)
    if (layer.animated) return { value: null, editable: false, reason: "It is animated while the app runs", ...(token ? { token } : {}) }
    if (value.kind === "scalar" && typeof value.value !== "boolean") {
      // A value that depends on a function's arguments belongs to the call, not to this line
      if (place.env.size && this.evaluator.evaluate(node, place.file).kind === "unknown" && !token) return { value: value.value as StyleValue, editable: false, reason: `It is worked out from what \`${layer.sheet ?? "the function"}\` is given` }
      return { value: value.value as StyleValue, editable: true, ...(token ? { token } : {}) }
    }
    if (token) return { value: token.value, editable: true, token }
    if (/^StyleSheet\.hairlineWidth$/.test(place.file.raw(node))) return { value: null, editable: true }
    if (value.kind === "object" || value.kind === "array") return { value: null, editable: false, reason: `\`${prop}\` is made of several values. Change it in code` }
    const raw = place.file.raw(node)
    if (/\b(insets?|safeArea\w*)\b/i.test(raw)) return { value: null, editable: false, reason: "It makes room for the phone's safe area, so it differs from phone to phone" }
    return { value: null, editable: false, reason: value.kind === "unknown" ? value.reason : "It is worked out while the app runs" }
  }

  /** Whether a value is a token's own definition, which every use of the token depends on. */
  definesToken(node: Node, file: SourceFile): boolean {
    return this.tokens.tokens.some((token) => [token.light, token.darkSite].some((site) => site?.form === "js" && site.file === file.file && site.start === startOf(node)))
  }

  /** What a value followed to another place is worth there. */
  valueAt(decl: StyleDecl, node: Node, file: SourceFile): Pick<StyleDecl, "value" | "token" | "editable" | "reason"> | null {
    return this.valueOf(decl.prop, node, { file, node, env: new Map() }, decl.layer)
  }

  /** The token an expression reads, if it is nothing but a token. */
  tokenAt(node: Node, file: SourceFile): TokenDef | undefined {
    return this.tokens.of(this.evaluator.evaluate(node, file)) ?? this.hookToken(node, { file, node, env: new Map() })
  }

  /** `colors.text` where `colors` comes from a theme hook that can't be read: matched to a token by name. */
  private hookToken(node: Node, place: Place): TokenDef | undefined {
    const path: string[] = []
    let at = unwrap(node)
    while (at.type === "MemberExpression" || at.type === "OptionalMemberExpression") {
      const name = memberName(at)
      if (name === null) return undefined
      path.unshift(name)
      at = unwrap(at.object)
    }
    if (at.type !== "Identifier" || !path.length) return undefined
    const bound = place.file.lookup(at.name, at)
    const init = bound?.kind === "var" && bound.init ? unwrap(bound.init) : null
    const hook = init ? calleeName(init) : null
    const from = hook ? place.file.lookup(hook, at) : undefined
    const local = bound?.kind === "param" ? /^(colou?rs|theme|palette|tokens)$/i.test(at.name) : Boolean(hook && /^use.*(theme|colou?rs?|palette|tokens?|style)/i.test(hook) && !(from?.kind === "import" && !this.workspace.resolver.resolve(place.file.file, from.source)))
    if (!local) return undefined
    const prefix = bound?.kind === "var" || bound?.kind === "param" ? bound.path.filter((part) => part !== "...") : []
    return this.tokens.endingWith([...prefix, ...path]) ?? this.tokens.endingWith(path) ?? this.tokens.endingWith([at.name, ...path])
  }

  /** True when a condition only picks between the light and dark value of one theme. */
  private isThemeChoice(node: Node, place: Place): boolean {
    const at = unwrap(node)
    return at.type === "ConditionalExpression" && this.evaluator.evaluate(at, place.file, place.env).kind === "scalar"
  }

  /** The styles a piece of class text sets. */
  private classDecls(layer: Layer): StyleDecl[] {
    if (!this.classes) return []
    const decls: StyleDecl[] = []
    for (const { start, end, text } of classWords(layer.place)) {
      const parsed = this.classes.parse(text)
      const when = both(layer.when, parsed.variants || undefined)
      for (const { prop, value, token } of parsed.decls) decls.push({
        prop, value, raw: text, origin: "class", editable: true, layer, site: { kind: "class", place: layer.place, start, end, parsed }, key: `${layer.place.file.file}:${start}:${prop}`,
        ...(token ? { token } : {}), ...(when ? { when } : {}),
      })
    }
    return decls
  }
}

// ---------- Helpers ---------- //

/** Adds a style to the list, dropping the ones it hides. */
function place(decls: StyleDecl[], next: StyleDecl): void {
  if (!next.when) {
    for (let index = decls.length - 1; index >= 0; index--) {
      const earlier = decls[index] as StyleDecl
      if (earlier.prop !== next.prop) continue
      // `dark:bg-ink bg-paper`: a variant still wins over plain classes that follow it
      const variant = earlier.site.kind === "class" && earlier.site.parsed.variants && next.site.kind === "class"
      if (!variant) decls.splice(index, 1)
    }
  } else {
    const same = decls.findIndex((earlier) => earlier.prop === next.prop && earlier.when === next.when)
    if (same !== -1) decls.splice(same, 1)
  }
  decls.push(next)
}

/** The class names in a piece of class text, with their offsets. Words glued to an expression are left out. */
export function classWords(place: Place): { start: number; end: number; text: string }[] {
  const { node, file } = place
  const quoted = node.type === "StringLiteral"
  const from = startOf(node) + (quoted ? 1 : 0)
  const text = file.text.slice(from, endOf(node) - (quoted ? 1 : 0))
  const words: { start: number; end: number; text: string }[] = []
  for (const match of text.matchAll(/[^\s]+/g)) words.push({ start: from + match.index, end: from + match.index + match[0].length, text: match[0] })
  if (node.type !== "TemplateElement") return words
  const template = file.parent(node)
  const quasis = template?.type === "TemplateLiteral" ? template.quasis : []
  const index = quasis.indexOf(node)
  if (index > 0 && /^\S/.test(text)) words.shift()
  if (index < quasis.length - 1 && /\S$/.test(text)) words.pop()
  return words
}

/** Marks the point where reading leaves an element's own attribute, remembering the condition so far. */
function leaving(here: Context, use: Node): { use: Node; useWhen?: string } {
  if (here.use) return { use: here.use, ...(here.useWhen ? { useWhen: here.useWhen } : {}) }
  return { use, ...(here.when ? { useWhen: here.when } : {}) }
}

/** Where the expression behind a value is written, preferring the property that holds it. */
function writtenAt(value: Value): Place | null {
  if (value.slot?.node.type === "ObjectProperty") return { ...value.slot, node: value.slot.node.value }
  if (value.kind === "unknown" || value.kind === "native" || !value.at) return null
  const node = value.at.node
  return node.type === "ObjectExpression" || node.type === "ArrayExpression" || node.type === "StringLiteral" || node.type === "TemplateLiteral" ? value.at : null
}

/** True for values that style nothing. */
function isNothing(node: Node): boolean {
  return node.type === "NullLiteral" || node.type === "BooleanLiteral" || (node.type === "Identifier" && node.name === "undefined") || (node.type === "StringLiteral" && !node.value.trim()) || (node.type === "NumericLiteral" && node.value === 0)
}

/** Whether a key could be what a template string gives: `tone_${tone}` fits `tone_dark`. */
function fitsTemplate(key: string, node: Node): boolean {
  if (node.type !== "TemplateLiteral") return true
  const first = node.quasis[0]?.value.raw ?? ""
  const last = node.quasis.at(-1)?.value.raw ?? ""
  return key.startsWith(first) && key.endsWith(last) && key.length >= first.length + last.length
}

/** Joins two conditions. */
function both(a: string | undefined, b: string | undefined): string | undefined {
  return a && b ? `${a} && ${b}` : a ?? b
}

/** The opposite of a condition, as someone would write it. */
function negate(condition: string): string {
  if (/^![\w.]+$/.test(condition)) return condition.slice(1)
  if (/^[\w.]+$/.test(condition)) return `!${condition}`
  const compared = /^([\w.]+) (===|!==) ([^&|?]+)$/.exec(condition)
  return compared ? `${compared[1]} ${compared[2] === "===" ? "!==" : "==="} ${compared[3]}` : `!(${condition})`
}

/** Source on one line. */
function oneLine(raw: string): string {
  return raw.replace(/\s+/g, " ").trim()
}

/** A declaration in the protocol's words. */
export function entryOf(decl: StyleDecl, sharedBy: number): StyleEntry {
  return {
    prop: decl.prop, value: decl.value, raw: decl.raw, origin: decl.origin, sharedBy, editable: decl.editable,
    ...(decl.layer.sheet ?? decl.via ? { sheet: (decl.layer.sheet ?? decl.via) as string } : {}), ...(decl.token ? { token: decl.token.name } : {}), ...(decl.when ? { when: decl.when } : {}), ...(decl.reason ? { reason: `${decl.reason}.` } : {}), ...(decl.from ? { from: decl.from } : {}),
  }
}
