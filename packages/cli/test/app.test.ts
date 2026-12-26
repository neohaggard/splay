import { join } from "node:path"
import { afterAll, describe, expect, test } from "vitest"
import type { FromCommand } from "@splay/protocol"
import { TinyApp } from "../../server/test/support/app.ts"
import { commandsWith, Splay } from "./splay.ts"

const app = new TinyApp()
afterAll(() => app.remove())

/** Starts `splay` as the desktop app does. */
const start = () => new Splay(["--no-open"], { cwd: app.home, home: app.home, byApp: true })

/** Waits for the next thing it tells the app. */
async function heard(splay: Splay, at: number): Promise<FromCommand> {
  await expect.poll(() => splay.told.length, { timeout: 20_000 }).toBeGreaterThan(at)
  return splay.told[at]!
}

describe("started by the desktop app", () => {
  test("tells it the address, prints no token, and ends with the channel", async () => {
    const splay = start()
    const first = await heard(splay, 0)
    const url = "url" in first ? first.url : ""
    expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/#token=\S+$/)
    expect((await fetch(new URL(url).origin)).status).toBe(200)
    expect(splay.output).not.toContain("token=")

    splay.child.disconnect()
    expect(await splay.ended).toBe(0)
    await expect.poll(() => commandsWith(app.home)).toEqual([])
    await expect(fetch(new URL(url).origin)).rejects.toThrow()
  })

  test("every window gets a server of its own", async () => {
    const [one, two] = [start(), start()]
    const [first, second] = [await heard(one, 0), await heard(two, 0)]
    expect(first).not.toEqual(second)
    for (const splay of [one, two]) {
      expect(splay.child.exitCode).toBeNull()
      splay.child.disconnect()
      expect(await splay.ended).toBe(0)
    }
  })

  test("a folder it can't open comes back as a problem with the next step, and it keeps running", async () => {
    const splay = start()
    await heard(splay, 0)
    splay.child.send({ open: join(app.base, "nope") })
    expect(await heard(splay, 1)).toEqual({ problem: { message: expect.stringContaining("There's no folder at"), hint: expect.stringContaining("Check the path") } })
    splay.child.send({ open: app.home })
    expect(await heard(splay, 2)).toEqual({ problem: { message: expect.stringContaining("isn't an Expo app"), hint: expect.any(String) } })
    expect(splay.child.exitCode).toBeNull()
    splay.child.disconnect()
    expect(await splay.ended).toBe(0)
  })
})
