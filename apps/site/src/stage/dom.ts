/** Makes an element: `h("button", { class: "x", onclick }, "Undo")`. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...children: (Node | string | null | undefined | false)[]): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag)
  for (const [name, value] of Object.entries(props)) {
    if (value === undefined || value === false || value === null) continue
    if (name.startsWith("on")) element.addEventListener(name.slice(2), value as EventListener)
    else if (name === "style") element.style.cssText = String(value)
    else element.setAttribute(name, value === true ? "" : String(value))
  }
  element.append(...children.filter((child): child is Node | string => !!child))
  return element
}

const TOKENS = /(\/\/.*$|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)|(<\/?[A-Z][\w.]*|<\/?|\/?>)|\b(import|from|export|default|function|const|return|as)\b|(#[0-9a-fA-F]{3,8}\b|-?\b\d+(?:\.\d+)?\b)|\b(colors|space|radius|type|shadow|spacing|styles|theme)(?=\.)/g

/** A line of TSX with the studio's colours (apps/studio/src/lib/code.tsx). */
export function colour(line: string): Node[] {
  const out: Node[] = []
  let at = 0
  for (const match of line.matchAll(TOKENS)) {
    if (match.index > at) out.push(document.createTextNode(line.slice(at, match.index)))
    const kind = match[1] ? "--fan-ink-2" : match[2] ? "--fan-ink-4" : match[3] ? "--ink-3" : match[4] ? "--fan-ink-0" : "--fan-ink-3"
    out.push(h("span", { style: `color: var(${kind})` }, match[0]))
    at = match.index + match[0].length
  }
  out.push(document.createTextNode(line.slice(at)))
  return out
}

/** A fan of sheets as SVG text, for a value several elements share. */
export function fan(count: number, size = 18): string {
  const n = Math.max(1, Math.min(count, 5)), step = n === 1 ? 0 : 64 / (n - 1)
  return `<svg width="${size}" height="${size}" viewBox="0 0 20 20" style="overflow:visible;flex-shrink:0" aria-hidden="true">${Array.from({ length: n }, (_, i) => `<rect x="6" y="3.5" width="8" height="12" rx="1.8" fill="var(--sheet)" stroke="currentColor" stroke-width="1.25" transform="rotate(${(i - (n - 1) / 2) * step} 10 18.5)"/>`).join("")}</svg>`
}
