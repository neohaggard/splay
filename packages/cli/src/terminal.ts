import type { ServerEvent } from "@splay/protocol"
import type { SplayError } from "@splay/server"

const colour = (code: number) => (text: string) => (process.stdout.isTTY && !process.env.NO_COLOR ? `\u001b[${code}m${text}\u001b[0m` : text)
const bold = colour(1)
const dim = colour(2)
const red = colour(31)
const green = colour(32)

/** What Splay prints. Few lines, and every problem comes with its next step. */
export class Terminal {
  private started = Date.now()
  private stage = ""

  /** Printed once the server is listening. */
  welcome(url: string): void {
    console.log(`\n  ${bold("Splay")}  ${url}\n  ${dim("Press Ctrl+C to stop.")}\n`)
  }

  /** Follows a project as it opens. Progress inside a stage stays in the studio. */
  follow(event: ServerEvent): void {
    if (event.type !== "boot" || event.stage === this.stage) return
    this.stage = event.stage
    if (event.stage === "reading") this.started = Date.now()
    const words = { installing: "Installing the sample app's packages from npm. This happens once and can take a minute.", reading: "Reading your app", starting: "Starting Expo", bundling: "Building the preview", ready: `${green("Ready")} in ${((Date.now() - this.started) / 1000).toFixed(1)}s`, failed: `${red("The app didn't start.")} ${event.detail ?? ""}` }
    console.log(`  ${words[event.stage]}`)
  }

  problem(error: Pick<SplayError, "message" | "hint">): void {
    console.error(`\n  ${red(error.message)}${error.hint ? `\n  ${error.hint}` : ""}\n`)
  }

  /** `splay --help`. */
  help(): void {
    console.log(`
  ${bold("splay")} [path]     See every screen of an Expo app on one canvas, and change it there.
                   Without a path it opens this folder, or lets you pick a project.

  --sample         Open the sample app
  --port <number>  Use this port (otherwise 4500, or the next free one)
  --no-open        Don't open the browser
  --version, --help
`)
  }
}
