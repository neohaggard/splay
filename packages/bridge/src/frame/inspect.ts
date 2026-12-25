import type { ComputedStyle } from "@splay/protocol"

/** What the inspector can show, under the names React Native gives them. */
const PROPERTIES = [
  "width", "height", "minWidth", "minHeight", "maxWidth", "maxHeight", "top", "right", "bottom", "left", "position", "zIndex",
  "paddingTop", "paddingRight", "paddingBottom", "paddingLeft", "marginTop", "marginRight", "marginBottom", "marginLeft",
  "flexDirection", "justifyContent", "alignItems", "alignSelf", "flexWrap", "flexGrow", "flexShrink", "flexBasis", "rowGap", "columnGap", "overflow",
  "backgroundColor", "opacity", "borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth", "borderTopColor", "borderRightColor", "borderBottomColor", "borderLeftColor", "borderStyle",
  "borderTopLeftRadius", "borderTopRightRadius", "borderBottomRightRadius", "borderBottomLeftRadius", "boxShadow",
  "color", "fontFamily", "fontSize", "fontWeight", "fontStyle", "lineHeight", "letterSpacing", "textAlign", "textTransform", "textDecorationLine",
] as const

/** An element's look as React Native would describe it: points as numbers, colours as hex. */
export function inspect(element: Element): ComputedStyle {
  const style = getComputedStyle(element)
  const computed: ComputedStyle = {}
  for (const name of PROPERTIES) {
    const value = style[name as keyof CSSStyleDeclaration] as string
    if (!value) continue
    if (/^-?[\d.]+px$/.test(value)) computed[name] = Math.round(parseFloat(value) * 100) / 100
    else if (/^-?[\d.]+$/.test(value)) computed[name] = name === "fontWeight" ? value : Number(value)
    else computed[name] = /^rgba?\(/.test(value) ? toHex(value) : value
  }

  // Four equal sides read better as one value
  const fold = (name: string, sides: string[]) => { if (sides.every((side) => computed[side] === computed[sides[0]!]) && computed[sides[0]!] !== undefined) computed[name] = computed[sides[0]!]! }
  const sides = ["Top", "Right", "Bottom", "Left"]
  fold("padding", sides.map((side) => `padding${side}`))
  fold("margin", sides.map((side) => `margin${side}`))
  fold("borderWidth", sides.map((side) => `border${side}Width`))
  fold("borderColor", sides.map((side) => `border${side}Color`))
  fold("borderRadius", ["borderTopLeftRadius", "borderTopRightRadius", "borderBottomRightRadius", "borderBottomLeftRadius"])
  fold("gap", ["rowGap", "columnGap"])
  return computed
}

/** Shapes that have a fill and a stroke of their own. Groups only pass theirs on. */
const SHAPES = /^(path|circle|ellipse|rect|line|polyline|polygon|text|tspan|use)$/

/** The colours some elements really put on the screen, each once, as in `#d92d10 #ffffff80`. */
export function paints(elements: Element[]): string {
  const found = new Set<string>()
  const add = (color: string) => { if (/^rgba?\(/.test(color) && !/, 0\)$/.test(color)) found.add(toHex(color)) }
  for (const element of elements) {
    if (element.checkVisibility?.({ visibilityProperty: true }) === false || element.closest("defs, clipPath, mask")) continue
    const style = getComputedStyle(element)
    if (SHAPES.test(element.tagName)) {
      add(style.fill)
      if (parseFloat(style.strokeWidth) > 0) add(style.stroke)
      continue
    }
    add(style.backgroundColor)
    for (const side of ["top", "right", "bottom", "left"]) if (parseFloat(style.getPropertyValue(`border-${side}-width`)) > 0) add(style.getPropertyValue(`border-${side}-color`))
    if ([...element.childNodes].some((child) => child instanceof Text && child.data.trim())) add(style.color)
  }
  return [...found].join(" ")
}

/** `rgb(…)` as `#rrggbb`, or `#rrggbbaa` when it is see-through. */
function toHex(color: string): string {
  const [r = 0, g = 0, b = 0, a = 1] = (color.match(/[\d.]+/g) ?? []).map(Number)
  const hex = (value: number) => Math.round(value).toString(16).padStart(2, "0")
  return `#${hex(r)}${hex(g)}${hex(b)}${a < 1 ? hex(a * 255) : ""}`
}
