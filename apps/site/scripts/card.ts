/** Makes the picture people see when they share the site: the first screen itself, without its buttons. Build first, then `bun run card`. */
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { chromium } from "playwright"
import { StaticServer } from "./serve.ts"

const site = join(dirname(fileURLToPath(import.meta.url)), ".."), server = await StaticServer.start(join(site, "dist"), 4642), browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, colorScheme: "light" })
await page.goto(server.url)
await page.addStyleTag({ content: ".aside, .bar nav { display: none !important } .bar { height: 92px !important } .bar .logo { font-size: 27px !important } .bar .logo svg { width: 42px; height: auto } .hero { top: 92px !important; grid-template-columns: 1fr !important } h1 { font-size: 88px !important; max-width: 13ch }" })
await page.setViewportSize({ width: 1201, height: 630 })
await page.waitForTimeout(3500)
await page.screenshot({ path: join(site, "public/card.png"), clip: { x: 0, y: 0, width: 1200, height: 630 } })
await browser.close()
await server.close()
