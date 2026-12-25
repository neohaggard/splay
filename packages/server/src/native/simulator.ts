import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { Api, NativeDevice } from "@splay/protocol"
import { SplayError } from "../errors.ts"
import type { ProcessKeeper } from "../system/processes.ts"
import { run } from "../system/run.ts"
import { NativeAppFinder, type NativeApp } from "./app.ts"

/** A simulator Splay started is shut down after this long without a picture, since each one holds a lot of memory. */
const IDLE = 10 * 60_000

/** How long a first native bundle may take on a large app. */
const BUNDLE = 4 * 60_000

/** What to capture. */
export interface CaptureRequest { root: string; metroUrl: string; path: string; udid?: string }

/**
 * Shows screens on the iOS Simulator and photographs them. Splay only ever uses simulators it booted itself: one that
 * is already running belongs to someone's other work, so it is listed with a reason and refused, and never shut down.
 */
export class Simulator {
  private readonly finder = new NativeAppFinder()
  /** Simulators we booted, with the Expo address each one's app was loaded from. */
  private readonly ours = new Map<string, { loadedFrom?: string }>()
  private queue: Promise<unknown> = Promise.resolve()
  private idle?: NodeJS.Timeout

  constructor(private readonly keeper: ProcessKeeper) {}

  /** What can be used, and when nothing can, why. */
  async status(): Promise<Api["native.status"]["out"]> {
    if (process.platform !== "darwin") return { available: false, devices: [], reason: "The iOS Simulator only runs on a Mac." }
    const listed = await run("xcrun", ["simctl", "list", "devices", "available", "-j"], { timeout: 30_000 })
    if (listed.code !== 0) return { available: false, devices: [], reason: "Xcode isn't installed, or hasn't been opened yet. Install it from the App Store and open it once." }

    // iPhones only, newest system first
    const runtimes = Object.entries((JSON.parse(listed.stdout) as { devices: Record<string, { udid: string; name: string; state: string }[]> }).devices)
    const devices: NativeDevice[] = runtimes
      .filter(([runtime]) => runtime.includes(".iOS-"))
      .sort(([a], [b]) => b.localeCompare(a, undefined, { numeric: true }))
      .flatMap(([, found]) => found)
      .filter((device) => device.name.includes("iPhone") || this.ours.has(device.udid))
      .map(({ udid, name, state }) => ({ udid, name, booted: state === "Booted", ...(state !== "Shutdown" && !this.ours.has(udid) ? { reason: "Something else is using this simulator, so Splay leaves it alone." } : {}) }))
    if (!devices.length) return { available: false, devices, reason: "Xcode has no iPhone simulators. Add one in Xcode under Settings → Components." }
    if (devices.every((device) => device.reason)) return { available: false, devices, reason: "Every iPhone simulator is in use by something else. Shut one down and Splay can use it." }
    return { available: true, devices }
  }

  /** Opens a path of the app on a simulator and returns a PNG data URL. One at a time, since they share a device. */
  capture(request: CaptureRequest): Promise<string> {
    clearTimeout(this.idle)
    const result = this.queue.then(() => this.photograph(request))
    this.queue = result.catch(() => {})
    void this.queue.then(() => {
      clearTimeout(this.idle)
      this.idle = setTimeout(() => void this.close(), IDLE)
      this.idle.unref()
    })
    return result
  }

  /** Shuts down the simulators Splay booted, and no others. */
  async close(): Promise<void> {
    clearTimeout(this.idle)
    const booted = [...this.ours.keys()]
    this.ours.clear()
    await Promise.all(booted.map(async (udid) => {
      await this.simctl(["shutdown", udid])
      this.keeper.release("simulator", udid)
    }))
  }

  private async photograph({ root, metroUrl, path, udid }: CaptureRequest): Promise<string> {
    // Pick a device before doing anything slow, and check the app can run at all before booting
    const device = await this.choose(udid)
    const app = await this.finder.find(root, device.udid)
    await Promise.all([this.boot(device), this.prepareBundle(metroUrl)])

    // Load the app from Splay's Expo server, unless it already is
    const state = this.ours.get(device.udid)!
    const running = (await this.simctl(["spawn", device.udid, "launchctl", "list"])).stdout.includes(app.bundleId)
    if (!running || state.loadedFrom !== metroUrl) {
      await this.load(device.udid, app, metroUrl)
      await this.settled(device.udid)
      state.loadedFrom = metroUrl
    }

    // Go to the screen and wait for it to hold still
    await this.open(device.udid, app.screen(metroUrl, path))
    return this.settled(device.udid)
  }

