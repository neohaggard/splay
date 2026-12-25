import type * as t from "@babel/types"
import type { PropEntry } from "@splay/protocol"
import { isFunction, unwrap, type Node } from "../source/ast.ts"
import type { SourceFile } from "../source/source-file.ts"
import type { Workspace } from "../source/workspace.ts"
import type { Evaluator, Value } from "./evaluator.ts"

/** A type and the file it is written in, where its names have their meaning. `needed` when a prop can't be left out. */
interface TypeAt { node: Node; file: SourceFile; needed?: boolean }

/** What a type says about one property: its type, "none" when there is no such property, or null when that can't be read. */
type Member = TypeAt | "none" | null

/** How a prop can be filled in. */
export type Setting = NonNullable<PropEntry["unset"]>

/** A value a prop could be set to. */
type Given = string | number | boolean

/** React Native's settings that take one of a few words, for components whose own types are in installed packages. */
export const FIXED_PROPS: Record<string, string[]> = {
  accessibilityRole: "none button dropdownlist togglebutton link search image keyboardkey text adjustable imagebutton header summary alert checkbox combobox menu menubar menuitem progressbar radio radiogroup scrollbar spinbutton switch tab tabbar tablist timer list toolbar grid pager scrollview horizontalscrollview viewgroup webview drawerlayout slidingdrawer iconmenu".split(" "),
  autoCapitalize: ["none", "sentences", "words", "characters"], ellipsizeMode: ["head", "middle", "tail", "clip"], importantForAccessibility: ["auto", "yes", "no", "no-hide-descendants"],
  keyboardDismissMode: ["none", "interactive", "on-drag"], keyboardShouldPersistTaps: ["always", "never", "handled"],
  keyboardType: "default number-pad decimal-pad numeric email-address phone-pad url ascii-capable numbers-and-punctuation name-phone-pad twitter web-search visible-password".split(" "),
  pointerEvents: ["none", "auto", "box-none", "box-only"], resizeMode: ["cover", "contain", "stretch", "repeat", "center", "none"], returnKeyType: "done go next search send none previous default google join route yahoo emergency-call".split(" "),
  gradientUnits: ["userSpaceOnUse", "objectBoundingBox"], strokeLinecap: ["butt", "round", "square"], strokeLinejoin: ["miter", "round", "bevel"],
}

/**
 * Reads the types people write for a component's props, enough to tell whether a value or a style fits.
 * It isn't TypeScript: whatever it can't read, it says it can't.
 */
export class PropTypes {
  private readonly workspace: Workspace
  private readonly evaluator: Evaluator

  /** Finds types through `workspace` and constants through `evaluator`. */
  constructor(workspace: Workspace, evaluator: Evaluator) {
    this.workspace = workspace
    this.evaluator = evaluator
  }

  // ---------- Questions ---------- //

  /** Whether a component's prop takes a value. Null when its type can't be read. */
  takes(file: SourceFile, component: Node, name: string, value: Given): boolean | null {
    const type = this.propsType(file, component)
    const member = type && this.member(type, name)
    return member ? (member === "none" ? false : this.fits(member, value)) : null
  }

  /** The words a component's prop can be set to, in the order they are written. Null when it takes anything else, or that can't be read. */
  choices(file: SourceFile, component: Node, name: string): string[] | null {
    const type = this.propsType(file, component)
    const member = type && this.member(type, name)
    const words = member && member !== "none" ? this.words(member) : null
    return words?.length ? [...new Set(words)] : null
  }

  /** Whether a component has a prop at all: true, false, or null when its type can't be read to the end. */
  has(file: SourceFile, component: Node, name: string): boolean | null {
    const type = this.propsType(file, component)
    const member = type && this.member(type, name)
    return member ? member !== "none" : null
  }

  /** Whether a component's `style` is what `useAnimatedStyle` gives, which can't be combined with ordinary styles. */
  animatedOnly(file: SourceFile, component: Node): boolean {
    const type = this.propsType(file, component)
    let member = type && this.member(type, "style")
    for (let depth = 0; member && member !== "none" && depth < 6; depth++) {
      if (nameOf(member.node) === "ReturnType") return true
      member = this.named(member.node, member.file)
    }
    return false
  }

  /** Whether a component can't do without a prop, as far as its type can be read. */
  needs(file: SourceFile, component: Node, name: string): boolean {
    const type = this.propsType(file, component)
    const member = type && this.member(type, name)
    return Boolean(member && member !== "none" && member.needed)
  }

