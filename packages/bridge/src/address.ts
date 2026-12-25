/**
 * Where each frame loads from: `http://<frame>.app.localhost:<port>/<path>`.
 *
 * Browsers send every `*.localhost` name to this machine. A frame gets its own name so its storage is its own, and one
 * screen's sign-in state can't leak into another. All frames are one *site*, so they share a process, a
 * download and compiled code; a site different from the studio's keeps their work off the studio's main thread.
 */

/** A valid host label made from any string, unique enough for a canvas of screens. */
export function frameLabel(frame: string): string {
  let hash = 5381
  for (let i = 0; i < frame.length; i++) hash = (Math.imul(hash, 33) ^ frame.charCodeAt(i)) >>> 0
  const readable = frame.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40)
  return `${readable || "f"}-${hash.toString(36)}`
}

/** The parameter that asks a frame to open a second screen over the first. Removed before the app sees the address. */
export const OPEN_PARAMETER = "__splay_open"

/**
 * The address of a screen in its own frame. `base` is a `previewUrl`. For a sheet or modal give
 * the screen it covers as `over`: the frame opens that one first, then presents this one the way a tap would.
 */
export function frameUrl(base: string, frame: string, path: string, options: { over?: string } = {}): string {
  const { protocol, host } = new URL(base)
  const url = new URL(options.over ?? path, `${protocol}//${frameLabel(frame)}.${host}`)
  if (options.over) url.searchParams.set(OPEN_PARAMETER, path)
  return url.href
}

/** The frame a request's host names, or null when the preview is opened on its own. */
export function frameOf(host: string): string | null {
  const labels = host.replace(/:\d+$/, "").split(".")
  return labels.at(-1) === "localhost" ? labels.at(-3) ?? null : null
}
