/**
 * The Metro config Expo loads instead of the app's, through `EXPO_OVERRIDE_METRO_CONFIG`. It loads the app's own config
 * and wraps the few settings Splay needs, so everything the app set up still applies.
 */
import { createHash } from "node:crypto"
import fs from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { readInsideEnv, type InsideEnv } from "./env.ts"
import { WebResolver } from "./resolver.ts"

type MetroConfig = Record<string, any>

/** Loads the app's Metro config the way Metro would, and wraps it. */
class AppMetroConfig {
  readonly #env: InsideEnv
  readonly #require: NodeJS.Require

  constructor(env: InsideEnv) {
    this.#env = env
    this.#require = createRequire(path.join(env.projectRoot, "package.json"))
  }

  /** The app's config with Splay's worker, resolver and folders. */
  async build(): Promise<MetroConfig> {
    const config = await this.#load()
    const { webDeps, generated, assets, projectRoot } = this.#env

    // Metro only follows files in folders it watches
    const watchFolders = [...new Set([projectRoot, ...(config.watchFolders ?? []), generated, webDeps])].filter((folder) => fs.existsSync(folder))

    // Part of Metro's cache key, so a new version of Splay never reads an old one's output. The folder is in it because
    // Expo Router's list of screens is written into its own file, which two apps with linked packages have in common
    const worker = path.join(assets, "worker.cjs")
    const version = createHash("sha1").update(fs.readFileSync(worker)).update(projectRoot).digest("hex")

    return {
      ...config,
      watchFolders,
      cacheVersion: `${config.cacheVersion ?? ""}:splay:${version}`,
      transformerPath: worker,
      transformer: { ...config.transformer, splayOriginalTransformer: config.transformerPath },
      resolver: { ...config.resolver, resolveRequest: new WebResolver(this.#env, config.resolver?.resolveRequest).resolve },
    }
  }

  /** The app's config file, a function or an object, over Expo's defaults. */
  async #load(): Promise<MetroConfig> {
    const { getDefaultConfig } = this.#require("expo/metro-config")
    const defaults = getDefaultConfig(this.#env.projectRoot)
    const file = this.#find()
    if (!file) return defaults

    let loaded = file.endsWith(".mjs") ? await import(pathToFileURL(file).href) : this.#require(file)
    loaded = loaded?.default ?? loaded
    const own = await (typeof loaded === "function" ? loaded(defaults) : loaded)

    // A partial config is allowed, so fill in what it leaves out
    const parts = ["resolver", "transformer", "serializer", "server", "watcher"]
    return { ...defaults, ...own, ...Object.fromEntries(parts.map((part) => [part, { ...defaults[part], ...own?.[part] }])) }
  }

  /** The nearest config file, from the app's folder up to the monorepo root. */
  #find(): string | null {
    let folder = this.#env.projectRoot
    for (;;) {
      for (const base of ["metro.config", ".config/metro"]) {
        for (const extension of ["js", "cjs", "mjs", "ts", "cts", "json"]) {
          const file = path.join(folder, `${base}.${extension}`)
          if (fs.existsSync(file)) return file
        }
      }
      if (folder === this.#env.guardRoot || path.dirname(folder) === folder) return null
      folder = path.dirname(folder)
    }
  }
}

const env = readInsideEnv()
if (!env) throw new Error("This Metro config is only for Splay's preview.")
export default new AppMetroConfig(env).build()
