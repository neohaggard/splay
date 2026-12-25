import type { ChildProcess } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { frameUrl } from "../address.ts"
import { BundleStore } from "./BundleStore.ts"
import { ExpoProcess } from "./ExpoProcess.ts"
import { FrameServer } from "./FrameServer.ts"
import { HotWatcher, readBuildError, type BuildError } from "./HotWatcher.ts"
import { PreviewError } from "./PreviewError.ts"
import { SeedStore } from "./SeedStore.ts"
import { WebDependencies } from "./WebDependencies.ts"
import { Workspace } from "./Workspace.ts"

export type PreviewStage = "reading" | "starting" | "bundling" | "ready"

export interface PreviewOptions {
  /** The app's folder. */
  root: string
  /** Port for `previewUrl`. The first free one from 4100 when left out. */
  port?: number
  /** Metro's workers. More start faster and use more memory. */
  maxWorkers?: number
  /** Where Splay keeps its files. `~/.splay` unless set, here or in `SPLAY_HOME`. */
  home?: string
  /** Folder with Splay's built files, for when this package has been bundled into another. */
  assets?: string
  onBoot?: (stage: PreviewStage, progress?: number, detail?: string) => void
  /** Called with each process as soon as it exists. Every one leads its own process group. */
  onProcess?: (child: ChildProcess) => void
  /** Called when Expo ends by itself, for example out of memory. Nothing works any more; stop this and start another. */
  onEnd?: () => void
  /** Called after each save: `null` when it compiled, or what is wrong. */
  onUpdate?: (error: BuildError | null) => void
}

/**
 * One app running for the canvas. `previewUrl` is where frames load from; build a frame's address with `frameUrl`.
 *
 * Nothing is written into the app's folder, and everything listens on this machine only.
 */
export class Preview {
  readonly previewUrl: string
  /** Expo's own server, which also answers iOS and Android. */
  readonly metroUrl: string
  readonly #expo: ExpoProcess
  readonly #server: FrameServer
  readonly #watcher: HotWatcher
  readonly #seed: SeedStore
  readonly #runFolder: string

  private constructor(parts: { expo: ExpoProcess; server: FrameServer; watcher: HotWatcher; seed: SeedStore; runFolder: string }) {
    this.previewUrl = `http://app.localhost:${parts.server.port}`
    this.metroUrl = parts.expo.url
    this.#expo = parts.expo
    this.#server = parts.server
    this.#watcher = parts.watcher
    this.#seed = parts.seed
    this.#runFolder = parts.runFolder
  }

  /** Starts the app and resolves once its bundle is built. Fails with a `PreviewError`. */
  static async start(options: PreviewOptions): Promise<Preview> {
    const { onBoot, onProcess } = options

    // Read the app and get a web renderer if it has none
    onBoot?.("reading")
    const workspace = new Workspace(options.root, options.home)
    const web = new WebDependencies(workspace)
    if (web.needed) onBoot?.("reading", undefined, "Downloading the web renderer (first time only)")
    await web.install(onProcess)

    // Start Expo
    onBoot?.("starting")
    const assets = await Preview.#assets(options.assets)
    // Listening first makes the port ours, and with it this run's folder
    const server = new FrameServer()
    await server.listen(options.port ?? 4100, options.port !== undefined)
    const inside = workspace.prepare(String(server.port), assets, web.folder)
    const expo = new ExpoProcess(workspace.app, inside, { port: server.port + 1, maxWorkers: options.maxWorkers ?? 3, ...(onProcess ? { onProcess } : {}), ...(options.onEnd ? { onEnd: options.onEnd } : {}) })
    const bundles = new BundleStore(expo)
    const seed = new SeedStore(workspace.folder)
    const watcher = new HotWatcher(expo, (error) => {
      bundles.clear()
      options.onUpdate?.(error)
    })
    server.serve({ expo, assets, bundles, seed, canvasKit: workspace.app.canvasKit, frameConfig: { root: workspace.app.root, canvasKit: workspace.app.canvasKit !== null } })

    try {
      await expo.start()

      // Build once before any frame asks
      onBoot?.("bundling", 0)
      const bundlePath = await server.loadPage()
      const bundle = await bundles.get(bundlePath, (done, total) => onBoot?.("bundling", total ? done / total : 0))
      if (bundle.status !== 200) {
        const error = readBuildError(JSON.parse(bundle.body.toString("utf8")) as Parameters<typeof readBuildError>[0])
        throw new PreviewError("The app doesn't compile for the web.", { detail: error.message, ...(error.file ? { hint: `The problem is in ${error.file}${error.line ? `, line ${error.line}` : ""}.` } : {}) })
      }
      watcher.watch(bundlePath)
      server.addFrameConfig({ lockedScheme: await Preview.#lockedScheme(expo) })
      server.open()
    } catch (error) {
      watcher.close()
      await Promise.all([expo.stop(), server.close()])
      throw error instanceof PreviewError ? error : new PreviewError("The preview couldn't start.", { detail: `${(error as Error).stack}\n${expo.output}` })
    }
    onBoot?.("ready", 1)
    return new Preview({ expo, server, watcher, seed, runFolder: path.dirname(inside.generated) })
  }

  /** The address for one frame. Two frames with different names never share storage. */
  frameUrl(frame: string, screenPath: string, options?: { over?: string }): string { return frameUrl(this.previewUrl, frame, screenPath, options) }

  /** What Expo last printed, for a details view. */
  get log(): string { return this.#expo.output }

  // ---------- Saved state ---------- //

  /** Whether frames start from captured storage. */
  get hasSeed(): boolean { return this.#seed.version !== null }

  /** Gives every frame the storage captured from one of them (`FrameClient.capture`). Frames use it from their next load. */
  setSeed(seed: unknown): void { this.#seed.save(seed) }

  // ---------- End ---------- //

  /** Ends the app's processes and removes this run's files. */
  async stop(): Promise<void> {
    this.#watcher.close()
    await this.#server.close()
    await this.#expo.stop()
    fs.rmSync(this.#runFolder, { recursive: true, force: true })
  }

  // ---------- Setup ---------- //

  /** Splay's built files. Run from source, they are built on the spot so they are never stale. */
  static async #assets(given?: string): Promise<string> {
    if (given) return given
    const here = fileURLToPath(import.meta.url)
    const packageFolder = path.resolve(path.dirname(here), "../..")
    if (here.endsWith(".ts") && fs.existsSync(path.join(packageFolder, "build.mjs"))) {
      const { buildAssets } = (await import(/* @vite-ignore */ pathToFileURL(path.join(packageFolder, "build.mjs")).href)) as { buildAssets: () => Promise<{ outdir: string }> }
      return (await buildAssets()).outdir
    }
    throw new PreviewError("Splay's preview files are missing.", { hint: "Reinstall Splay." })
  }

  /** The one scheme an app allows, when its config fixes it. Such an app looks the same in dark mode on a phone too. */
  static async #lockedScheme(expo: ExpoProcess): Promise<"light" | "dark" | null> {
    try {
      const manifest = await fetch(expo.url, { headers: { "expo-platform": "ios", accept: "application/json", ...expo.headers }, signal: AbortSignal.timeout(10_000) }).then((r) => r.json()) as { extra?: { expoClient?: { userInterfaceStyle?: string } } }
      const style = manifest.extra?.expoClient?.userInterfaceStyle ?? "light"
      return style === "light" || style === "dark" ? style : null
    } catch {
      return null
    }
  }
}
