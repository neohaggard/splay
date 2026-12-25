/**
 * Measures a canvas of live screens. usage: node test/measure.mts [app] [frames] [--together=n] [--pictures=1]
 * Prints load time, memory, pan and zoom smoothness, idle work, and the time from a save to every frame showing it.
 */
import { execFileSync } from "node:child_process"
import fs from "node:fs"
import { Canvas, type Screen } from "./support/Canvas.ts"
import { appFolder, fixture, follow, preview, testApps } from "./support/fixtures.ts"

const name = process.argv[2] ?? "shoal"
const testApp = testApps().find((app) => app.name === name)
if (!testApp) throw new Error(`There is no app called ${name} in corpus.local.json.`)
const { screens: listed, more = [], save: file, begin } = testApp
const paths = [...listed.map(({ path }) => path), ...more]
const root = appFolder(testApp)
const count = Number(process.argv[3] ?? paths.length)
const option = (name: string) => Number(process.argv.find((word) => word.startsWith(`--${name}=`))?.split("=")[1] ?? 0)
/** Frames that load at the same time. */
const together = option("together") || count
/** Whether pictures stand in for the frames while the canvas zooms. */
const usesPictures = option("pictures") === 1
const wait = (time: number) => new Promise((resolve) => setTimeout(resolve, time))
const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!
const round = (value: number) => Math.round(value * 10) / 10

const started = Date.now()
const app = await preview(root, 4180)
console.log(`${name}: server ready in ${Date.now() - started} ms`)
const canvas = await Canvas.open({ width: 1440, height: 900, scale: 2, args: ["--use-angle=metal", "--enable-gpu", "--site-per-process"] })
const session = await canvas.browser.newBrowserCDPSession()

