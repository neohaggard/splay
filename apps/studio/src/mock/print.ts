import type { FileDef, Model, Node, TokenDef, Val } from "./model"

/** Prints the sample's model as the TSX it stands for, and remembers which line each element is on. */

const key = (k: string) => (/^[a-zA-Z_$][\w$]*$/.test(k) ? k : JSON.stringify(k))
export const rawOf = (v: Val): string => (typeof v === "object" ? ("t" in v ? v.t : v.e) : JSON.stringify(v))
const styleObject = (o: Record<string, Val>) => `{ ${Object.entries(o).map(([k, v]) => `${key(k)}: ${rawOf(v)}`).join(", ")} }`

const attr = (name: string, v: Val) => {
  if (typeof v === "string") {
    const whole = v.match(/^\{([^}]+)\}$/)
    if (whole) return `${name}={${whole[1]}}`
    return v.includes("{") ? `${name}={\`${v.replace(/\{/g, "${")}\`}` : `${name}=${JSON.stringify(v)}`
  }
  return v === true ? name : `${name}={${rawOf(v)}}`
}

const styleAttr = (n: Node) => {
  const parts = n.sheets.map(s => `styles.${s}`), inline = Object.keys(n.inline).length ? styleObject(n.inline) : ""
  if (inline) parts.push(inline)
  return parts.length ? ` style={${parts.length > 1 ? `[${parts.join(", ")}]` : parts[0]}}` : ""
}

export interface Printed { code: string; lines: Map<string, { line: number; endLine: number; column: number }> }

export const printFile = (file: FileDef): Printed => {
  const out: string[] = [], lines: Printed["lines"] = new Map()
  const push = (depth: number, s: string) => out.push("  ".repeat(depth) + s)
  const used = new Set<string>()
  const scan = (n: Node) => { used.add(n.tag); n.children.forEach(scan) }
  scan(file.root)
  const native = ["Image", "Pressable", "ScrollView", "Text", "View"].filter(x => used.has(x))
  push(0, `import { ${[...native, "StyleSheet"].join(", ")} } from "react-native"`)
  if (used.has("Link")) push(0, `import { Link } from "expo-router"`)
  push(0, "")
  for (const c of ["CrewRow", "Icon", "Reading", "Scene", "SpotCard", "TideCurve"]) if (used.has(c) && c !== file.name) push(0, `import { ${c} } from "@/components/${c}"`)
  push(0, `import { colors, radius, shadow, space, type } from "@/theme"`)
  push(0, "")
  push(0, file.path.startsWith("components") ? `export function ${file.name}(props: ${file.name}Props) {` : `export default function ${file.name}() {`)
  push(1, "return (")
  const print = (n: Node, depth: number) => {
    let d = depth
    if (n.each) push(d++, `{${n.each.list}.map(${n.each.as} => (`)
    if (n.when) push(d++, `{${n.when} && (`)
    const line = out.length + 1, open = `<${n.tag}${n.each ? ` key={${n.each.as}.id}` : ""}${Object.entries(n.props).map(([k, v]) => " " + attr(k, v)).join("")}${styleAttr(n)}`
    if (n.text !== undefined) push(d, `${open}>${n.text}</${n.tag}>`)
    else if (!n.children.length) push(d, `${open} />`)
    else { push(d, `${open}>`); n.children.forEach(c => print(c, d + 1)); push(d, `</${n.tag}>`) }
    lines.set(n.uid, { line, endLine: out.length, column: d * 2 + 1 })
    if (n.when) push(--d, ")}")
    if (n.each) push(--d, "))}")
  }
  print(file.root, 2)
  push(1, ")")
  push(0, "}")
  push(0, "")
  push(0, "const styles = StyleSheet.create({")
  for (const [name, style] of Object.entries(file.styles)) {
    const oneLine = `${key(name)}: ${styleObject(style)},`
    if (oneLine.length < 100) push(1, oneLine)
    else { push(1, `${key(name)}: {`); Object.entries(style).forEach(([k, v]) => push(2, `${key(k)}: ${rawOf(v)},`)); push(1, "},") }
  }
  push(0, "})")
  return { code: out.join("\n") + "\n", lines }
}

export const THEME_FILE = "theme.ts"

export const printTheme = (tokens: TokenDef[]): string => {
  const groups = new Map<string, TokenDef[]>()
  for (const tk of tokens) { const g = tk.name.split(".")[0]!; groups.set(g, [...(groups.get(g) ?? []), tk]) }
  const body = (list: TokenDef[], pick: (tk: TokenDef) => unknown) => list.map(tk => `  ${tk.name.split(".")[1]}: ${JSON.stringify(pick(tk))},`).join("\n")
  return [...groups].map(([g, list]) => g === "colors"
    ? `export const light = {\n${body(list, x => x.value)}\n}\n\nexport const dark = {\n${body(list, x => x.dark ?? x.value)}\n}`
    : `export const ${g} = {\n${body(list, x => x.value)}\n}`).join("\n\n") + "\n"
}

export const printAll = (m: Model): Record<string, string> => ({ [THEME_FILE]: printTheme(m.tokens), ...Object.fromEntries(Object.values(m.files).map(f => [f.path, printFile(f).code])) })
