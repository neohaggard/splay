import { execFileSync } from "node:child_process"
import { existsSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { afterAll, beforeAll, describe, expect, test } from "vitest"
import { Simulator } from "../src/native/simulator.ts"
import { realPreview } from "../src/preview.ts"
import type { RunningPreview } from "../src/ports.ts"
import { ProcessKeeper } from "../src/system/processes.ts"

/*
 * Drives a real simulator, which takes a minute or two and a lot of memory, so it runs only when asked:
 * `SPLAY_TEST_APP=<an Expo app with a development build on this Mac> vitest run test/native.test.ts`.
 * It makes its own simulator and deletes it afterwards, and never touches one that was there before.
 */
const app = process.env.SPLAY_TEST_APP
const simctl = (...args: string[]) => execFileSync("xcrun", ["simctl", ...args], { encoding: "utf8" }).trim()
const states = () => new Map(Object.values((JSON.parse(simctl("list", "devices", "-j")) as { devices: Record<string, { udid: string; state: string }[]> }).devices).flat().map((device) => [device.udid, device.state]))

describe.skipIf(!app || !existsSync(app ?? ""))("the iOS Simulator", () => {
  const keeper = new ProcessKeeper()
  const simulator = new Simulator(keeper)
  let udid: string
  let preview: RunningPreview
  let before: Map<string, string>

  beforeAll(async () => {
    before = states()
    udid = simctl("create", "Splay test iPhone", "iPhone 17")
    preview = await realPreview().startPreview({ root: app!, home: process.env.SPLAY_HOME!, onBoot: () => {}, onProcess: (child) => keeper.track(child), onSave: () => {}, onEnd: () => {} })
  }, 180_000)

  afterAll(async () => {
    await simulator.close()
    await preview?.stop()
    simctl("delete", udid)
    await keeper.close()
  }, 60_000)

  test("leaves a simulator alone when something else booted it", async () => {
    const { devices } = await simulator.status()
    for (const device of devices.filter((one) => before.get(one.udid) === "Booted")) {
      expect(device.reason).toContain("leaves it alone")
      await expect(simulator.capture({ root: app!, metroUrl: preview.metroUrl, path: "/", udid: device.udid })).rejects.toThrow("is in use")
    }
  })

  test("opens screens of the app and photographs them", async () => {
    const shoot = async (path: string) => {
      const started = Date.now()
      const image = await simulator.capture({ root: app!, metroUrl: preview.metroUrl, path, udid })
      const seconds = (Date.now() - started) / 1000
      if (process.env.SPLAY_TEST_SHOTS) writeFileSync(join(process.env.SPLAY_TEST_SHOTS, `native${path.replaceAll("/", "-")}.png`), Buffer.from(image.split(",")[1]!, "base64"))
      return { image, seconds }
    }
    const first = await shoot("/")
    const second = await shoot(process.env.SPLAY_TEST_PATH ?? "/no-such-screen")
    console.log(`first ${first.seconds}s, second ${second.seconds}s`)
    expect(first.image).toMatch(/^data:image\/png;base64,/)
    expect(second.image).not.toBe(first.image)
    expect(second.seconds).toBeLessThan(20)

    // Only ours changed, and closing puts it back
    expect(states().get(udid)).toBe("Booted")
    await simulator.close()
    const after = states()
    expect(after.get(udid)).toBe("Shutdown")
    for (const [other, state] of before) expect(after.get(other)).toBe(state)
  }, 400_000)
})
