/**
 * Stack screens as iOS presents them. On the web every screen fills the page, so sheets lose what makes them sheets and
 * large titles become small ones. This wraps the stack's view and changes only how each screen is drawn.
 */
const React = require("react")

const { useStatusBar } = require("./status-bar.cjs")

const h = React.createElement
const SHEETS = new Set(["modal", "pageSheet", "formSheet"])

/** The app's safe-area context, so a sheet's contents don't make room for a status bar they aren't under. */
function insetsContext() {
  try {
    return require("react-native-safe-area-context").SafeAreaInsetsContext
  } catch {
    return null
  }
}

/** How tall a sheet opens: a share of the screen, as tall as its contents, or the full page sheet. */
function sheetHeight({ presentation, sheetAllowedDetents: detents, sheetInitialDetentIndex: first }) {
  if (presentation !== "formSheet") return "calc(100% - 68px)"
  if (detents === "fitToContents") return undefined
  const list = Array.isArray(detents) ? detents : [1]
  const share = list[first === "last" ? list.length - 1 : (first ?? 0)] ?? 1
  return `calc((100% - 68px) * ${Math.min(1, Math.max(0.1, Number(share) || 1))})`
}

function Sheet({ options, title, onClose, children }) {
  const Insets = insetsContext()
  const { headerShown, headerLeft, headerRight, sheetGrabberVisible, sheetCornerRadius, contentStyle } = options
  const { StyleSheet, View } = require("react-native")
  const background = StyleSheet.flatten(contentStyle)?.backgroundColor
  const fits = sheetHeight(options) === undefined
  const bar = headerShown === false ? null : h("header", null, h("div", null, headerLeft?.({ canGoBack: true })), h("strong", null, title), h("div", null, headerRight?.({ canGoBack: true })))
  const body = h(View, { style: [{ flex: fits ? undefined : 1, minHeight: 0 }, contentStyle, { backgroundColor: undefined }] }, children)
  return h(
    "div",
    { "data-splay-sheet": "" },
    h("div", { "data-dim": "", onClick: onClose }),
    h(
      "section",
      { style: { height: sheetHeight(options), borderRadius: `${sheetCornerRadius ?? 38}px ${sheetCornerRadius ?? 38}px 0 0`, background: background && background !== "transparent" ? background : "var(--splay-sheet)" } },
      sheetGrabberVisible ? h("i") : null,
      bar,
      Insets ? h(Insets.Provider, { value: { top: 0, right: 0, bottom: parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--splay-inset-bottom")) || 0, left: 0 } }, body) : body,
    ),
  )
}

/** A large title that scrolls with the screen and hands over to the small one in the bar. */
function LargeTitle({ title, style, collapse, children }) {
  const label = React.useRef(null)
  const { StyleSheet } = require("react-native")
  const { color, fontFamily } = StyleSheet.flatten(style) ?? {}
  const onScroll = (event) => {
    const top = event.target.scrollTop ?? 0
    if (label.current && event.target.contains?.(event.currentTarget) !== true) {
      label.current.style.transform = `translateY(${-top}px)`
      collapse(top > 36)
    }
  }
  return h("div", { "data-splay-large-title": "", onScrollCapture: onScroll }, children, h("h1", { ref: label, style: { color, fontFamily } }, title))
}

/** The small title of a screen with a large one: only there once the large one has scrolled away. */
function SmallTitle({ watch, title, tintColor, style }) {
  const [shown, show] = React.useState(false)
  React.useEffect(() => watch(show), [watch])
  const { Text } = require("react-native")
  return h(Text, { numberOfLines: 1, style: [{ fontSize: 17, fontWeight: "600", color: tintColor, opacity: shown ? 1 : 0, transitionProperty: "opacity", transitionDuration: "150ms" }, style] }, title)
}

/** One channel per route for whether its large title has scrolled away. */
const channels = new Map()
function channel(key) {
  if (!channels.has(key)) {
    let tell = () => {}
    let last = false
    channels.set(key, { watch: (listener) => { tell = listener; listener(last) }, collapse: (value) => { if (value !== last) { last = value; tell(value) } } })
  }
  return channels.get(key)
}

/** The descriptor of a route, changed so the web stack draws it as iOS would. */
function asOnPhone(descriptor, isFirst) {
  const { options, navigation, render, route } = descriptor
  const title = typeof options.headerTitle === "string" ? options.headerTitle : (options.title ?? route?.name ?? "")

  // A sheet lies over the screen before it. The first screen has nothing under it.
  if (SHEETS.has(options.presentation) && !isFirst) {
    const close = () => navigation.goBack()
    return {
      ...descriptor,
      options: { ...options, presentation: "transparentModal", headerShown: false, contentStyle: { backgroundColor: "transparent" } },
      render: () => h(Sheet, { options, title, onClose: close }, render()),
    }
  }

  // Titles sit in the middle on iOS
  const centred = { ...options, headerTitleAlign: options.headerTitleAlign ?? "center" }
  const hasLargeTitle = (options.headerLargeTitleEnabled ?? options.headerLargeTitle) && options.headerShown !== false && title
  if (!hasLargeTitle || typeof options.headerTitle === "function") return { ...descriptor, options: centred }
  const { watch, collapse } = channel(route?.key ?? title)
  return {
    ...descriptor,
    options: { ...centred, headerTitle: ({ tintColor, style }) => h(SmallTitle, { watch, title, tintColor, style }) },
    render: () => h(LargeTitle, { title, style: options.headerLargeTitleStyle, collapse }, render()),
  }
}

/** How many stacks are around this one. The innermost screen decides the status bar. */
const Depth = React.createContext(2)

exports.adapt = (Original) => {
  function NativeStackView(props) {
    const { state, descriptors, describe } = props
    const depth = React.useContext(Depth)
    const focused = descriptors?.[state?.routes?.[state.index]?.key]?.options
    useStatusBar(focused?.statusBarStyle, focused?.statusBarHidden, depth)
    if (!state?.routes || !descriptors) return h(Original, props)
    const first = state.routes[0]?.key
    const changed = Object.fromEntries(Object.entries(descriptors).map(([key, descriptor]) => [key, asOnPhone(descriptor, key === first)]))
    const view = h(Original, { ...props, descriptors: changed, ...(describe ? { describe: (...args) => asOnPhone(describe(...args), false) } : {}) })
    return h(Depth.Provider, { value: depth + 1 }, view)
  }
  return NativeStackView
}
