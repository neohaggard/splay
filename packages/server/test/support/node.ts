import { spawn, type ChildProcess } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdirSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { build } from "esbuild"

/** Builds a TypeScript entry the way `splay` itself is built, and returns the file for plain Node to run. */
export async function forNode(entry: string): Promise<string> {
  const folder = join(tmpdir(), "splay-test-built")
  mkdirSync(folder, { recursive: true })
  const outfile = join(folder, `${createHash("sha256").update(entry + process.pid).digest("hex").slice(0, 12)}.mjs`)
  await build({ entryPoints: [entry], outfile, bundle: true, platform: "node", format: "esm", target: "node20", logLevel: "error", banner: { js: 'import { createRequire as r } from "node:module"; const require = r(import.meta.url);' } })
  return outfile
}

/** Starts a built entry and returns it with the first line it prints, parsed. */
export async function start<T>(entry: string, args: string[]): Promise<{ child: ChildProcess; said: T }> {
  const child = spawn(process.execPath, [await forNode(entry), ...args], { stdio: ["ignore", "pipe", "inherit"] })
  const said = await new Promise<T>((done, fail) => {
    child.stdout!.once("data", (data) => done(JSON.parse(String(data)) as T))
    child.once("exit", (code) => fail(new Error(`It ended with ${code} before saying anything`)))
  })
  return { child, said }
}
