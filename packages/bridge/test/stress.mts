/**
 * Saves a file many times under a full canvas and checks what every frame is really running after each save. usage: node test/stress.mts [app] [frames] [saves] [--shards n]
 */
import fs from "node:fs"
import { Canvas } from "./support/Canvas.ts"
import { appFolder, fixture, follow, preview, testApps } from "./support/fixtures.ts"

const [name = "shoal", frames = "16", saves = "30"] = process.argv.slice(2).filter((word) => !word.startsWith("--"))
const shards = Number(process.argv.find((word) => word.startsWith("--shards="))?.slice(9) ?? 1)
const testApp = testApps().find((app) => app.name === name)!
const root = appFolder(testApp)
const paths = [...testApp.screens.map(({ path }) => path), ...(testApp.more ?? [])]
const app = await preview(root, 4180)
const canvas = await Canvas.open({ width: 1440, height: 900, args: ["--site-per-process"] })
const file = `${fixture(root)}/${testApp.save}`
const source = fs.readFileSync(file, "utf8")
try {
  if (testApp.begin && !app.hasSeed) {
    const first = await canvas.add(app.previewUrl, "first", "/")
    await follow(first, testApp.begin)
    app.setSeed(await first.capture())
  }
  await canvas.page.evaluate(() => { document.getElementById("world")!.style.transform = "scale(0.3)" })
  const screens = await Promise.all(Array.from({ length: Number(frames) }, (_, index) => {
    const base = shards > 1 ? app.previewUrl.replace("//app.", `//s${index % shards}.`) : app.previewUrl
    return canvas.add(base, `f${index}`, paths[index % paths.length]!, { x: (index % 7) * 440, y: Math.floor(index / 7) * 920 })
  }))
  // Each save sets a number, so a frame can't look up to date without being so
  const running = () => Promise.all(screens.map((screen) => screen.app.evaluate(() => (window as any).__save as number).catch(() => -1)))
  const times: number[] = []
  let stale = 0
  for (let save = 1; save <= Number(saves); save++) {
    fs.writeFileSync(file, `${source}\n;(globalThis as any).__save = ${save}\n`)
    const start = Date.now()
    let behind = screens.length
    while (behind && Date.now() < start + 6000) behind = (await running()).filter((now) => now !== save).length
    times.push(Date.now() - start)
    if (behind) { stale += behind; console.log(`save ${save}: ${behind} frames still showed old code after 6 s`) }
    // Saves come at uneven moments
    await new Promise((resolve) => setTimeout(resolve, 20 + (save * 137) % 500))
  }
  const sorted = [...times].sort((a, b) => a - b)
  const reloads = (await Promise.all(screens.map(async (screen) => (await screen.events("ready")).length - 1))).reduce((sum, count) => sum + count, 0)
  console.log(`${name}, ${frames} frames, ${shards} processes: ${stale} stale of ${Number(saves) * Number(frames)}, every frame current in ${sorted[Math.floor(sorted.length / 2)]} ms (worst ${sorted.at(-1)} ms, first ${times[0]} ms), ${reloads} reloads`)
  const errors = (await Promise.all(screens.map((screen) => screen.events("error")))).flat()
  if (errors.length) console.log("errors", JSON.stringify(errors.slice(0, 3)))
} finally {
  fs.writeFileSync(file, source)
  await canvas.close()
  await app.stop()
}
process.exit(0)
