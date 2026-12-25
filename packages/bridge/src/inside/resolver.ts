import { createHash } from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import type { InsideEnv } from "./env.ts"

type Resolution = { type: string; filePath?: string }
interface Context { originModulePath: string; customResolverOptions?: { environment?: string }; resolveRequest: Resolve; [key: string]: unknown }
type Resolve = (context: Context, name: string, platform: string | null) => Resolution

/** Packages with native code that are known to run on the web, so they are never wrapped. */
const RUNS_ON_WEB = /^(react-native(-web|-reanimated|-worklets|-gesture-handler|-screens|-safe-area-context|-svg)?|expo|expo-router|expo-modules-core|@expo\/(metro-runtime|log-box))$/

/** Libraries that put themselves inside react-native-web. They import it while it is still loading, so they get it as it is. */
const PART_OF_WEB_RENDERER = /[\\/]node_modules[\\/](react-native-web|uniwind|nativewind|react-native-css-interop)[\\/]/

/**
 * Decides what each import becomes in the browser. It sits around the app's own resolver and only steps in where the
 * web build would otherwise fail or crash:
 *
 * - `react-dom` and `react-native-web` come from Splay's cache when the app has none, sharing the app's single React;
 * - `react-native` gains the iOS-only names that the web version leaves out;
 * - tabs, sheets, large titles and icons that iOS draws natively are drawn to look like it;
 * - packages with native code are loaded inside a `try`, and become a labelled placeholder if they throw;
 * - Expo's error overlay and loading button are left out, because Splay shows errors on the canvas.
 */
export class WebResolver {
  readonly #env: InsideEnv
  readonly #appResolve: Resolve | undefined
  /** Folder to the native package it belongs to, or null. */
  readonly #native = new Map<string, { name: string } | null>()

  constructor(env: InsideEnv, appResolve: Resolve | undefined) {
    this.#env = env
    this.#appResolve = appResolve
    fs.mkdirSync(env.generated, { recursive: true })
  }

  /** The function for Metro's `resolver.resolveRequest`. */
  readonly resolve: Resolve = (context, name, platform) => {
    const upstream = context.resolveRequest
    const isBrowser = platform === "web" && !["node", "react-server"].includes(context.customResolverOptions?.environment ?? "")
    if (!isBrowser) return this.#appResolve ? this.#appResolve(context, name, platform) : upstream(context, name, platform)

    // The error overlay
    if (/^@expo\/log-box(\/|$)|^@expo\/metro-runtime\/error-overlay/.test(name)) return this.#file(this.#asset("silent.cjs"))

    // The app's resolver sees a fallback underneath it, so styling libraries can still wrap what we supply
    const base: Resolve = (ctx, request, target) => this.#withFallback(upstream, ctx, request, target)
    const isOurs = this.#isInside(context.originModulePath, this.#env.generated)
    const resolution = this.#appResolve && !isOurs
      ? this.#appResolve({ ...context, resolveRequest: base }, name, platform)
      : base(context, name, platform)
    return this.#wrap(context, name, resolution)
  }

  // ---------- Missing packages ---------- //

  /** Resolves normally, then from Splay's cache, then to a placeholder when the import came from a package. */
  #withFallback(upstream: Resolve, context: Context, name: string, platform: string | null): Resolution {
    const { webDeps, generated, projectRoot, supplied } = this.#env
    const asApp = { ...context, originModulePath: path.join(projectRoot, "package.json") }

    // The web renderer, when the app doesn't have its own. Asked for by full path, because Expo's own lookup may find a
    // copy some other package brought, at another version. Expo turns `react-native` into it further down.
    const request = /^react-native(\/index)?$/.test(name) ? "react-native-web" : name
    if (supplied.some((item) => request === item || request.startsWith(`${item}/`))) {
      return upstream(context, path.join(webDeps, "node_modules", request), platform)
    }

