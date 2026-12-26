/** Draws the app's icon, `icon.icns`, from the studio's own mark: `bun run icon`, after the mark changes. */
import { readFileSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { join } from "node:path"

const app = join(import.meta.dirname, ".."), studio = join(app, "../studio")
const { chromium } = createRequire(join(studio, "package.json"))("@playwright/test") as typeof import("@playwright/test")

/** The sizes macOS asks for, by the name an `.icns` file gives each one. */
const SIZES = { ic07: 128, ic08: 256, ic09: 512, ic10: 1024, ic11: 32, ic12: 64, ic13: 256, ic14: 512 }

// Apple's grid: a rounded square of 824 in a canvas of 1024
const mark = readFileSync(join(studio, "public/favicon.svg"), "utf8")
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1024, height: 1024 } })
const entries: Buffer[] = []
for (const [name, size] of Object.entries(SIZES)) {
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(`<style>
    body { margin: 0 }
    div { box-sizing: border-box; width: 1024px; height: 1024px; padding: 100px; transform: scale(${size / 1024}); transform-origin: 0 0 }
    section { display: grid; place-items: center; height: 824px; border-radius: 185px; background: linear-gradient(#fdfefd, #e0e4e1); box-shadow: 0 10px 20px #0004 }
    svg { width: 620px }
  </style><div><section>${mark}</section></div>`)
  const png = await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } })
  entries.push(chunk(name, png))
}
await browser.close()
writeFileSync(join(app, "icon.icns"), chunk("icns", Buffer.concat(entries)))

/** Four letters, the length of the whole, and the bytes. The file and everything in it are made of these. */
function chunk(name: string, bytes: Buffer): Buffer {
  const head = Buffer.alloc(8)
  head.write(name, "ascii")
  head.writeUInt32BE(bytes.length + 8, 4)
  return Buffer.concat([head, bytes])
}
