/** Red, green and blue from 0 to 255, and alpha from 0 to 1. */
export type Rgba = [number, number, number, number]

/** The CSS names worth knowing without carrying the full list. */
const NAMED: Record<string, Rgba> = { transparent: [0, 0, 0, 0], black: [0, 0, 0, 1], white: [255, 255, 255, 1], red: [255, 0, 0, 1], green: [0, 128, 0, 1], blue: [0, 0, 255, 1], gray: [128, 128, 128, 1], grey: [128, 128, 128, 1], yellow: [255, 255, 0, 1], orange: [255, 165, 0, 1], pink: [255, 192, 203, 1], purple: [128, 0, 128, 1] }

/** Reads hex, `rgb()`, `hsl()`, `oklch()` and common names. Null when the text isn't a colour. */
export function parseColor(input: unknown): Rgba | null {
  if (typeof input !== "string") return null
  const text = input.trim().toLowerCase()
  const named = NAMED[text]
  if (named) return named

  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(text)?.[1]
  if (hex) {
    const full = hex.length < 6 ? [...hex].map((digit) => digit + digit).join("") : hex
    const channel = (at: number): number => parseInt(full.slice(at, at + 2), 16)
    return [channel(0), channel(2), channel(4), full.length === 8 ? channel(6) / 255 : 1]
  }

  const call = /^(rgba?|hsla?|oklch)\(([^()]*)\)$/.exec(text)
  if (!call) return null
  const parts = (call[2] as string).split(/[\s,/]+/).filter(Boolean)
  const numbers = parts.map((part) => parseFloat(part))
  if (parts.length < 3 || numbers.some(Number.isNaN)) return null
  const [a, b, c] = numbers as [number, number, number]
  const alpha = parts[3] === undefined ? 1 : parts[3].endsWith("%") ? (numbers[3] as number) / 100 : (numbers[3] as number)
  if ((call[1] as string).startsWith("rgb")) return [a, b, c, alpha]
  if (call[1] === "oklch") return [...fromOklch(parts[0]?.endsWith("%") ? a / 100 : a, b, c), alpha]
  return [...fromHsl(a, b / 100, c / 100), alpha]
}

/** True when two colours look the same, however they are written. */
export function sameColor(a: unknown, b: unknown): boolean {
  const [x, y] = [parseColor(a), parseColor(b)]
  return Boolean(x && y && x.every((channel, index) => Math.abs(channel - (y[index] as number)) < (index === 3 ? 0.005 : 0.6)))
}

/** Writes a colour as `#RRGGBB`, with alpha digits only when it isn't opaque. */
export function toHex([r, g, b, a]: Rgba): string {
  const digits = (value: number): string => Math.round(Math.min(255, Math.max(0, value))).toString(16).padStart(2, "0")
  return `#${digits(r)}${digits(g)}${digits(b)}${a < 1 ? digits(a * 255) : ""}`
}

/** Writes a colour as the bare `H S% L%` triple that `hsl(var(--x))` themes store. */
export function toHslTriple([r, g, b]: Rgba): string {
  const [x, y, z] = [r / 255, g / 255, b / 255]
  const max = Math.max(x, y, z)
  const min = Math.min(x, y, z)
  const light = (max + min) / 2
  const spread = max - min
  const saturation = spread === 0 ? 0 : spread / (1 - Math.abs(2 * light - 1))
  const hue = spread === 0 ? 0 : max === x ? ((y - z) / spread + 6) % 6 : max === y ? (z - x) / spread + 2 : (x - y) / spread + 4
  const tidy = (value: number): number => Math.round(value * 10) / 10
  return `${tidy(hue * 60)} ${tidy(saturation * 100)}% ${tidy(light * 100)}%`
}

/** HSL (degrees, 0–1, 0–1) to RGB. */
function fromHsl(h: number, s: number, l: number): [number, number, number] {
  const channel = (n: number): number => {
    const k = (n + h / 30) % 12
    return 255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))
  }
  return [channel(0), channel(8), channel(4)]
}

/** OKLCH (0–1, chroma, degrees) to sRGB, clipped to what a screen shows. */
function fromOklch(lightness: number, chroma: number, hue: number): [number, number, number] {
  const a = chroma * Math.cos((hue * Math.PI) / 180)
  const b = chroma * Math.sin((hue * Math.PI) / 180)
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3
  const gamma = (value: number): number => 255 * Math.min(1, Math.max(0, value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055))
  return [gamma(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s), gamma(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s), gamma(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)]
}
