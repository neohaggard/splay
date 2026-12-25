/**
 * The bridge decides where frames live; this is its rule, kept as a small copy so the studio's bundle takes nothing else
 * from it. `packages/bridge/src/address.ts` is the original, and `tests/address.spec.ts` checks that the two agree.
 */

const frameLabel = (frame: string): string => {
  let hash = 5381
  for (let i = 0; i < frame.length; i++) hash = (Math.imul(hash, 33) ^ frame.charCodeAt(i)) >>> 0
  const readable = frame.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40)
  return `${readable || "f"}-${hash.toString(36)}`
}

const OPEN_PARAMETER = "__splay_open"

export const frameUrl = (base: string, frame: string, path: string, { over }: { over?: string } = {}): string => {
  const { protocol, host } = new URL(base), url = new URL(over ?? path, `${protocol}//${frameLabel(frame)}.${host}`)
  if (over) url.searchParams.set(OPEN_PARAMETER, path)
  return url.href
}
