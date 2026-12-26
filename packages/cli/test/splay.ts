import { execFileSync, spawn, type ChildProcess } from "node:child_process"
import { join } from "node:path"
import type { FromCommand } from "@splay/protocol"

export const bin = join(import.meta.dirname, "../bin/splay.cjs")

/** The Node to run `splay` with; set it to an older one to check the oldest we support. */
const node = process.env.SPLAY_TEST_NODE ?? process.execPath

/** One run of the real `splay` command. */
export class Splay {
  output = ""
  readonly child: ChildProcess
  readonly ended: Promise<number | null>
  /** What it told the app that started it. */
  readonly told: FromCommand[] = []

  constructor(args: string[], options: { cwd?: string; home: string; env?: NodeJS.ProcessEnv; /** Start it as the desktop app does, with a channel. */ byApp?: boolean }) {
    this.child = spawn(node, [bin, ...args], { cwd: options.cwd, env: { ...process.env, NO_COLOR: "1", SPLAY_HOME: options.home, ...options.env }, stdio: ["ignore", "pipe", "pipe", ...(options.byApp ? ["ipc" as const] : [])] })
    this.child.stdout!.on("data", (data) => (this.output += data))
    this.child.stderr!.on("data", (data) => (this.output += data))
    this.child.on("message", (message) => this.told.push(message as FromCommand))
    this.ended = new Promise((done) => this.child.once("exit", done))
  }

  /** Waits for something to be printed. */
  async says(pattern: RegExp, patience = 20_000): Promise<RegExpMatchArray> {
    for (const deadline = Date.now() + patience; Date.now() < deadline; await new Promise((done) => setTimeout(done, 50))) {
      const found = this.output.match(pattern)
      if (found) return found
      if (this.child.exitCode !== null) break
    }
    throw new Error(`Splay never said ${pattern}. It said:\n${this.output}`)
  }

  /** The address to open, token included. */
  async url(): Promise<string> {
    return (await this.says(/http:\/\/127\.0\.0\.1:\d+\/#token=\S+/))[0]
  }
}

/** Every running command line that mentions some text, apart from this lookup. */
export function commandsWith(text: string): string[] {
  return execFileSync("ps", ["-axo", "pid=,command="], { encoding: "utf8", maxBuffer: 1 << 26 }).split("\n").filter((line) => line.includes(text))
}
