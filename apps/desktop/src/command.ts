import { spawn, type ChildProcess } from "node:child_process"
import { join } from "node:path"
import type { FromCommand, ToCommand } from "@splay/protocol"

/** What a `splay` can't do, in its own words. */
export type Problem = Extract<FromCommand, { problem: unknown }>["problem"]

/** The app's own folder, which holds the `splay` command and the Node it runs on. */
const resources = process.resourcesPath
export const node = join(resources, "node/bin/node")

/**
 * One running `splay`: the same command people run in a terminal, on the app's own Node. It ends when its channel to the
 * app closes, so it can't outlive the app, however that ends.
 */
export class Command {
  /** The address to show, or nothing when it ended before it had one. */
  readonly url: Promise<string | undefined>
  readonly ended: Promise<void>
  /** Why it ended before it had an address, when it said so. */
  failure?: Problem
  private readonly child: ChildProcess

  /** `log` is the open file that gets everything it prints. `onProblem` hears what goes wrong once there is an address. */
  constructor(env: NodeJS.ProcessEnv, log: number, onProblem: (problem: Problem) => void) {
    // Not started in a project, because `splay` opens the one it is started in
    this.child = spawn(node, [join(resources, "splay/bin/splay.cjs"), "--no-open"], { cwd: resources, env, stdio: ["ignore", log, log, "ipc"] })
    this.ended = new Promise((done) => {
      this.child.once("exit", () => done())
      this.child.once("error", () => done())
    })
    this.url = new Promise((done) => {
      let hasUrl = false
      this.child.on("message", (message: FromCommand) => {
        if ("url" in message) {
          hasUrl = true
          done(message.url)
        } else if (hasUrl) onProblem(message.problem)
        else this.failure = message.problem
      })
      void this.ended.then(() => done(undefined))
    })
  }

  /** Opens a folder in place of what it has open. */
  async open(folder: string): Promise<void> {
    if (await this.url && this.child.connected) this.child.send({ open: folder } satisfies ToCommand)
  }

  /** Asks it to end, with the Expo and simulators it started. After ten seconds it is made to, and its own watchdog clears up. */
  async stop(): Promise<void> {
    if (this.child.connected) this.child.disconnect()
    const insist = setTimeout(() => this.child.kill("SIGKILL"), 10_000)
    await this.ended
    clearTimeout(insist)
  }
}
