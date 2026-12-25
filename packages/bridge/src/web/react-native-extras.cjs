/**
 * Adds to react-native-web the names that apps use on iOS and that it leaves out. Without them a screen that asks for a
 * system colour would crash instead of showing one.
 */
const { nativeOnly } = require("./native-only.cjs")

/** The frame gives each of these variables its light and dark iOS value. */
const PlatformColor = (...names) => `var(--splay-ios-${String(names[0] ?? "label").replace(/Color$/, "")}, #808080)`

/** A colour with a light and a dark value, as a variable the frame switches. */
const DynamicColorIOS = ({ light, dark }) => globalThis.__SPLAY__?.dynamicColor?.(light, dark) ?? light

const quiet = () => {}
const view = (name) => nativeOnly("react-native", new Error("it is a native view"))[name]

/** Everything added, made only when it is asked for. */
const extras = {
  PlatformColor: () => PlatformColor,
  DynamicColorIOS: () => DynamicColorIOS,
  requireNativeComponent: () => (name) => view(name),
  codegenNativeComponent: () => (name) => view(name),
  TurboModuleRegistry: () => ({ get: () => null, getEnforcing: (name) => { throw new Error(`${name} only exists on a phone`) } }),
  ActionSheetIOS: () => ({ showActionSheetWithOptions: quiet, showShareActionSheetWithOptions: quiet, dismissActionSheet: quiet }),
  ToastAndroid: () => ({ show: quiet, showWithGravity: quiet, showWithGravityAndOffset: quiet, SHORT: 0, LONG: 1, TOP: 0, BOTTOM: 1, CENTER: 2 }),
  PermissionsAndroid: () => ({ PERMISSIONS: {}, RESULTS: { GRANTED: "granted", DENIED: "denied", NEVER_ASK_AGAIN: "never_ask_again" }, check: async () => false, request: async () => "denied", requestMultiple: async () => ({}) }),
  Settings: () => ({ get: () => undefined, set: quiet, watchKeys: () => 0, clearWatch: quiet }),
  DevSettings: () => ({ addMenuItem: quiet, reload: () => location.reload() }),
  InputAccessoryView: () => () => null,
  DrawerLayoutAndroid: () => view("DrawerLayoutAndroid"),
}

exports.extend = (reactNative) => {
  const { __esModule, ...descriptors } = Object.getOwnPropertyDescriptors(reactNative)
  const extended = Object.defineProperties({}, { ...descriptors, __esModule: { value: true } })
  for (const name in extras) {
    if (name in reactNative) continue
    let value
    Object.defineProperty(extended, name, { enumerable: true, configurable: true, get: () => (value ??= extras[name]()) })
  }
  return extended
}
