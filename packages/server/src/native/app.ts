import { existsSync, readdirSync, statSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { SplayError } from "../errors.ts"
import { run } from "../system/run.ts"
import { ProjectCheck } from "../system/check.ts"

const DEVICES = join(homedir(), "Library/Developer/CoreSimulator/Devices")
const EXPO_GO = "host.exp.Exponent"

/** How a project's app is opened on a simulator: which installed app shows it, and through which links. */
export interface NativeApp {
  /** The app that will show it: the project's own development build, or Expo Go. */
  bundleId: string
  /** A built `.app` on this Mac to install when the simulator doesn't have it. */
  build: string
  /** The link scheme iOS must be told not to ask about. */
  scheme: string
  /** The link that loads the project, given Expo's address. */
  home(metroUrl: string): string
  /** The link to one path. */
  screen(metroUrl: string, path: string): string
}

/** The parts of the app's Expo config we need. */
interface ExpoConfig { name?: string; scheme?: string | string[]; sdkVersion?: string; ios?: { bundleIdentifier?: string } }

/** Works out how to run a project natively, using only builds that already exist on this Mac. */
export class NativeAppFinder {
  /** Finds the build, or says what to run to get one. `udid` is the simulator that will show it. */
  async find(root: string, udid: string): Promise<NativeApp> {
    const config = await this.config(root)
    if (!ProjectCheck.installed(root, "expo-dev-client")) return this.expoGo(root, config)

    // The project's own development build
    const bundleId = config.ios?.bundleIdentifier
    const scheme = [config.scheme].flat()[0]
    const again = `Run \`${ProjectCheck.inFolder(root, "npx expo run:ios")}\` once, then try again.`
    if (!bundleId || !scheme) throw new SplayError("The app's config has no iOS bundle identifier or link scheme, so Splay can't open it on a simulator.", "Set `scheme` and `ios.bundleIdentifier` in the app's config.")
    const build = await this.installedBuild(bundleId, udid)
    if (!build) throw new SplayError(`${config.name ?? "This app"} needs a development build to run on a simulator, and there isn't one on this Mac.`, again)
    return {
      bundleId,
      build,
      scheme,
      home: (metroUrl) => `${scheme}://expo-development-client/?url=${encodeURIComponent(metroUrl)}`,
      screen: (_, path) => `${scheme}://${path.startsWith("/") ? path : `/${path}`}`,
    }
  }

  private async expoGo(root: string, config: ExpoConfig): Promise<NativeApp> {
    // Expo's own tools keep the builds they download; each one runs a single SDK version
    const sdk = config.sdkVersion?.split(".")[0]
    const cache = join(homedir(), ".expo/ios-simulator-app-cache")
    const build = (existsSync(cache) ? readdirSync(cache) : []).filter((name) => name.startsWith(`Expo-Go-${sdk}.`) && name.endsWith(".app")).sort().at(-1)
    if (!build) throw new SplayError(`Expo Go for SDK ${sdk} isn't on this Mac.`, `Run \`${ProjectCheck.inFolder(root, "npx expo start --ios")}\` once. Expo downloads it, and Splay can use it from then on.`)
    const address = (metroUrl: string) => `exp://${new URL(metroUrl).host}`
    return { bundleId: EXPO_GO, build: join(cache, build), scheme: "exp", home: address, screen: (metroUrl, path) => `${address(metroUrl)}/--${path}` }
  }

  /** Asks the project's own Expo, so `app.config.ts` works as well as `app.json`. */
  private async config(root: string): Promise<ExpoConfig> {
    const expo = ProjectCheck.installed(root, "expo")
    const ran = await run(process.execPath, [join(expo ?? "", "bin/cli"), "config", "--json", "--type", "public"], { cwd: root, timeout: 30_000, env: { ...process.env, EXPO_NO_TELEMETRY: "1", EXPO_OFFLINE: "1" } })
    try {
      return JSON.parse(ran.stdout) as ExpoConfig
    } catch {
      throw new SplayError("Expo couldn't read this app's config.", ran.stderr.trim().split("\n").at(-1))
    }
  }

  /** A build of the app installed on any simulator, this one first, then the newest. Only read, never run in place. */
  private async installedBuild(bundleId: string, udid: string): Promise<string | undefined> {
    if (!existsSync(DEVICES)) return undefined
    const builds: { path: string; score: number }[] = []
    for (const device of readdirSync(DEVICES)) {
      const folder = join(DEVICES, device, "data/Containers/Bundle/Application")
      if (!existsSync(folder)) continue
      for (const container of readdirSync(folder)) {
        const inside = join(folder, container)
        const app = statSync(inside).isDirectory() ? readdirSync(inside).find((name) => name.endsWith(".app")) : undefined
        if (!app) continue
        const path = join(inside, app)
        const id = (await run("plutil", ["-extract", "CFBundleIdentifier", "raw", join(path, "Info.plist")])).stdout.trim()
        if (id === bundleId) builds.push({ path, score: device === udid ? Infinity : statSync(path).mtimeMs })
      }
    }
    return builds.sort((a, b) => b.score - a.score)[0]?.path
  }
}
