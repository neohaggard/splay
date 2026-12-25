/**
 * Metro's transform worker, wrapped. It edits the source text and then hands over to the worker the app would have used,
 * so NativeWind, Uniwind, the React Compiler and custom Babel setups all behave exactly as they do without Splay.
 */
import path from "node:path"
import { Stamper } from "./stamp.ts"

interface TransformerConfig { splayOriginalTransformer: string; [key: string]: unknown }
interface TransformOptions { platform?: string; type?: string; customTransformOptions?: { environment?: string } }
interface OriginalWorker {
  transform(config: unknown, root: string, file: string, data: Buffer, options: TransformOptions): Promise<unknown>
  getCacheKey?(config: unknown): string
}

const stamper = new Stamper()

/** Loads the worker the app's own config asked for. */
function original(config: TransformerConfig): OriginalWorker {
  return require(config.splayOriginalTransformer) as OriginalWorker
}

/**
 * Methods iOS has and react-native-web leaves out of APIs it does provide. An app that calls one would otherwise lose
 * its whole screen to a TypeError. Keyed by the file in `react-native-web/dist/exports`; each default export is a plain object
 * or class of the same name.
 */
const MISSING_METHODS: Record<string, string> = {
  AccessibilityInfo:
    "const no = async () => false; const quiet = () => {}; for (const name of ['isReduceTransparencyEnabled', 'isBoldTextEnabled', 'isGrayscaleEnabled', " +
    "'isInvertColorsEnabled', 'isDarkerSystemColorsEnabled', 'isHighTextContrastEnabled', 'prefersCrossFadeTransitions', 'isAccessibilityServiceEnabled']) api[name] ??= no; " +
    "for (const name of ['announceForAccessibilityWithOptions', 'sendAccessibilityEvent', 'setAccessibilityFocus']) api[name] ??= quiet; " +
    "api.getRecommendedTimeoutMillis ??= async (time) => time;",
  Appearance: "api.setColorScheme ??= (scheme) => globalThis.__SPLAY__?.setAppScheme?.(scheme);",
  Linking: "api.openSettings ??= async () => {}; api.sendIntent ??= async () => {};",
  Keyboard: "api.metrics ??= () => undefined; api.scheduleLayoutAnimation ??= () => {};",
}

/** Applies Splay's text edits for the browser bundle. Files from packages are only changed where they read safe areas. */
function edit(source: string, file: string): string {
  const isPackage = /(^|[\\/])node_modules[\\/]/.test(file)
  let out = isPackage || !/\.[cm]?[jt]sx?$/.test(file) ? source : stamper.stamp(source, file.split(path.sep).join("/"))

  // Safe areas come from the browser, which has none. The frame sets these variables to an iPhone's.
  if (out.includes("safe-area-inset-")) {
    out = out.replace(/\$\{[^}]*\}\(safe-area-inset-\$\{(\w+)\}\)/g, "var(--splay-inset-${$1}, 0px)")
    out = out.replace(/env\(\s*safe-area-inset-(top|right|bottom|left)\s*(,[^)]*)?\)/g, "var(--splay-inset-$1, 0px)")
  }

  // Fill in what iOS has
  const api = isPackage && /react-native-web[\\/]dist[\\/]exports[\\/](\w+)[\\/]index\.js$/.exec(file)?.[1]
  if (api && MISSING_METHODS[api]) out = out.replace(/export default (new )?(\w+)(\(\))?;/, (_, make, name, call) => `const splayApi = ${make ?? ""}${name}${call ?? ""}; { const api = splayApi; ${MISSING_METHODS[api]} } export default splayApi;`)

  // iOS makes room for bars around a scroll view that asks it to. The frame measures the bars and sets the padding.
  if (api === "ScrollView") {
    out = out.replace("export default ForwardedScrollView;", `const SplayScrollView = React.forwardRef((props, ref) => React.createElement(ForwardedScrollView, { ...props, ref,
      ...(props.contentInsetAdjustmentBehavior === "automatic" && !props.horizontal ? { dataSet: { ...props.dataSet, splayInset: "" } } : {}) }));
      SplayScrollView.displayName = "ScrollView"; export default SplayScrollView;`)
  }

  // Lets the frame move between screens without reloading
  if (isPackage && /expo-router[\\/](build|src)[\\/]imperative-api\.[jt]sx?$/.test(file)) {
    out += "\n;globalThis.__SPLAY__ && (globalThis.__SPLAY__.router = exports.router);"
  }
  return out
}

/** Metro's entry point for one file. */
export function transform(config: TransformerConfig, root: string, file: string, data: Buffer, options: TransformOptions): Promise<unknown> {
  const inBrowser = options.platform === "web" && options.type !== "asset" && !["node", "react-server"].includes(options.customTransformOptions?.environment ?? "")
  if (inBrowser && /\.([cm]?[jt]sx?|css|scss|sass)$/.test(file)) {
    const source = data.toString("utf8")
    const edited = edit(source, file)
    if (edited !== source) data = Buffer.from(edited)
  }
  return original(config).transform(config, root, file, data, options)
}

/** Metro's cache key for the app's worker. Splay's own part is in the config's `cacheVersion`. */
export function getCacheKey(config: TransformerConfig): string {
  return original(config).getCacheKey?.(config) ?? ""
}