  /**
   * The props a component's own type lists that a person can fill in: a few fixed words, on or off, text, or a number. Those with
   * any other type are left out, and so is whatever comes from an installed package.
   */
  settings(file: SourceFile, component: Node): { name: string; kind: Setting; choices?: string[] }[] {
    const type = this.propsType(file, component)
    if (!type) return []
    const found: ReturnType<PropTypes["settings"]> = []
    for (const [name, member] of this.members(type)) {
      const words = this.words(member)
      const kinds = [...(this.kinds(member) ?? [])]
      if (words?.length) found.push({ name, kind: "choice", choices: [...new Set(words)] })
      else if (kinds.length === 1) found.push({ name, kind: kinds[0] as Setting })
    }
    return found
  }

  // ---------- Reading types ---------- //

  /** Every property of a type, as far as it is written in the project. A union's shapes don't agree, so it has none. */
  private members({ node, file }: TypeAt, depth = 0): Map<string, TypeAt> {
    const found = new Map<string, TypeAt>()
    if (depth > 8) return found
    const take = (inner: Node, keep: (name: string) => boolean = () => true): void => {
      for (const [name, member] of this.members({ node: inner, file }, depth + 1)) if (keep(name)) found.set(name, member)
    }
    if (node.type === "TSParenthesizedType") take(node.typeAnnotation)
    if (node.type === "TSIntersectionType") node.types.forEach((part) => take(part))
    if (node.type === "TSInterfaceDeclaration") node.extends?.forEach((part) => take(part))
    const own = node.type === "TSTypeLiteral" ? node.members : node.type === "TSInterfaceDeclaration" ? node.body.body : []
    for (const entry of own) {
      const name = entry.type !== "TSPropertySignature" ? null : entry.key.type === "Identifier" ? entry.key.name : entry.key.type === "StringLiteral" ? entry.key.value : null
      if (name && entry.type === "TSPropertySignature" && entry.typeAnnotation) found.set(name, { node: entry.typeAnnotation.typeAnnotation, file, needed: !entry.optional })
    }
    if (node.type !== "TSTypeReference" && node.type !== "TSExpressionWithTypeArguments" && (node.type as string) !== "TSInterfaceHeritage") return found

    const wrapper = nameOf(node) ?? ""
    const [first, second] = argumentsOf(node)
    if (first && /^(Partial|Required|Readonly|PropsWithChildren)$/.test(wrapper)) take(first)
    else if (first && second && (wrapper === "Omit" || wrapper === "Pick")) {
      const names = this.names(second)
      // Names that can't be read could be any of them
      if (names.length) take(first, (name) => names.includes(name) === (wrapper === "Pick"))
    } else if (/^ComponentProps(WithoutRef|WithRef)?$/.test(wrapper) && first?.type === "TSTypeQuery" && first.exprName.type === "Identifier") {
      const place = this.constant(first.exprName.name, file)
      const inner = place && this.propsType(place.file, unwrap(place.node))
      if (inner) return this.members(inner, depth + 1)
    } else {
      const named = this.named(node, file)
      if (named) return this.members(named, depth + 1)
    }
    return found
  }

  /** The kinds of plain value a type takes. Null when it takes anything else as well. */
  private kinds({ node, file }: TypeAt, depth = 0): Set<Exclude<Setting, "choice">> | null {
    if (depth > 8) return null
    switch (node.type) {
      case "TSStringKeyword":
        return new Set(["text"])
      case "TSNumberKeyword":
        return new Set(["number"])
      case "TSBooleanKeyword":
        return new Set(["switch"])
      case "TSUndefinedKeyword":
      case "TSNullKeyword":
        return new Set()
      case "TSLiteralType":
        return node.literal.type === "BooleanLiteral" ? new Set(["switch"]) : node.literal.type === "NumericLiteral" ? new Set(["number"]) : null
      case "TSParenthesizedType":
        return this.kinds({ node: node.typeAnnotation, file }, depth + 1)
      case "TSUnionType": {
        const parts = node.types.map((part) => this.kinds({ node: part, file }, depth + 1))
        return parts.every((part) => part !== null) ? new Set(parts.flatMap((part) => [...part])) : null
      }
      case "TSIndexedAccessType": {
        const { member } = this.indexed(node, file)
        return member ? this.kinds(member, depth + 1) : null
      }
      default: {
        const named = this.named(node, file)
        return named ? this.kinds(named, depth + 1) : null
      }
    }
  }

  /** The type of a component's props: on its first parameter, or in `FC<Props>`. */
  private propsType(file: SourceFile, component: Node): TypeAt | null {
    if (!isFunction(component)) return null
    const param = component.params[0]
    const pattern = param?.type === "AssignmentPattern" ? param.left : param
    const own = pattern && "typeAnnotation" in pattern && pattern.typeAnnotation?.type === "TSTypeAnnotation" ? pattern.typeAnnotation.typeAnnotation : null
    if (own) return { node: own, file }
    const holder = file.parent(component)
    if (holder?.type === "VariableDeclarator" && holder.id.type === "Identifier" && holder.id.typeAnnotation?.type === "TSTypeAnnotation") {
      const [props] = argumentsOf(holder.id.typeAnnotation.typeAnnotation)
      return props ? { node: props, file } : null
    }
    // forwardRef<View, Props>((props, ref) => …)
    if (holder?.type === "CallExpression") {
      const given = (holder.typeParameters ?? holder.typeArguments) as t.TSTypeParameterInstantiation | null | undefined
      const props = given?.params.at(-1)
      return props ? { node: props, file } : null
    }
    return null
  }

