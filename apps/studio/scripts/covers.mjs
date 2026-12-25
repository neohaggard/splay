/**
 * Takes the pictures of the sample that the start page holds and the canvas deals. Open the sample in a running Splay
 * first, then `bun run covers "<the address it printed>"`.
 */
import { mkdirSync, writeFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

import { chromium } from "@playwright/test"

const out = fileURLToPath(new URL("../public/covers/", import.meta.url)), browser = await chromium.launch(), page = await browser.newPage({ viewport: { width: 402, height: 874 }, deviceScaleFactor: 2 })
const slug = id => id.replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "") || "home"

mkdirSync(out, { recursive: true })
await page.goto(process.argv[2])
await page.waitForSelector("[data-dealt=true]", { timeout: 60_000 })
const frames = await page.$$eval(".board", els => els.map(e => ({ id: e.dataset.board, src: e.querySelector("iframe")?.src })))
for (let i = 0; i < 40 && frames.some(f => !f.src); i++) { await page.waitForTimeout(500); Object.assign(frames, await page.$$eval(".board", els => els.map(e => ({ id: e.dataset.board, src: e.querySelector("iframe")?.src })))) }
for (const { id, src } of frames) {
  await page.evaluate(([name, url]) => new Promise(done => {
    document.getElementById("cover")?.remove()
    const f = Object.assign(document.createElement("iframe"), { id: "cover", src: url }), hello = setInterval(() => f.contentWindow?.postMessage({ splay: 1, type: "hello", frame: name }, "*"), 200)
    f.style.cssText = "position:fixed;inset:0;width:100%;height:100%;border:0;z-index:9999;background:#fff"
    addEventListener("message", function heard(e) { if (e.source === f.contentWindow && e.data?.type === "ready") { clearInterval(hello); removeEventListener("message", heard); setTimeout(done, 1800) } })
    document.body.append(f)
  }), [id, src])
  const png = await page.screenshot()
  const webp = await page.evaluate(async b64 => { const i = new Image(); i.src = `data:image/png;base64,${b64}`; await i.decode(); const c = new OffscreenCanvas(603, 1311), g = c.getContext("2d"); g.imageSmoothingQuality = "high"; g.drawImage(i, 0, 0, c.width, c.height); const b = new Uint8Array(await (await c.convertToBlob({ type: "image/webp", quality: 0.84 })).arrayBuffer()); let s = ""; for (const x of b) s += String.fromCharCode(x); return btoa(s) }, png.toString("base64"))
  writeFileSync(`${out}${slug(id)}.webp`, Buffer.from(webp, "base64"))
}
await browser.close()
