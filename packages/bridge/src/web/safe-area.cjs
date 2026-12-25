/**
 * Expo Router tells every web screen that it has no safe areas. Here the page stands in for a phone, so the app gets the
 * provider it has on a phone, starting from the frame's measurements so nothing moves after the first drawing.
 */
const React = require("react")
const { SafeAreaProvider } = require("react-native-safe-area-context")
const { initialWindowMetrics } = require("./initial-window.cjs")

exports.__esModule = true
exports.SafeAreaProvider = ({ initialSafeAreaInsets, ...props }) => React.createElement(SafeAreaProvider, { ...props, initialMetrics: initialWindowMetrics })