    // Splay's own modules import as the app would. Its cache does too for React, so there is only ever one, and for
    // whatever the app's compiler adds to a file.
    const isGenerated = this.#isInside(context.originModulePath, generated)
    if (isGenerated || this.#isInside(context.originModulePath, webDeps)) {
      const attempts = isGenerated || /^react(-dom)?(\/|$)/.test(name) ? [asApp, context] : [context, asApp]
      for (const attempt of attempts) {
        try {
          return upstream(attempt, name, platform)
        } catch (error) {
          if (!this.#isResolutionError(error)) throw error
        }
      }
    }

    try {
      return upstream(context, name, platform)
    } catch (error) {
      // A package reaching for something only native has. The app's own mistakes stay errors.
      if (!this.#isResolutionError(error)) throw error
      if (!isGenerated && !/[\\/]node_modules[\\/]/.test(context.originModulePath) && !name.startsWith("react-native/")) throw error
      const owner = this.#packageOf(context.originModulePath)?.name
      return this.#placeholder(name.startsWith("react-native/") && owner ? owner : name, "it is not part of the web build")
    }
  }

  /** Whether an error means "no such module", from any version of Metro or Expo. */
  #isResolutionError(error: unknown): boolean {
    const { name, constructor, message } = error as Error
    return /FailedToResolve|UnableToResolve/.test(`${name} ${constructor?.name}`) || /Unable to resolve|could not be resolved|native-only module/i.test(message ?? "")
  }

  // ---------- Wrapping what resolved ---------- //

  /** Puts a wrapper around `react-native` and around packages with native code. */
  #wrap(context: Context, name: string, resolution: Resolution): Resolution {
    const file = resolution.filePath
    if (resolution.type !== "sourceFile" || !file || this.#isInside(context.originModulePath, this.#env.generated)) return resolution

    // The second name is what Expo's compiler writes for anything it can't map to one component
    const isReactNative = /^react-native(-web\/dist\/index)?$/.test(name)

    // Uniwind replaces react-native-web's components with its own, which read react-native-web while it is still loading
    if (isReactNative && /[\\/]node_modules[\\/]uniwind[\\/]/.test(context.originModulePath)) return this.#direct(file) ?? resolution

    // Expo's own button over the bottom corner
    if (/[\\/]expo[\\/](src|build)[\\/]environment[\\/]DevLoadingView(\.web)?\.[jt]sx?$/.test(file)) return this.#file(this.#asset("nothing.cjs"))

    // `react-native`, plus the names only iOS has.
    if (isReactNative && !PART_OF_WEB_RENDERER.test(context.originModulePath)) {
      return this.#generate(
        `react-native-${this.#hash(file)}`,
        `module.exports = require(${JSON.stringify(this.#asset("react-native-extras.cjs"))}).extend(require(${JSON.stringify(file)}));\n`,
      )
    }

    // Native tabs, which Expo draws as a strip at the top on the web
    if (/[\\/]expo-router[\\/]build[\\/]native-tabs[\\/]NativeTabsView\.web\.js$/.test(file)) {
      return this.#generate("native-tabs-view", `const original = require(${JSON.stringify(file)});\nmodule.exports = { __esModule: true, NativeTabsView: require("./native-tabs.cjs").adapt(original.NativeTabsView) };\n`)
    }

    // Stack screens, where every sheet fills the page on the web
    if (/[\\/]native-stack[\\/](lib[\\/]module[\\/])?views[\\/]NativeStackView\.js$/.test(file)) {
      return this.#generate(`native-stack-view-${this.#hash(file)}`, `const original = require(${JSON.stringify(file)});\nmodule.exports = { ...original, __esModule: true, NativeStackView: require("./native-stack.cjs").adapt(original.NativeStackView) };\n`)
    }

    // Safe areas, which Expo Router sets to nothing on the web
    if (/[\\/]expo-router[\\/]build[\\/]SafeAreaProvider\.js$/.test(file)) return this.#file(this.#asset("safe-area.cjs"))

    if (/[\\/]react-native-safe-area-context[\\/]lib[\\/]\w+[\\/]InitialWindow\.js$/.test(file)) return this.#file(this.#asset("initial-window.cjs"))

    // The status bar's colour, which the web versions ignore
    if (/[\\/](expo-status-bar[\\/]build[\\/]StatusBar(\.web)?|react-native-web[\\/]dist([\\/]cjs)?[\\/]exports[\\/]StatusBar[\\/]index)\.js$/.test(file)) return this.#file(this.#asset("status-bar.cjs"))

    // Tab icons, which Expo only reads on phones
    const iosIcons = file.replace(/([\\/]native-tabs[\\/]utils[\\/]optionsIconConverter)\.js$/, "$1.ios.js")
    if (iosIcons !== file && fs.existsSync(iosIcons)) return this.#file(iosIcons)

