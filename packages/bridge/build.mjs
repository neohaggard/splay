/** Builds the code that runs outside Splay's server: inside the app's Expo process, and inside each previewed screen. */
import { build } from "esbuild"
import { randomUUID } from "node:crypto"
import { cp, mkdir, readdir, rename, rm } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"

const here = path.dirname(fileURLToPath(import.meta.url))

/**
 * Builds everything into `outdir`, and returns it with every file that went in. Files are finished in a folder of their own and then moved in one by
 * one, so previews starting at the same moment, or already running, never see half a file.
 */
export async function buildAssets(outdir = path.join(here, "dist")) {
  const making = path.join(outdir, `.making-${randomUUID()}`)
  await mkdir(path.join(making, "web"), { recursive: true })
  const source = (file) => path.join(here, "src", file)
  const [node, page] = await Promise.all([
    build({
      entryPoints: { guard: source("inside/guard.ts"), worker: source("inside/worker.ts"), "metro.config": source("inside/metroConfig.ts") },
      bundle: true, platform: "node", format: "cjs", target: "node22", outExtension: { ".js": ".cjs" }, outdir: making, logLevel: "warning", metafile: true, absWorkingDir: here,
    }),
    build({
      entryPoints: { frame: source("frame/main.ts") },
      bundle: true, format: "iife", target: "es2022", minify: true, outdir: making, logLevel: "warning", define: { "process.env.NODE_ENV": '"production"' }, metafile: true, absWorkingDir: here,
    }),
    cp(source("web"), path.join(making, "web"), { recursive: true }),
  ])
  await mkdir(path.join(outdir, "web"), { recursive: true })
  for (const file of await readdir(making, { recursive: true })) if (/\.c?js$/.test(file)) await rename(path.join(making, file), path.join(outdir, file))
  await rm(making, { recursive: true, force: true })
  return { outdir, inputs: [node, page].flatMap((built) => Object.keys(built.metafile.inputs)).map((file) => path.resolve(here, file)) }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await buildAssets()
