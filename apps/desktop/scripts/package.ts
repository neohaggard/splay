/**
 * Makes the app people install, for the computer this runs on: `bun run package:desktop`, after `bun run build`. It is
 * Electron around the built `splay` command and an official Node to run it on. The result is in `.artifacts/desktop`:
 * `Splay.app` and `Splay.dmg` on a Mac. Linux is only for testing.
 */
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import { join, relative } from "node:path"
import { packager } from "@electron/packager"

const desktop = join(import.meta.dirname, ".."), repo = join(desktop, "../.."), command = join(repo, "packages/cli")
const out = join(repo, ".artifacts/desktop"), cache = join(repo, ".artifacts/cache")

/** The Node inside the app, with the sums that nodejs.org lists for each file. Change them together. */
const NODE = {
  version: "24.24.0",
  sums: {
    "darwin-arm64": "a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14",
    "linux-x64": "dde10a3a9dc4b3a942ecd0aef322dd9ed3ad869eebe7988cfba8101efd6ea937",
  } as Record<string, string>,
}

/** One packaged app. */
class Package {
  private readonly platform = process.platform as "darwin" | "linux"
  private readonly target = `${process.platform}-${process.arch}`
  private readonly isMac = process.platform === "darwin"
  private readonly version = (JSON.parse(readFileSync(join(command, "package.json"), "utf8")) as { version: string }).version

  async make(): Promise<string> {
    for (const [file, folder] of [["main.js", command], ["preview", command], ["studio/index.html", command], ["sample/shoal", command], ["main.cjs", desktop]] as const) if (!existsSync(join(folder, "dist", file))) throw new Error(`${relative(repo, folder)}/dist has no ${file}. Run bun run build first.`)
    const node = await this.node()
    rmSync(out, { recursive: true, force: true })
    const folder = await this.electron()
    const contents = this.isMac ? join(folder, "Splay.app/Contents") : folder
    this.fill(join(contents, this.isMac ? "Resources" : "resources"), node, folder)
    return this.isMac ? this.finish(join(folder, "Splay.app")) : folder
  }

  /** Downloads Node once, checks it, and unpacks what the app needs: `node`, `npm` and `npx`. */
  private async node(): Promise<string> {
    const sum = NODE.sums[this.target]
    if (!sum) throw new Error(`The app can't be made for ${this.target} yet, only for ${Object.keys(NODE.sums).join(" and ")}.`)
    const name = `node-v${NODE.version}-${this.target}`, file = join(cache, `${name}.tar.gz`), folder = join(cache, name)
    mkdirSync(cache, { recursive: true })
    if (!existsSync(file)) {
      const answer = await fetch(`https://nodejs.org/dist/v${NODE.version}/${name}.tar.gz`)
      if (!answer.ok) throw new Error(`nodejs.org answered ${answer.status} for ${name}.`)
      writeFileSync(`${file}.part`, Buffer.from(await answer.arrayBuffer()))
      renameSync(`${file}.part`, file)
    }
    if (createHash("sha256").update(readFileSync(file)).digest("hex") !== sum) {
      rmSync(file)
      throw new Error(`${name}.tar.gz isn't the file nodejs.org lists. It was removed; run this again.`)
    }
    rmSync(folder, { recursive: true, force: true })
    execFileSync("tar", ["-xzf", file, "-C", cache, ...["bin/node", "bin/npm", "bin/npx", "lib/node_modules/npm", "LICENSE"].map((part) => `${name}/${part}`)])
    return folder
  }

  /** Electron with the app's own code in it, and nothing else yet. */
  private async electron(): Promise<string> {
    const code = join(out, "code")
    mkdirSync(code, { recursive: true })
    cpSync(join(desktop, "dist/main.cjs"), join(code, "main.cjs"))
    writeFileSync(join(code, "package.json"), JSON.stringify({ name: "splay", productName: "Splay", version: this.version, main: "main.cjs" }))
    const { version } = JSON.parse(readFileSync(join(desktop, "node_modules/electron/package.json"), "utf8")) as { version: string }
    const why = "Splay shows the app in the folder you choose, and writes your changes to it."
    const [folder] = await packager({
      dir: code, out, name: "Splay", platform: this.platform, arch: process.arch as "arm64" | "x64", electronVersion: version, quiet: true, asar: false, prune: false,
      appVersion: this.version, appBundleId: "io.github.neohaggard.splay", appCategoryType: "public.app-category.developer-tools", icon: join(desktop, "icon.icns"),
      usageDescription: { DesktopFolder: why, DocumentsFolder: why, DownloadsFolder: why },
    })
    rmSync(code, { recursive: true })
    return folder!
  }

  /** Puts in the command, its Node, and the licences of everything the app carries. */
  private fill(resources: string, node: string, folder: string): void {
    // npm's links stay as they are; followed, they would point at this computer
    const copy = (from: string, to: string) => cpSync(from, join(resources, to), { recursive: true, verbatimSymlinks: true, filter: (file) => !file.endsWith("main.js.map") })
    for (const part of ["bin", "dist", "package.json"]) copy(join(command, part), `splay/${part}`)
    copy(node, "node")
    // The command's own notices are in its `dist`. A licence that is missing stops the build here
    copy(join(repo, "LICENSE"), "licences/Splay.txt")
    copy(join(folder, "LICENSE"), "licences/Electron.txt")
    copy(join(folder, "LICENSES.chromium.html"), "licences/Chromium.html")
  }

  /**
   * Signs the app for this computer only, since Splay has no Apple certificate, and puts it in a disk image. Node keeps
   * the signature it came with.
   */
  private finish(app: string): string {
    execFileSync("codesign", ["--force", "--deep", "--sign", "-", app], { stdio: "inherit" })
    execFileSync("codesign", ["--verify", "--deep", "--strict", app], { stdio: "inherit" })
    const image = join(out, "image"), file = join(out, "Splay.dmg")
    mkdirSync(image)
    renameSync(app, join(out, "Splay.app"))
    execFileSync("cp", ["-Rc", join(out, "Splay.app"), image])
    symlinkSync("/Applications", join(image, "Applications"))
    execFileSync("hdiutil", ["create", "-quiet", "-volname", "Splay", "-srcfolder", image, "-ov", "-format", "UDZO", file], { stdio: "inherit" })
    rmSync(image, { recursive: true })
    return file
  }
}

const made = await new Package().make()
const size = statSync(made).isFile() ? `, ${(statSync(made).size / 1e6).toFixed(0)} MB` : ""
console.log(`${relative(repo, made)}${size}`)
