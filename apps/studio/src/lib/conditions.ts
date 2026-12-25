import type { ComputedStyle, ElementInfo } from "@splay/protocol"

export const conditionsOf = (info: ElementInfo | null) => [...new Set(info?.styles.flatMap(s => s.when ?? []))]

/** The state the element is drawn in now: the only one whose values are the ones on screen, for what has no normal value. */
export const drawnWhen = (source: ElementInfo | null, computed: ComputedStyle): string | undefined => {
  const normal = new Set(source?.styles.filter(s => s.when === undefined).map(s => s.prop)), says = (v: unknown) => String(v).toLowerCase()
  const fits = conditionsOf(source).filter(when => { const own = source!.styles.filter(s => s.when === when && !normal.has(s.prop)); return own.length > 0 && own.every(s => says(s.value) === says(computed[s.prop])) })
  return fits.length === 1 ? fits[0] : undefined
}

/** A simple condition in words: `status === "active"` is “status is active”. Anything longer stays as code. */
export const conditionWords = (when: string) => {
  const [, name, not, value] = when.match(/^([\w.]+) ([!=])==? ["']([^"']+)["']$/) ?? []
  if (name) return `${name} ${not === "!" ? "isn’t" : "is"} ${value}`
  return /^![\w.]+$/.test(when) ? `not ${when.slice(1)}` : when
}
