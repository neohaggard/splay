export interface Hsv { h: number; s: number; v: number; a: number }

const probe = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!
const clamp = (n: number) => Math.min(1, Math.max(0, n))

/** Any CSS colour as red, green, blue (0–255) and alpha (0–1); undefined when the browser can't read it. */
export const parseColour = (css: string): [number, number, number, number] | undefined => {
  if (!CSS.supports("color", css)) return
  probe.clearRect(0, 0, 1, 1); probe.fillStyle = css; probe.fillRect(0, 0, 1, 1)
  const [r, g, b, a] = probe.getImageData(0, 0, 1, 1).data
  return [r!, g!, b!, a! / 255]
}

export const toHsv = (css: string): Hsv => {
  const [r, g, b, a] = parseColour(css) ?? [0, 0, 0, 1], R = r / 255, G = g / 255, B = b / 255, max = Math.max(R, G, B), d = max - Math.min(R, G, B)
  const h = !d ? 0 : max === R ? ((G - B) / d + 6) % 6 : max === G ? (B - R) / d + 2 : (R - G) / d + 4
  return { h: h * 60, s: max ? d / max : 0, v: max, a }
}

/** Hex, with alpha digits only when it isn't solid, because that is how people write colours in React Native. */
export const fromHsv = ({ h, s, v, a }: Hsv): string => {
  const f = (n: number) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)) }
  const hex = (n: number) => Math.round(clamp(n) * 255).toString(16).padStart(2, "0")
  return `#${hex(f(5))}${hex(f(3))}${hex(f(1))}${a < 0.995 ? hex(a) : ""}`.toUpperCase()
}

export const toHex = (css: string) => (parseColour(css) ? fromHsv(toHsv(css)) : css)

/** The same to the eye. Browsers round see-through colours a little differently. */
export const sameColour = (a: string, b: string) => { const p = parseColour(a), q = parseColour(b); return !!p && !!q && p.every((n, i) => Math.abs(n - q[i]!) <= (i < 3 ? 1.5 : 0.01)) }

const light = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i]!, 0)
/** Dark or light words, whichever contrasts more with a colour. */
export const inkOn = (css: string) => { const hsv = toHsv(css), l = light(fromHsv({ ...hsv, a: 1 })); return hsv.a < 0.5 || (l + 0.05) / 0.058 > 1.05 / (l + 0.05) ? "#0a1512" : "#fff" }
/** A colour with a character of its own, as opposed to a white, a grey or a near-black. */
export const isVivid = (css: string) => { const { s, v } = toHsv(css); return s * v > 0.28 }
