import { mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { loginEnvironment } from "../src/shell.ts"

let folder: string
beforeEach(() => void (folder = realpathSync(mkdtempSync(join(tmpdir(), "splay-shell-")))))
afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(folder, { recursive: true, force: true })
})

/** Makes a real shell that runs some lines of its own before what it is asked, like one with a `.zshrc`. */
function shell(lines: string): void {
  const file = join(folder, "shell")
  writeFileSync(file, `#!/bin/sh\n[ "$1" = "-ilc" ] || exit 9\n${lines}\neval "$2"\n`, { mode: 0o755 })
  vi.stubEnv("SHELL", file)
}

test("finds what only the shell's own setup adds, whatever else it prints", async () => {
  shell(`echo "Welcome back! {}"\nexport PATH="/my/tools:$PATH" GREETING='two "words"'\ntrap 'echo bye' EXIT`)
  const env = await loginEnvironment(process.execPath)
  expect(env.PATH).toMatch(/^\/my\/tools:/)
  expect(env.GREETING).toBe('two "words"')
  expect(Object.keys(env).filter((name) => /^SPLAY_(NODE|MARK)$/.test(name))).toEqual([])
})

test("the app's own Node comes last, also from a folder with a space and a quote in its name", async () => {
  shell("")
  const node = join(folder, "it's my node")
  symlinkSync(process.execPath, node)
  expect((await loginEnvironment(node)).PATH!.split(":").at(-1)).toBe(dirname(node))
})

test.each([["fails", "exit 1", 10_000], ["never ends", "exec sleep 60", 300]])("a shell that %s leaves the usual folders", async (_how, lines, patience) => {
  shell(lines)
  expect((await loginEnvironment(process.execPath, patience)).PATH).toBe(`${process.env.PATH}:/opt/homebrew/bin:/usr/local/bin:${dirname(process.execPath)}`)
})

test("a shell that isn't there leaves the usual folders", async () => {
  vi.stubEnv("SHELL", join(folder, "nope"))
  expect((await loginEnvironment(process.execPath)).PATH).toContain("/opt/homebrew/bin")
})
