import type { StyleValue } from "@splay/protocol"

/** A value in the sample's source: a literal, a theme token, or an expression we can show but not edit. */
export type Val = string | number | boolean | { t: string } | { e: string; why?: string }

/** One JSX element. `uid` stays the same while its place in the file moves. */
export interface Node {
  uid: string
  tag: string
  sheets: string[]
  inline: Record<string, Val>
  props: Record<string, Val>
  /** Text content; `{spot.name}` parts are expressions. */
  text?: string
  each?: { list: string; as: string }
  when?: string
  children: Node[]
}

export type Styles = Record<string, Record<string, Val>>
export interface FileDef { path: string; name: string; styles: Styles; root: Node }
export interface TokenDef { name: string; group: "color" | "space" | "radius" | "type" | "shadow"; value: StyleValue; dark?: StyleValue }
export interface Model { files: Record<string, FileDef>; tokens: TokenDef[] }

type Extra = Partial<Pick<Node, "inline" | "props" | "each" | "when">>
let seq = 0

export const node = (tag: string, sheets: string, extra: Extra = {}, text?: string, children: Node[] = []): Node => ({
  uid: `n${++seq}`, tag, sheets: sheets ? sheets.split(" ") : [], inline: extra.inline ?? {}, props: extra.props ?? {}, each: extra.each, when: extra.when, text, children,
})

/** Terse builder for the sample's screens: `h("View", "card", {...}?, ...children | text)`. */
export const h = (tag: string, sheets = "", ...rest: (Extra | Node | string)[]): Node => {
  let extra: Extra = {}, text: string | undefined
  const children: Node[] = []
  for (const r of rest) {
    if (typeof r === "string") text = r
    else if ("uid" in r) children.push(r as Node)
    else extra = r as Extra
  }
  return node(tag, sheets, extra, text, children)
}

export const t = (name: string): Val => ({ t: name })
export const e = (expression: string, why?: string): Val => ({ e: expression, why })

/** Every element in a file in the order its JSX is written, which is what `ElementRef.index` counts. */
export const walk = (root: Node): Node[] => [root, ...root.children.flatMap(walk)]

export const parentOf = (root: Node, uid: string): Node | undefined => walk(root).find(n => n.children.some(c => c.uid === uid))
