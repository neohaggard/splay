import type * as t from "@babel/types"

/** Any syntax node. */
export type Node = t.Node

/** The keys of a node that hold data about it, not child nodes. */
const NOT_CHILDREN = new Set(["type", "loc", "start", "end", "extra", "range", "leadingComments", "trailingComments", "innerComments", "errors", "comments", "tokens"])

/** Offset where a node starts. Parsed nodes always have one. */
export const startOf = (node: Node): number => node.start as number

/** Offset just past a node. */
export const endOf = (node: Node): number => node.end as number

/** Visits a node's direct children in source order of their fields. */
export function eachChild(node: Node, visit: (child: Node) => void): void {
  const fields = node as unknown as Record<string, unknown>
  for (const key in fields) {
    if (NOT_CHILDREN.has(key)) continue
    const value = fields[key]
    if (!value || typeof value !== "object") continue
    if (Array.isArray(value)) {
      for (const item of value) if (item && typeof (item as Node).type === "string") visit(item as Node)
    } else if (typeof (value as Node).type === "string") visit(value as Node)
  }
}

/** Visits a node and everything under it. Return `false` from `visit` to skip a subtree. */
export function walk(node: Node, visit: (node: Node) => boolean | void): void {
  if (visit(node) === false) return
  eachChild(node, (child) => walk(child, visit))
}

/** Peels off wrappers that don't change a value: `as const`, `satisfies`, `!`, type assertions and parentheses. */
export function unwrap(node: Node): Node {
  let at = node
  while (at.type === "TSAsExpression" || at.type === "TSSatisfiesExpression" || at.type === "TSNonNullExpression" || at.type === "TSTypeAssertion" || at.type === "ParenthesizedExpression" || at.type === "TypeCastExpression") at = at.expression
  return at
}

/** True for any kind of function. */
export function isFunction(node: Node): node is t.FunctionDeclaration | t.FunctionExpression | t.ArrowFunctionExpression | t.ObjectMethod | t.ClassMethod {
  return node.type === "FunctionDeclaration" || node.type === "FunctionExpression" || node.type === "ArrowFunctionExpression" || node.type === "ObjectMethod" || node.type === "ClassMethod"
}

/** The name of an object property when it is written out, not computed. */
export function keyName(node: Node): string | null {
  if (node.type !== "ObjectProperty" && node.type !== "ObjectMethod") return null
  if (node.computed) return node.key.type === "StringLiteral" ? node.key.value : null
  if (node.key.type === "Identifier") return node.key.name
  if (node.key.type === "StringLiteral") return node.key.value
  if (node.key.type === "NumericLiteral") return String(node.key.value)
  return null
}

/** The property name a member expression reads, when written out: `a.b` and `a["b"]` give `b`. */
export function memberName(node: Node): string | null {
  if (node.type !== "MemberExpression" && node.type !== "OptionalMemberExpression") return null
  if (!node.computed) return node.property.type === "Identifier" ? node.property.name : null
  if (node.property.type === "StringLiteral") return node.property.value
  if (node.property.type === "NumericLiteral") return String(node.property.value)
  return null
}

/** The dotted tag of a JSX element: `View`, `Animated.View`, `svg:rect`. */
export function tagName(node: t.JSXElement): string {
  const read = (name: t.JSXOpeningElement["name"] | t.JSXMemberExpression["object"]): string => {
    if (name.type === "JSXIdentifier") return name.name
    if (name.type === "JSXNamespacedName") return `${name.namespace.name}:${name.name.name}`
    return `${read(name.object)}.${name.property.name}`
  }
  return read(node.openingElement.name)
}

/** The attribute called `name`, if it is written on the element. */
export function attribute(node: t.JSXElement, name: string): t.JSXAttribute | undefined {
  // The last one wins at runtime when an attribute is repeated
  return node.openingElement.attributes.findLast((a): a is t.JSXAttribute => a.type === "JSXAttribute" && a.name.type === "JSXIdentifier" && a.name.name === name)
}

/** The expression an attribute carries: the string itself, or what is inside the braces. */
export function attributeValue(attr: t.JSXAttribute): Node | null {
  if (!attr.value) return null
  if (attr.value.type === "JSXExpressionContainer") return attr.value.expression.type === "JSXEmptyExpression" ? null : attr.value.expression
  return attr.value
}

/** Name of the function a call invokes, without its object: `StyleSheet.create()` gives `create`. */
export function calleeName(node: Node): string | null {
  if (node.type !== "CallExpression" && node.type !== "OptionalCallExpression") return null
  if (node.callee.type === "Identifier") return node.callee.name
  return memberName(node.callee)
}
