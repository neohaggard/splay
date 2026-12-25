import { execFileSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { buildAssets } from "../../build.mjs"
import { fixture, testApps } from "./fixtures.ts"

const here = path.dirname(fileURLToPath(import.meta.url))

/** Makes the copies the tests run, leaving out secrets and native projects. The real apps are only read. */
export default async function setup(): Promise<void> {
  await buildAssets()

  // The sample with its latest source. Other apps are copied once, since someone may be working in the originals
  for (const { name, from } of testApps()) if (name === "shoal" || !fs.existsSync(fixture(name))) copy(from, fixture(name))

  // The tiny app, on the sample's packages
  copy(path.join(here, "../plain"), fixture("plain"))
  if (!fs.existsSync(path.join(fixture("plain"), "node_modules"))) {
    clone(path.join(fixture("shoal"), "node_modules"), path.join(fixture("plain"), "node_modules"))
  }
  fs.cpSync(path.join(here, "../plain/pretend-native"), path.join(fixture("plain"), "node_modules/pretend-native"), { recursive: true })
}

/** Copies one file or folder. On a Mac `-c` shares storage, so even `node_modules` takes a moment. */
function clone(from: string, to: string): void { execFileSync("cp", [process.platform === "darwin" ? "-Rc" : "-R", from, to]) }

/** Copies an app's own files afresh, and its packages once. Folders are walked three levels deep, which covers monorepos. */
function copy(from: string, to: string, depth = 0): void {
  fs.mkdirSync(to, { recursive: true })
  const names = fs.readdirSync(from)
  for (const name of fs.readdirSync(to)) if (!names.includes(name) && name !== "node_modules") fs.rmSync(path.join(to, name), { recursive: true, force: true })
  for (const name of names) {
    if (/^(\.env.*|\.git|\.expo|\.next|\.turbo|dist|ios|android|pretend-native)$/.test(name)) continue
    const [source, target] = [path.join(from, name), path.join(to, name)]
    if (name === "node_modules") { if (!fs.existsSync(target)) clone(source, target) }
    else if (depth < 2 && fs.lstatSync(source).isDirectory()) copy(source, target, depth + 1)
    else {
      fs.rmSync(target, { recursive: true, force: true })
      clone(source, target)
    }
  }
}