  /** The asked-for device, or the best free one. */
  private async choose(udid?: string): Promise<NativeDevice> {
    const { devices, reason, available } = await this.status()
    if (udid) {
      const device = devices.find((one) => one.udid === udid)
      if (!device) throw new SplayError("That simulator isn't on this Mac.", "Pick another one from the list.", 404)
      if (device.reason) throw new SplayError(`${device.name} is in use.`, device.reason, 409)
      return device
    }
    if (!available) throw new SplayError(reason!)
    const free = devices.filter((one) => !one.reason)
    return free.find((one) => this.ours.has(one.udid)) ?? free[0]!
  }

  /** Boots a device and makes it ours, but only if this call is what booted it. */
  private async boot(device: NativeDevice): Promise<void> {
    if (this.ours.has(device.udid) && device.booted) return
    const booted = await this.simctl(["boot", device.udid], 60_000)
    if (booted.code !== 0) {
      this.ours.delete(device.udid)
      throw new SplayError(`${device.name} couldn't start.`, /Booted/.test(booted.stderr) ? "Something else just started it, so Splay leaves it alone. Pick another." : booted.stderr.trim().split("\n").at(-1))
    }
    this.ours.set(device.udid, {})
    this.keeper.keep("simulator", device.udid)
    await this.simctl(["bootstatus", device.udid], 180_000)
  }

  /** Builds the native bundle first, so the app opens straight to a screen, and a build error is reported in words. */
  private async prepareBundle(metroUrl: string): Promise<void> {
    const signal = AbortSignal.timeout(BUNDLE)
    try {
      const manifest = await fetch(metroUrl, { headers: { "expo-platform": "ios", accept: "application/expo+json,application/json" }, signal })
      const { launchAsset } = (await manifest.json()) as { launchAsset?: { url?: string } }
      if (!launchAsset?.url) return
      const bundle = await fetch(launchAsset.url, { signal })
      const text = await bundle.text()
      if (!bundle.ok) throw new SplayError("The app doesn't build for iOS.", (JSON.parse(text) as { message?: string }).message?.split("\n")[0])
    } catch (error) {
      if (error instanceof SplayError) throw error
      throw new SplayError("Splay couldn't build the app for iOS.", signal.aborted ? "It took longer than four minutes. Try again: the second time is faster." : "Wait for the canvas to finish loading, then try again.")
    }
  }

  private async load(udid: string, app: NativeApp, metroUrl: string): Promise<void> {
    // Install only if it isn't there; a build the user put there stays as it is
    const has = (await this.simctl(["get_app_container", udid, app.bundleId])).code === 0
    if (!has) {
      const installed = await this.simctl(["install", udid, app.build], 180_000)
      if (installed.code !== 0) throw new SplayError("The app couldn't be installed on the simulator.", installed.stderr.trim().split("\n").at(-1))
    }

    // Answer iOS's "Open in…?" question beforehand, the way Expo's own tools do
    await this.simctl(["spawn", udid, "defaults", "write", "com.apple.launchservices.schemeapproval", `com.apple.CoreSimulator.CoreSimulatorBridge-->${app.scheme}`, app.bundleId])

    // Launch with the developer menu out of the way. Arguments last for this launch only, so no setting changes
    await this.simctl(["terminate", udid, app.bundleId])
    const quiet = ["-EXDevMenuIsOnboardingFinished", "1", "-EXDevMenuShowsAtLaunch", "0", "-EXDevMenuShowFloatingActionButton", "0"]
    const launched = await this.simctl(["launch", udid, app.bundleId, ...quiet], 60_000)
    if (launched.code !== 0) throw new SplayError("The app couldn't be started on the simulator.", launched.stderr.trim().split("\n").at(-1))
    await this.open(udid, app.home(metroUrl))
  }

  private async open(udid: string, link: string): Promise<void> {
    const opened = await this.simctl(["openurl", udid, link], 60_000)
    if (opened.code !== 0) throw new SplayError("The simulator couldn't open that screen.", opened.stderr.trim().split("\n").at(-1))
  }

  /** Photographs until three pictures in a row match, or half a minute passes for screens that never stop moving. */
  private async settled(udid: string): Promise<string> {
    const folder = mkdtempSync(join(tmpdir(), "splay-native-"))
    const file = join(folder, "screen.png")
    try {
      let before = ""
      let same = 0
      for (const deadline = Date.now() + 30_000; Date.now() < deadline && same < 2; ) {
        await new Promise((done) => setTimeout(done, 700))
        const shot = await this.simctl(["io", udid, "screenshot", "--type=png", file])
        if (shot.code !== 0) throw new SplayError("The simulator couldn't be photographed.", shot.stderr.trim().split("\n").at(-1))
        const now = readFileSync(file).toString("base64")
        same = now === before ? same + 1 : 0
        before = now
      }
      return `data:image/png;base64,${before}`
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
  }

  private simctl(args: string[], timeout = 20_000) {
    return run("xcrun", ["simctl", ...args], { timeout })
  }
}
