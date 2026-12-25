/** One `--name: value` in a stylesheet, with where its value sits. */
export interface CssVariable {
  /** Without the leading dashes: `color-ink`. */
  name: string
  value: string
  /** Offsets of the value, without surrounding spaces. */
  start: number
  end: number
  dark: boolean
  /** Declared in `@theme`, so Tailwind makes classes from it. */
  theme: boolean
}

/** What a stylesheet declares and pulls in. */
export interface CssSheet { variables: CssVariable[]; imports: string[] }

/**
 * Reads custom properties out of a stylesheet, noting which belong to dark mode.
 * A small scanner is enough: only `--x: y;` and the blocks around it matter.
 */
export function readCss(text: string): CssSheet {
  const variables: CssVariable[] = []
  const imports: string[] = []
  const blocks: string[] = []
  let from = 0
  let i = 0

  /** Reads the declaration between two positions, if it sets a variable. */
  const declaration = (start: number, end: number): void => {
    const match = /^(\s*(?:\/\*[\s\S]*?\*\/\s*)*)--([\w-]+)(\s*:\s*)([\s\S]*?)\s*$/.exec(text.slice(start, end))
    if (!match) return
    const at = start + (match[1] as string).length + 2 + (match[2] as string).length + (match[3] as string).length
    const value = match[4] as string
    variables.push({ name: match[2] as string, value, start: at, end: at + value.length, dark: blocks.some((block) => /dark/.test(block) && !/:not\([^)]*dark/.test(block)), theme: blocks.some((block) => /^@theme\b/.test(block)) })
  }

  while (i < text.length) {
    const char = text[i] as string
    if (char === "/" && text[i + 1] === "*") {
      const close = text.indexOf("*/", i + 2)
      i = close === -1 ? text.length : close + 2
    } else if (char === '"' || char === "'") {
      // Skip strings, minding escapes
      for (i++; i < text.length && text[i] !== char; i++) if (text[i] === "\\") i++
      i++
    } else if (char === "{") {
      blocks.push(text.slice(from, i).replace(/\/\*[\s\S]*?\*\//g, "").trim())
      from = ++i
    } else if (char === ";" || char === "}") {
      const statement = text.slice(from, i).replace(/\/\*[\s\S]*?\*\//g, "").trim()
      const imported = /^@import\s+(?:url\()?["']([^"']+)["']/.exec(statement)?.[1]
      if (imported) imports.push(imported)
      else declaration(from, i)
      if (char === "}") blocks.pop()
      from = ++i
    } else i++
  }
  return { variables, imports }
}
