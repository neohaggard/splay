/**
 * Puts the sample app on the website, running. It starts Splay's own preview on a copy of `examples/shoal`, keeps the
 * bundle that comes out (small and minified), and photographs every screen from it. Run it again when the sample, the
 * bridge or the engine changes: `bun run sample`.
 */
import { spawnSync } from "node:child_process"
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, dirname, join, relative } from "node:path"
import { fileURLToPath } from "node:url"
import { build } from "esbuild"
import { chromium, type Browser } from "playwright"
import sharp from "sharp"
import { Preview } from "../../../packages/bridge/src/index.ts"
import { Engine } from "../../../packages/engine/src/index.ts"
import type { Project, Screen } from "../../../packages/protocol/src/index.ts"
import { Notices } from "../../../scripts/notices.ts"
import { PrivacyCheck } from "./private.ts"
import { StaticServer } from "./serve.ts"

const site = join(dirname(fileURLToPath(import.meta.url)), "..")
const repo = join(site, "../..")
const out = join(site, "public/sample")
const copy = join(repo, ".fixtures/site-shoal")

/** An iPhone 17, as the studio draws it. */
const PHONE = { width: 402, height: 874 }

/** What the browser needs of the sample's source: the code, and the three files that describe the project. */
const SOURCE = /^(src\/.*\.tsx?|package\.json|app\.json|tsconfig\.json)$/

/** Builds everything under `public/sample` and `src/data/project.json`. */
class SampleBuild {
  private readonly home = mkdtempSync(join(tmpdir(), "splay-site-"))

  async run(): Promise<void> {
    this.copyApp()
    this.install()
    rmSync(out, { recursive: true, force: true })
    mkdirSync(join(out, "files"), { recursive: true })
    const project = await this.describe()
    await this.bundle()
    await this.photograph(project)
    rmSync(this.home, { recursive: true, force: true })
  }

  /** Works on a copy, so the sample itself is only ever read. */
  private copyApp(): void {
    const from = join(repo, "examples/shoal")
    rmSync(join(copy, "src"), { recursive: true, force: true })
    cpSync(from, copy, { recursive: true, verbatimSymlinks: true, filter: (path) => !/^(\.expo|\.git|dist)$/.test(relative(from, path)) && !(existsSync(join(copy, "node_modules")) && path === join(from, "node_modules")) })
  }

  /** A fresh clone has the sample's source and none of its packages. */
  private install(): void {
    if (existsSync(join(copy, "node_modules/expo"))) return
    console.log("Installing the sample's packages")
    if (spawnSync("npm", ["install", "--no-audit", "--no-fund"], { cwd: copy, stdio: "inherit" }).status !== 0) throw new Error("The sample's packages couldn't be installed. Check your connection, then try again.")
  }

  /** Reads the project with the real engine, and packs its source for the engine in the browser. */
  private async describe(): Promise<Project> {
    const engine = await Engine.open(copy, { isSample: true, watch: false })
    const { screens, sections, links, name, expoVersion } = engine.project()
    engine.close()
    writeFileSync(join(site, "src/data/project.json"), `${JSON.stringify({ name, expoVersion, sections, screens, links: links.map(({ from, to }) => ({ from, to })) }, null, 2)}\n`)

    const files = readdirSync(copy, { recursive: true, encoding: "utf8" }).filter((file) => SOURCE.test(file))
    writeFileSync(join(out, "source.json"), JSON.stringify(Object.fromEntries(files.map((file) => [file, readFileSync(join(copy, file), "utf8")]))))
    console.log(`${screens.length} screens in ${sections.length} parts, ${files.length} source files`)
    return { screens, sections, links, name } as Project
  }

