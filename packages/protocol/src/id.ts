import type { ElementId, ElementRef } from "./index.ts"

/** Writes an element reference the way it is carried at runtime: `file#index@hash`. */
export function formatId(ref: ElementRef): ElementId {
  return `${ref.file}#${ref.index}${ref.hash ? `@${ref.hash}` : ""}`
}

/** Reads `file#index@hash` back. The separators are found from the end, so a file name may contain `#` or `@`. */
export function parseId(id: ElementId): ElementRef | null {
  const match = /^(.*)#(\d+)(?:@([0-9a-z]+))?$/s.exec(id)
  return match ? { file: match[1]!, index: Number(match[2]), ...(match[3] ? { hash: match[3] } : {}) } : null
}

/** The short content hash in an id: 53 bits (cyrb53) in base 36, quick enough for every file on every save. */
export function hashSource(source: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57
  for (let i = 0; i < source.length; i++) {
    const c = source.charCodeAt(i)
    a = Math.imul(a ^ c, 2654435761)
    b = Math.imul(b ^ c, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36)
}
