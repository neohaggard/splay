/** The four sides, in the names React Native uses. */
const sides = (prefix: string, suffix = ""): string[] => ["Top", "Right", "Bottom", "Left", "Start", "End"].map((side) => `${prefix}${side}${suffix}`)

/** Which narrower properties each shorthand covers. Setting the shorthand replaces them. */
const COVERS: Record<string, string[]> = {
  padding: ["paddingHorizontal", "paddingVertical", ...sides("padding")],
  paddingHorizontal: ["paddingLeft", "paddingRight", "paddingStart", "paddingEnd"],
  paddingVertical: ["paddingTop", "paddingBottom"],
  margin: ["marginHorizontal", "marginVertical", ...sides("margin")],
  marginHorizontal: ["marginLeft", "marginRight", "marginStart", "marginEnd"],
  marginVertical: ["marginTop", "marginBottom"],
  borderRadius: ["borderTopLeftRadius", "borderTopRightRadius", "borderBottomLeftRadius", "borderBottomRightRadius", "borderTopStartRadius", "borderTopEndRadius", "borderBottomStartRadius", "borderBottomEndRadius"],
  borderWidth: sides("border", "Width"),
  borderColor: sides("border", "Color"),
  gap: ["rowGap", "columnGap"],
  inset: ["top", "right", "bottom", "left"],
}

/** The narrower properties a property takes over when it is set. */
export function longhandsOf(prop: string): string[] {
  return COVERS[prop] ?? []
}

/** Style properties whose value is a colour. */
export function isColorProp(prop: string): boolean {
  return /color$/i.test(prop) || prop === "fill" || prop === "stroke"
}

/** The kind of token that suits a property. */
export function tokenGroupFor(prop: string): "color" | "space" | "radius" | "type" | "shadow" | "other" {
  if (isColorProp(prop)) return "color"
  if (/radius$/i.test(prop)) return "radius"
  if (/^(padding|margin)|gap$/i.test(prop) || /^(top|right|bottom|left|start|end|inset)$/.test(prop)) return "space"
  if (/^(font|lineHeight|letterSpacing)/.test(prop)) return "type"
  if (/shadow|elevation/i.test(prop)) return "shadow"
  return "other"
}

/** Plain words for a style property: `paddingHorizontal` → `horizontal padding`. */
export function propWords(prop: string): string {
  const known: Record<string, string> = {
    paddingHorizontal: "horizontal padding", paddingVertical: "vertical padding", marginHorizontal: "horizontal margin", marginVertical: "vertical margin",
    backgroundColor: "background", borderRadius: "corner radius", fontSize: "text size", fontWeight: "text weight", fontFamily: "font", color: "colour",
    flexDirection: "direction", justifyContent: "alignment", alignItems: "alignment", flexWrap: "wrapping", textAlign: "text alignment", rowGap: "row gap", columnGap: "column gap", zIndex: "stacking order",
  }
  const side = /^(padding|margin)(Top|Right|Bottom|Left|Start|End)$/.exec(prop)
  return known[prop] ?? (side ? `${(side[2] as string).toLowerCase()} ${side[1]}` : prop.replace(/([A-Z])/g, " $1").toLowerCase())
}