  /** Splay's preview of the app as three plain files: the page, the runtime that lives in it, and the app. */
  private async bundle(): Promise<void> {
    const preview = await Preview.start({ root: copy, port: 4640, maxWorkers: 3, home: this.home, onBoot: (stage, progress) => { if (progress === undefined) console.log(stage) } })
    try {
      const page = await fetch(preview.metroUrl, { headers: { accept: "text/html" } }).then((response) => response.text())
      const script = /<script[^>]*\ssrc="([^"]*\.bundle\?[^"]*)"[^>]*><\/script>/.exec(page)!
      const address = script[1]!.replaceAll("&amp;", "&").replace("dev=true", "dev=false").replace(/&(minify|hot)=\w+/g, "")
      const response = await fetch(new URL(`${address}&minify=true`, preview.metroUrl))
      let app = await response.text()
      if (!response.ok) throw new Error(app.slice(0, 600))

      // Pictures and fonts come from Metro's address; here they are files beside the page
      for (const [quoted, path] of [...app.matchAll(/"(\/assets\/\?unstable_path=[^"]+)"/g)].map((match) => [match[0], match[1]!] as const)) {
        const name = basename(decodeURIComponent(path).split("?unstable_path=")[1]!.split("?")[0]!)
        writeFileSync(join(out, "files", name), Buffer.from(await (await fetch(new URL(path, preview.metroUrl))).arrayBuffer()))
        app = app.replaceAll(quoted, `globalThis.__SPLAY__.files+${JSON.stringify(name)}`)
      }
      app = app.replace(/\n\/\/# source(MappingURL|URL)=.*$/gm, "")
      // Metro names modules by where they were on this computer, for its error messages. The site only needs the end
      app = app.replaceAll(`${copy}/`, "").replaceAll(`${realpathSync(this.home)}/`, "").replaceAll(`${this.home}/`, "")
      writeFileSync(join(out, "app.js"), app)
      await this.credit(new URL(address.replace(".bundle?", ".map?"), preview.metroUrl))
      writeFileSync(join(out, "index.html"), this.page(page.replace(script[0], "")))
    } finally {
      await preview.stop()
    }

    // On someone's machine the runtime only answers pages on that machine. Here it answers only the site it is part of.
    const main = join(repo, "packages/bridge/src/frame/main.ts")
    const guard = /const parentIsLocal = .*\n/
    if (!guard.test(readFileSync(main, "utf8"))) throw new Error("The bridge's origin check moved. Look at packages/bridge/src/frame/main.ts and fix this.")
    await build({
      entryPoints: { frame: main }, bundle: true, format: "iife", target: "es2022", minify: true, outdir: out, logLevel: "warning", define: { "process.env.NODE_ENV": '"production"' },
      plugins: [{ name: "same-origin", setup: (builder) => builder.onLoad({ filter: /frame\/main\.ts$/ }, () => ({ contents: readFileSync(main, "utf8").replace(guard, "const parentIsLocal = parentOrigin === location.origin\n"), loader: "ts" })) }],
    })
  }

  /** The licences of what is in the app's bundle, which only its source map tells, and of its fonts. */
  private async credit(map: URL): Promise<void> {
    // A map is either one list of files or several parts, each with its own
    const { sources = [], sections = [] } = (await (await fetch(map)).json()) as { sources?: string[]; sections?: { map: { sources: string[] } }[] }
    const notices = new Notices().add([...sources, ...sections.flatMap((section) => section.map.sources)])
    if (!notices.size) throw new Error("The sample's source map names no packages, so its licences can't be listed.")
    notices.write(join(out, "THIRD_PARTY_NOTICES.txt"), "The sample app includes these packages. Its fonts' licences are beside them, in files/.")
    const fonts = join(copy, "assets/fonts")
    for (const file of readdirSync(fonts).filter((name) => name.startsWith("OFL"))) copyFileSync(join(fonts, file), join(out, "files", file))
  }

  /** The app's page, which first takes the address of the screen it was asked for. Its code never changes, so it has no version to compare with a server's. */
  private page(html: string): string {
    const start = `<script>
      const here = new URL(".", location.href).href, asked = new URLSearchParams(location.search).get("screen") ?? "/"
      window.__SPLAY__ = { frame: null, version: null, bundle: here + "app.js", shared: here.replace(/\\/$/, ""), files: here + "files/", seed: null, root: "", lockedScheme: null, canvasKit: false }
      history.replaceState(null, "", asked)
    </script><meta name="robots" content="noindex" />`
    // After the app's root element: from the browser's cache, the app can start before the rest of the page is read
    const runtime = `<script>document.write('<script src="' + __SPLAY__.shared + '/frame.js"><' + "/script>")</script>`
    return html.replace("<head>", `<head>${start}`).replace("</body>", `${runtime}</body>`)
  }

  /** A picture of every screen, light and dark, from the files that were just written. */
  private async photograph(project: Project): Promise<void> {
    const server = await StaticServer.start(join(site, "public"), 4641)
    const browser = await chromium.launch()
    mkdirSync(join(out, "screens"), { recursive: true })
    try {
      for (const scheme of ["light", "dark"] as const) for (let i = 0; i < project.screens.length; i += 4) await Promise.all(project.screens.slice(i, i + 4).map((screen) => this.shoot(browser, server.url, project, screen, scheme)))
    } finally {
      await browser.close()
      await server.close()
    }
  }

  private async shoot(browser: Browser, url: string, project: Project, screen: Screen, scheme: "light" | "dark"): Promise<void> {
    const page = await browser.newPage({ viewport: PHONE, deviceScaleFactor: 2, colorScheme: scheme })
    const problems: string[] = []
    page.on("pageerror", (error) => problems.push(error.message))
    page.on("requestfailed", (request) => problems.push(request.url()))
    page.on("response", (response) => { if (response.status() >= 400) problems.push(`${response.status()} ${response.url()}`) })
    // The runtime takes its orders from the page around it, so the picture is taken through one
    await page.route("**/host", (route) => route.fulfill({ contentType: "text/html", body: `<!doctype html><style>*{margin:0;border:0}iframe{width:100vw;height:100vh;display:block}</style><iframe src="/sample/index.html?screen=${encodeURIComponent(addressOf(project, screen))}"></iframe>
      <script>const frame = document.querySelector("iframe"), send = (message) => frame.contentWindow.postMessage({ splay: 1, ...message }, location.origin)
      addEventListener("message", ({ data }) => { if (data.type === "ready") { send({ type: "scheme", scheme: "${scheme}" }); setTimeout(() => window.isReady = true, 900) } })
      frame.onload = () => { send({ type: "hello", frame: "photo" }); send({ type: "scheme", scheme: "${scheme}" }) }</script>` }))
    await page.goto(`${url}/host`)
    await page.waitForFunction(() => (window as unknown as { isReady?: boolean }).isReady, undefined, { timeout: 30_000 })
    const image = await page.screenshot()
    const name = fileOf(screen, scheme)
    await sharp(image).resize(PHONE.width).webp({ quality: 82, smartSubsample: true }).toFile(join(out, "screens", `${name}.webp`))
    await sharp(image).webp({ quality: 76, smartSubsample: true }).toFile(join(out, "screens", `${name}@2x.webp`))
    if (problems.length) console.log(screen.id, scheme, problems)
    await page.close()
  }
}

/** Where a screen loads from. A sheet opens over the screen that leads to it. */
function addressOf(project: Pick<Project, "screens" | "links">, screen: Screen): string {
  const from = screen.presentation === "sheet" && project.links.find((link) => link.to === screen.id && link.from !== screen.id)?.from
  const under = from ? project.screens.find((one) => one.id === from)?.path : undefined
  return under ? `${under}${under.includes("?") ? "&" : "?"}__splay_open=${encodeURIComponent(screen.path)}` : screen.path
}

/** `/crew/[id]` in light is `crew-id-light`. */
function fileOf(screen: Screen, scheme: string): string {
  return `${screen.id.replace(/[[\]]/g, "").replace(/^\//, "").replaceAll("/", "-") || "today"}-${scheme}`
}


await new SampleBuild().run()
const leaks = new PrivacyCheck({ projects: false }).run([out, join(site, "src/data")])
if (leaks.length) throw new Error(`The sample names this computer:\n${leaks.join("\n")}`)
for (const file of ["app.js", "frame.js", "source.json"]) console.log(file, (readFileSync(join(out, file)).length / 1024).toFixed(0), "KB")
