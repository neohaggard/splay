/** Builds the `splay` command: one file for the server, beside the studio, the preview's files and the sample app. */
import { existsSync, rmSync } from "node:fs"
import { cp, rename, rm } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { build } from "esbuild"
import { buildAssets } from "../bridge/build.mjs"
import { Notices } from "../../scripts/notices.ts"

const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.join(here, "../..")
// Built beside the last one and swapped in at the end, so a failed build leaves a working `splay`
const finished = path.join(here, "dist")
const dist = path.join(here, `dist-${process.pid}`)
process.on("exit", () => rmSync(dist, { recursive: true, force: true }))

// The server, for the oldest Node we support. Some dependencies are CommonJS and expect `require`
const server = await build({
  entryPoints: { main: path.join(here, "src/main.ts") },
  outdir: dist, bundle: true, platform: "node", format: "esm", target: "node22", logLevel: "warning", sourcemap: true, metafile: true, absWorkingDir: here,
  banner: { js: 'import { createRequire as splayRequire } from "node:module"; const require = splayRequire(import.meta.url);' },
})
const { inputs } = await buildAssets(path.join(dist, "preview"))
new Notices().add([...Object.keys(server.metafile.inputs).map((file) => path.resolve(here, file)), ...inputs]).write(path.join(dist, "THIRD_PARTY_NOTICES.txt"), "Splay includes these packages. The studio's own are in studio/THIRD_PARTY_NOTICES.txt.")
await cp(path.join(repo, "LICENSE"), path.join(dist, "LICENSE"))

// The studio is built by its own package; without it the server explains what is missing
const studio = path.join(repo, "apps/studio/dist")
if (existsSync(studio)) await cp(studio, path.join(dist, "studio"), { recursive: true })
else console.warn("apps/studio isn't built, so this build has no studio in it")

// The sample's source only; its packages are installed when someone first opens it
const sample = path.join(repo, "examples/shoal")
const heavy = new Set(["node_modules", ".expo", "ios", "android", ".git"])
if (existsSync(sample)) await cp(sample, path.join(dist, "sample/shoal"), { recursive: true, filter: (from) => !heavy.has(path.basename(from)) })

await rm(finished, { recursive: true, force: true })
await rename(dist, finished)