  /** What a type says about one of its properties. */
  private member(type: TypeAt, name: string, depth = 0): Member {
    const { node, file } = type
    if (depth > 8) return null
    const next = (inner: Node): Member => this.member({ node: inner, file }, name, depth + 1)
    if (node.type === "TSParenthesizedType") return next(node.typeAnnotation)

    // { label: string } and interface Props extends Other { … }
    const members = node.type === "TSTypeLiteral" ? node.members : node.type === "TSInterfaceDeclaration" ? node.body.body : null
    for (const entry of members ?? []) if (entry.type === "TSPropertySignature" && (entry.key.type === "Identifier" ? entry.key.name : entry.key.type === "StringLiteral" ? entry.key.value : null) === name && entry.typeAnnotation) return { node: entry.typeAnnotation.typeAnnotation, file, needed: !entry.optional }
    if (members?.some((entry) => entry.type === "TSIndexSignature")) return null
    const parts = node.type === "TSIntersectionType" ? node.types : node.type === "TSInterfaceDeclaration" ? node.extends ?? [] : []
    const found = parts.map(next)
    const written = found.find((one) => one && one !== "none")
    if (written) return written
    if (members || parts.length) return found.includes(null) ? null : "none"
    if (node.type === "TSUnionType") {
      // One shape of several: enough to know when none of them has it
      const shapes = node.types.map(next)
      return shapes.every((one) => one === "none") ? "none" : null
    }

    const wrapper = nameOf(node)
    const [first, second] = argumentsOf(node)
    if (wrapper === "PropsWithChildren" && name === "children") return null
    if (wrapper && first && /^(Partial|Required|Readonly|PropsWithChildren)$/.test(wrapper)) return next(first)
    if (wrapper === "Omit" && first && second) return this.names(second).includes(name) ? "none" : next(first)
    if (wrapper === "Pick" && first && second) return this.names(second).includes(name) ? next(first) : "none"
    if (/^(ComponentProps|ComponentPropsWithoutRef|ComponentPropsWithRef)$/.test(wrapper ?? "") && first?.type === "TSTypeQuery" && first.exprName.type === "Identifier") {
      const place = this.constant(first.exprName.name, file)
      const inner = place && this.propsType(place.file, unwrap(place.node))
      return inner ? this.member(inner, name, depth + 1) : null
    }
    const named = this.named(node, file)
    return named ? this.member(named, name, depth + 1) : null
  }

  /** The strings in `"style" | "children"`. */
  private names(node: Node): string[] {
    if (node.type === "TSUnionType") return node.types.flatMap((part) => this.names(part))
    return node.type === "TSLiteralType" && node.literal.type === "StringLiteral" ? [node.literal.value] : []
  }

  /** The declaration a type's name stands for. */
  private named(type: Node, file: SourceFile): TypeAt | null {
    const name = nameOf(type)
    return name ? this.declared(name, file) : null
  }

  /** The declaration behind a name in a file, through imports and re-exports. */
  private declared(name: string, file: SourceFile, depth = 0): TypeAt | null {
    if (depth > 6) return null
    const at = (source: string, wanted: string): TypeAt | null => {
      const target = this.workspace.resolver.resolve(file.file, source)
      const home = target ? this.workspace.source(target) : null
      return home ? this.declared(wanted, home, depth + 1) : null
    }
    const bound = file.topLevel().get(name)
    if (bound?.kind === "import") return at(bound.source, bound.imported)
    if (bound?.kind === "other") return { node: bound.node.type === "TSTypeAliasDeclaration" ? bound.node.typeAnnotation : bound.node, file }
    const table = file.exports()
    const entry = table.get(name)
    if (entry?.kind === "from") return at(entry.source, entry.name)
    if (entry?.kind === "local" && entry.name !== name) return this.declared(entry.name, file, depth + 1)
    for (const [star, from] of table) if (star.startsWith("*") && from.kind === "from") {
      const found = at(from.source, name)
      if (found) return found
    }
    return null
  }

  /** Where a constant named in `typeof x` is written. */
  private constant(name: string, file: SourceFile): TypeAt | null {
    const bound = file.topLevel().get(name)
    const place = bound && this.evaluator.bindingPlace(bound, file)
    return place ? { node: place.node, file: place.file } : null
  }