    // A package with native code, imported from outside itself
    if (!/\.[cm]?[jt]sx?$/.test(file)) return resolution
    const target = this.#packageOf(file)
    if (!target || RUNS_ON_WEB.test(target.name) || this.#packageOf(context.originModulePath)?.name === target.name) return resolution
    return this.#generate(
      `${target.name.replace(/[^\w-]+/g, "_")}-${this.#hash(file)}`,
      `let loaded;\ntry { loaded = require(${JSON.stringify(file)}); }\n` +
        `catch (error) { loaded = require(${JSON.stringify(this.#asset("native-only.cjs"))}).nativeOnly(${JSON.stringify(target.name)}, error); }\n` +
        (target.name === "expo-symbols" ? `module.exports = require("./symbols.cjs").adapt(loaded);\n` : `module.exports = loaded;\n`),
    )
  }

  /** react-native-web with each export loaded on its own when it is read, so a circular import never finds one missing. */
  #direct(index: string): Resolution | null {
    const names = [...fs.readFileSync(index, "utf8").matchAll(/export \{ default as (\w+) \} from '\.\/([^']+)'/g)]
    if (!names.length) return null
    const getters = names.map(([, name, file]) => `  get ${name}() { return require(${JSON.stringify(path.join(path.dirname(index), file!, "index.js"))}).default; },`)
    return this.#generate("react-native-direct", `module.exports = {\n  __esModule: true,\n${getters.join("\n")}\n};\n`)
  }

  /** The nearest package that contains native code, or null. The app itself has native folders too, and never counts. */
  #packageOf(file: string): { name: string } | null {
    const folder = path.dirname(file)
    const known = this.#native.get(folder)
    if (known !== undefined) return known

    let found: { name: string } | null = null
    const { projectRoot, guardRoot } = this.#env
    const manifest = path.join(folder, "package.json")
    const isLocalModule = fs.existsSync(path.join(folder, "expo-module.config.json"))
    if (folder !== projectRoot && folder !== guardRoot && path.dirname(folder) !== folder) {
      const name = this.#nameIn(manifest)
      if (isLocalModule || name) found = isLocalModule || this.#hasNativeCode(folder) ? { name: name ?? path.basename(folder) } : null
      else found = this.#packageOf(folder)
    }
    this.#native.set(folder, found)
    return found
  }

  /** Whether a package folder ships iOS or Android code. */
  #hasNativeCode(folder: string): boolean {
    return ["ios", "android", "react-native.config.js"].some((entry) => fs.existsSync(path.join(folder, entry))) ||
      fs.readdirSync(folder).some((entry) => entry.endsWith(".podspec"))
  }

  /** The `name` in a package.json. Nested ones used only to set `type` have none. */
  #nameIn(manifest: string): string | null {
    try {
      return (JSON.parse(fs.readFileSync(manifest, "utf8")) as { name?: string }).name ?? null
    } catch {
      return null
    }
  }

  // ---------- Files ---------- //

  /** A module that stands in for one that can't exist on the web. */
  #placeholder(name: string, reason: string): Resolution {
    return this.#generate(
      `missing-${name.replace(/[^\w-]+/g, "_")}`,
      `module.exports = require(${JSON.stringify(this.#asset("native-only.cjs"))}).nativeOnly(${JSON.stringify(name)}, new Error(${JSON.stringify(reason)}));\n`,
    )
  }

  /** Writes a small module where Metro can see it, only when it changed. */
  #generate(name: string, source: string): Resolution {
    const file = path.join(this.#env.generated, `${name}.js`)
    if (!fs.existsSync(file) || fs.readFileSync(file, "utf8") !== source) fs.writeFileSync(file, source)
    return this.#file(file)
  }

  /** One of Splay's own browser modules, which are copied beside the generated ones before Expo starts. */
  #asset(name: string): string { return path.join(this.#env.generated, name) }
  #file(filePath: string): Resolution { return { type: "sourceFile", filePath } }
  #hash(text: string): string { return createHash("sha1").update(text).digest("hex").slice(0, 10) }
  #isInside(file: string, folder: string): boolean { return file.startsWith(folder + path.sep) }
}
