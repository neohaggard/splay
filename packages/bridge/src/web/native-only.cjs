/**
 * Stands in for a package that only exists on a phone. Its components draw a labelled box, and its functions do nothing,
 * so the rest of the screen still renders and says honestly what is missing.
 */
const React = require("react")

/** One stand-in per name, so React sees the same component type on every render. */
const known = new Map()

/** Tells the frame what is missing, and whether it is on screen. */
function report(module, name, reason, shown) {
  globalThis.__SPLAY__?.nativeOnly?.({ module, name, reason, shown })
}

/** Draws what a native view would have filled. Wrappers keep their children, so nothing inside them is lost. */
function makeComponent(module, name, reason) {
  function NativeOnly({ style, children }) {
    const { View, Text } = require("react-native")
    React.useEffect(() => report(module, name, reason, true), [])
    const hasChildren = React.Children.count(children) > 0
    if (/(Provider|Context|Boundary|Root|Host|Group)$/.test(name) && hasChildren) return children
    const box = {
      borderWidth: 1, borderStyle: "dashed", borderColor: "rgba(127,127,140,0.55)", borderRadius: 10, overflow: "hidden",
      ...(hasChildren ? {} : { minHeight: 44, minWidth: 44, padding: 10, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(127,127,140,0.10)" }),
    }
    const label = React.createElement(
      Text,
      { numberOfLines: 2, style: { fontSize: 11, lineHeight: 14, fontWeight: "500", color: "rgb(118,118,130)", textAlign: "center", ...(hasChildren ? { padding: 4 } : {}) } },
      `Native only: ${name}`,
    )
    return React.createElement(View, { style: [box, typeof style === "function" ? undefined : style] }, hasChildren ? children : null, label)
  }
  NativeOnly.displayName = `NativeOnly(${name})`
  return NativeOnly
}

/** A value that survives being called, read, constructed, awaited and spread. */
function inert(module, name, reason) {
  const key = `${module}\0${name}`
  if (known.has(key)) return known.get(key)
  const isComponent = /^[A-Z]/.test(name) && !/^[A-Z0-9_]+$/.test(name)
  const target = isComponent ? makeComponent(module, name, reason) : function () {}
  const proxy = new Proxy(target, {
    get(_, property) {
      if (property === "__esModule") return true
      if (property === "then" || property === "$$typeof") return undefined
      if (property === Symbol.toPrimitive) return () => ""
      if (property === Symbol.iterator) return function* () {}
      if (typeof property === "symbol" || property in target) return target[property]
      if (/^(defaultProps|propTypes|contextTypes|childContextTypes|getDerivedStateFromProps|compare|render)$/.test(property)) return undefined
      return inert(module, property === "default" ? name : property, reason)
    },
    apply: (_, self, args) => (isComponent ? target.apply(self, args) : inert(module, "result", reason)),
    construct: () => inert(module, "result", reason),
  })
  known.set(key, proxy)
  return proxy
}

/** The stand-in for a whole package. */
exports.nativeOnly = (module, error) => {
  const reason = String(error?.message ?? error).split("\n")[0]
  report(module, module, reason, false)
  const short = module.split("/").pop().replace(/^(react-native|expo)-/, "")
  return inert(module, short.replace(/(^|-)(\w)/g, (_, __, letter) => letter.toUpperCase()), reason)
}
