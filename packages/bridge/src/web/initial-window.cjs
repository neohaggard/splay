/** The phone's measurements, for apps that read them before anything has drawn. The library has none on the web. */
const read = (side) => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(`--splay-inset-${side}`)) || 0

exports.__esModule = true
exports.initialWindowMetrics = {
  frame: { x: 0, y: 0, width: innerWidth, height: innerHeight },
  insets: { top: read("top"), right: read("right"), bottom: read("bottom"), left: read("left") },
}
exports.initialWindowSafeAreaInsets = exports.initialWindowMetrics.insets
