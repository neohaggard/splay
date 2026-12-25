/**
 * What the app asks of the status bar. The web has none, so its libraries drop these requests; here they decide whether
 * the clock is dark or light. The newest `<StatusBar>` wins, and a screen's own `statusBarStyle` wins over that, as on iOS.
 */
const React = require("react")

const requests = []
const settle = () => {
  const [top] = [...requests].sort((a, b) => b.level - a.level)
  const style = top?.style?.replace("-content", "")
  if (style) document.documentElement.dataset.splayStatus = style
  else delete document.documentElement.dataset.splayStatus
  if (top?.hidden) document.documentElement.dataset.splayStatusHidden = ""
  else delete document.documentElement.dataset.splayStatusHidden
}

/** Holds one request for as long as the component using it is on screen. */
const useStatusBar = (style, hidden, level) => {
  React.useLayoutEffect(() => {
    if (!style && !hidden) return undefined
    const request = { style, hidden, level }
    requests.unshift(request)
    settle()
    return () => { requests.splice(requests.indexOf(request), 1); settle() }
  }, [style, hidden, level])
}

/** The two libraries' component: `style` is Expo's name for it, `barStyle` is React Native's. */
function StatusBar({ style, barStyle, hidden }) {
  useStatusBar(style ?? barStyle ?? "auto", hidden, 1)
  return null
}

/** A change made by calling a function lasts until the next one. */
const lasting = { style: undefined, hidden: undefined, level: 0 }
const set = (change) => {
  Object.assign(lasting, change)
  if (!requests.includes(lasting)) requests.push(lasting)
  settle()
}
const setStyle = (style) => set({ style })
const setHidden = (hidden) => set({ hidden })
Object.assign(StatusBar, {
  currentHeight: undefined, setStyle, setBarStyle: setStyle, setHidden, setBackgroundColor() {}, setTranslucent() {}, setNetworkActivityIndicatorVisible() {},
  getVerticalBarEdgeIOS: () => null, setVerticalBarBehaviorIOS() {}, pushStackEntry: (props) => props, popStackEntry() {}, replaceStackEntry: (_, props) => props,
})

module.exports = { __esModule: true, default: StatusBar, StatusBar, useStatusBar, setStatusBarStyle: setStyle, setStatusBarHidden: setHidden, useVerticalBarEdgeIOS: () => null }