/** Every browser process with its memory (as Activity Monitor counts it) and processor time. */
async function processes(): Promise<{ type: string; memory: number; cpu: number }[]> {
  const { processInfo } = (await session.send("SystemInfo.getProcessInfo")) as { processInfo: { type: string; id: number; cpuTime: number }[] }
  return processInfo.map(({ type, id, cpuTime }) => {
    const text = execFileSync("footprint", ["-p", String(id)], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
    const [, amount, unit] = /Footprint: ([\d.]+) (KB|MB|GB)/.exec(text) ?? []
    return { type, memory: Number(amount ?? 0) * (unit === "GB" ? 1024 : unit === "KB" ? 1 / 1024 : 1), cpu: cpuTime }
  })
}

/** Moves the canvas for two seconds and times each frame the studio's page draws. */
function move(kind: "pan" | "zoom"): Promise<{ median: number; worst: number; slow: number }> {
  return canvas.page.evaluate(async (kind) => {
    const world = document.getElementById("world")!
    const times: number[] = []
    const start = performance.now()
    let last = start
    await new Promise<void>((resolve) => {
      const step = (now: number) => {
        times.push(now - last)
        last = now
        const at = (now - start) / 2000
        const scale = kind === "zoom" ? 0.2 + 0.6 * Math.abs(Math.sin(at * Math.PI * 2)) : 0.4
        world.style.transform = `translate(${kind === "pan" ? -1400 * Math.abs(Math.sin(at * Math.PI)) : 0}px, 0px) scale(${scale})`
        if (at < 1) requestAnimationFrame(step)
        else resolve()
      }
      requestAnimationFrame(step)
    })
    const sorted = times.slice(2).sort((a, b) => a - b)
    return { median: sorted[Math.floor(sorted.length / 2)]!, worst: sorted.at(-1)!, slow: sorted.filter((time) => time > 25).length / sorted.length }
  }, kind)
}

try {
  if (begin && !app.hasSeed) {
    const first = await canvas.add(app.previewUrl, "first", "/")
    await follow(first, begin)
    app.setSeed(await first.capture())
    await canvas.page.evaluate(() => document.querySelector("iframe")!.remove())
  }
  await canvas.page.evaluate(() => { document.getElementById("world")!.style.transform = "scale(0.3)" })
  const empty = await processes()

  // Load
  const start = Date.now()
  const ready: number[] = []
  let loading = 0
  const screens: Screen[] = await Promise.all(Array.from({ length: count }, async (_, index) => {
    while (loading >= together) await wait(10)
    loading++
    const screen = await canvas.add(app.previewUrl, `f${index}`, paths[index % paths.length]!, { x: (index % 7) * 440, y: Math.floor(index / 7) * 920 })
    loading--
    ready.push(Date.now() - start)
    return screen
  }))
  console.log(`load: first ${ready[0]} ms, half ${median(ready)} ms, all ${count} in ${Math.max(...ready)} ms`)
  await wait(2500)

  // Memory and idle work
  const full = await processes()
  const total = (list: { memory: number }[]) => list.reduce((sum, { memory }) => sum + memory, 0)
  console.log(`memory: ${Math.round(total(full))} MB, ${Math.round((total(full) - total(empty)) / count)} MB a screen, in ${full.filter(({ type }) => type === "renderer").length} renderers`)
  const before = full.reduce((sum, { cpu }) => sum + cpu, 0)
  await wait(3000)
  const after = (await processes()).reduce((sum, { cpu }) => sum + cpu, 0)
  console.log(`idle: ${Math.round(((after - before) / 3) * 100)}% of one core`)

  // Pictures over the frames
  if (usesPictures) {
    const start = Date.now()
    const pictures = await Promise.all(screens.map((screen) => screen.snapshot(1)))
    console.log(`pictures: all ${count} in ${Date.now() - start} ms`)
    await canvas.page.evaluate(async (pictures) => {
      await Promise.all([...document.querySelectorAll("iframe")].map(async (iframe, index) => {
        const image = new Image()
        image.src = pictures[index]!
        await image.decode()
        image.style.cssText = `position:absolute;width:393px;height:852px;left:${iframe.style.left};top:${iframe.style.top}`
        iframe.after(image)
        iframe.style.visibility = "hidden"
      }))
    }, pictures)
    await wait(500)
  }

  // Moving around
  for (const kind of ["pan", "zoom", "zoom", "zoom"] as const) {
    const { median, worst, slow } = await move(kind)
    console.log(`${kind}: ${round(median)} ms a frame, worst ${round(worst)} ms, ${round(slow * 100)}% over 25 ms`)
    await wait(600)
  }

  // Saving
  const full_ = `${fixture(root)}/${file}`
  const source = fs.readFileSync(full_, "utf8")
  const times: number[] = []
  try {
    for (let round = 0; round < 4; round++) {
      const counts = await Promise.all(screens.map((screen) => screen.events("updated")))
      const saved = Date.now()
      fs.writeFileSync(full_, `${source}\n// ${round}\n`)
      const each = await Promise.all(screens.map(async (screen, index) => { await screen.next("updated", counts[index]!.length + 1); return Date.now() - saved }))
      times.push(Math.max(...each))
      if (round === 0) console.log(`first save: first frame ${Math.min(...each)} ms, all ${Math.max(...each)} ms`)
      await wait(600)
    }
  } finally { fs.writeFileSync(full_, source) }
  console.log(`save to all ${count} frames: median ${median(times)} ms, worst ${Math.max(...times)} ms`)

  // Pictures
  const at = Date.now()
  const image = await screens[0]!.snapshot(1)
  console.log(`snapshot: ${Date.now() - at} ms, ${Math.round((image?.length ?? 0) / 1366)} KB`)
  await canvas.page.evaluate(() => { document.getElementById("world")!.style.transform = "scale(0.3)" })
  await canvas.page.screenshot({ path: `${process.env.OUT ?? "."}/measure-${name}.png` })
} finally {
  await canvas.close()
  await app.stop()
}
process.exit(0)
