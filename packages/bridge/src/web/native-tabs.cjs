/**
 * Expo Router's native tabs, drawn the way iOS draws them: a glass bar at the bottom with icons. Expo's own web version
 * puts a dark strip of words at the top, over the status bar.
 */
const React = require("react")
const { webName } = require("./symbols.cjs")

const h = React.createElement

/** A plain colour from an option that may be a string, or an object of states. */
const color = (value, state = "default") => (typeof value === "string" ? value : value && typeof value === "object" ? (value[state] ?? value.default) : undefined)

/** One tab's icon: a symbol, a picture, or nothing. */
function Icon({ source, tint }) {
  if (!source) return null
  if (source.sf || source.md) {
    const { SymbolView } = require("expo-symbols")
    return h(SymbolView, { name: { web: source.md ?? webName(typeof source.sf === "object" ? source.sf.name : source.sf) }, size: 25, tintColor: tint })
  }
  const { Image } = require("react-native")
  return source.src ? h(Image, { source: source.src, resizeMode: "contain", style: { width: 25, height: 25, tintColor: tint } }) : null
}

function Tab({ tab, active, tint, onPress }) {
  const { options } = tab
  const idle = color(options.iconColor) ?? "var(--splay-tab-idle)"
  const shade = active ? (color(options.selectedLabelStyle?.color) ?? tint ?? "var(--splay-ios-systemBlue)") : idle
  return h(
    "button",
    { role: "tab", "aria-selected": active, onClick: onPress, "data-active": active || undefined },
    h(Icon, { source: active ? (options.selectedIcon ?? options.icon) : options.icon, tint: active ? (color(options.selectedIconColor) ?? shade) : shade }),
    h("span", { style: { color: shade } }, options.title ?? tab.name),
    options.badgeValue ? h("i", null, options.badgeValue) : null,
  )
}

/** `Original` is used when a version of Expo Router passes something this one doesn't know. */
exports.adapt = (Original) => {
  function NativeTabsView(props) {
    if (!Array.isArray(props.tabs) || typeof props.tabs[0]?.contentRenderer !== "function") return h(Original, props)
    const { tabs, focusedIndex, tintColor } = props
    // A tab is drawn once it has been opened, and kept
    const seen = React.useRef(new Set())
    seen.current.add(tabs[focusedIndex]?.name)
    const select = (tab) => props.onTabChange?.({ selectedKey: tab.name, tabKey: tab.name, provenance: 0, isNativeAction: true })
    return h(
      "div",
      { "data-splay-tabs": "" },
      tabs.map((tab, index) => h("div", { key: tab.name, hidden: index !== focusedIndex, "data-content": "" }, seen.current.has(tab.name) ? tab.contentRenderer() : null)),
      props.hidden ? null : h("nav", { role: "tablist", "aria-label": "Main" }, tabs.filter((tab) => !tab.options.hidden).map((tab) => h(Tab, { key: tab.name, tab, active: tab === tabs[focusedIndex], tint: color(tintColor), onPress: () => select(tab) }))),
    )
  }
  return NativeTabsView
}