  /** Every string a type allows, when strings are all it allows. */
  private words({ node, file }: TypeAt, depth = 0): string[] | null {
    if (depth > 8) return null
    switch (node.type) {
      case "TSNullKeyword":
      case "TSUndefinedKeyword":
        return []
      case "TSLiteralType":
        return node.literal.type === "StringLiteral" ? [node.literal.value] : null
      case "TSParenthesizedType":
        return this.words({ node: node.typeAnnotation, file }, depth + 1)
      case "TSUnionType": {
        const parts = node.types.map((part) => this.words({ node: part, file }, depth + 1))
        return parts.every((part) => part !== null) ? parts.flat() : null
      }
      case "TSTypeOperator": {
        const table = this.keysOf(node, file)
        return table?.kind === "object" && table.complete ? [...table.entries.keys()] : null
      }
      case "TSIndexedAccessType": {
        const { member, list } = this.indexed(node, file)
        if (member) return this.words(member, depth + 1)
        return list?.kind === "array" && list.items.every((item) => item.kind === "scalar" && typeof item.value === "string") ? list.items.map((item) => (item.kind === "scalar" ? String(item.value) : "")) : null
      }
      default: {
        const named = this.named(node, file)
        return named ? this.words(named, depth + 1) : null
      }
    }
  }

  /** The table in `keyof typeof sizes`. */
  private keysOf(node: t.TSTypeOperator, file: SourceFile): Value | null {
    const of = node.operator === "keyof" && node.typeAnnotation?.type === "TSTypeQuery" ? node.typeAnnotation.exprName : null
    const place = of?.type === "Identifier" ? this.constant(of.name, file) : null
    return place && this.evaluator.evaluate(place.node, place.file)
  }

  /** What `Props["tone"]` or `(typeof SIZES)[number]` picks out: another prop's type, or a list. */
  private indexed(node: t.TSIndexedAccessType, file: SourceFile): { member?: TypeAt; list?: Value | null } {
    const object = node.objectType.type === "TSParenthesizedType" ? node.objectType.typeAnnotation : node.objectType
    const [name] = this.names(node.indexType)
    if (name) {
      const member = this.member({ node: object, file }, name)
      return member && member !== "none" ? { member } : {}
    }
    const place = object.type === "TSTypeQuery" && object.exprName.type === "Identifier" && node.indexType.type === "TSNumberKeyword" ? this.constant(object.exprName.name, file) : null
    return { list: place && this.evaluator.evaluate(place.node, place.file) }
  }

  /** Whether a value fits a type: null when that can't be told. */
  private fits({ node, file }: TypeAt, value: Given, depth = 0): boolean | null {
    if (depth > 8) return null
    const inner = (part: Node): boolean | null => this.fits({ node: part, file }, value, depth + 1)
    switch (node.type) {
      case "TSStringKeyword":
        return typeof value === "string"
      case "TSNumberKeyword":
        return typeof value === "number"
      case "TSBooleanKeyword":
        return typeof value === "boolean"
      case "TSUndefinedKeyword":
      case "TSNullKeyword":
      case "TSFunctionType":
        return false
      case "TSLiteralType":
        return "value" in node.literal ? node.literal.value === value : null
      case "TSParenthesizedType":
        return inner(node.typeAnnotation)
      case "TSUnionType": {
        const answers = node.types.map(inner)
        return answers.includes(true) ? true : answers.includes(null) ? null : false
      }
      case "TSTypeOperator": {
        const table = this.keysOf(node, file)
        return table?.kind === "object" && table.complete ? table.entries.has(String(value)) : null
      }
      case "TSIndexedAccessType": {
        const { member, list } = this.indexed(node, file)
        if (member) return this.fits(member, value, depth + 1)
        return list?.kind === "array" && list.items.every((item) => item.kind === "scalar") ? list.items.some((item) => item.kind === "scalar" && item.value === value) : null
      }
      default: {
        const named = this.named(node, file)
        return named ? this.fits(named, value, depth + 1) : null
      }
    }
  }
}

// ---------- Helpers ---------- //

/** The name in `Props`, `React.ComponentProps<…>` or `extends Base`. */
function nameOf(node: Node): string | null {
  const name = node.type === "TSTypeReference" ? node.typeName : node.type === "TSExpressionWithTypeArguments" || (node.type as string) === "TSInterfaceHeritage" ? (node as t.TSExpressionWithTypeArguments).expression : null
  return name?.type === "Identifier" ? name.name : name?.type === "TSQualifiedName" && name.right.type === "Identifier" ? name.right.name : null
}

/** The types between the angle brackets. */
function argumentsOf(node: Node): Node[] {
  const holder = node as { typeParameters?: { params?: Node[] } | null; typeArguments?: { params?: Node[] } | null }
  return holder.typeParameters?.params ?? holder.typeArguments?.params ?? []
}
