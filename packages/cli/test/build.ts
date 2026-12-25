import { execFileSync } from "node:child_process"
import { join } from "node:path"

/** The tests run the built command, the way a user does. */
export default function setup(): void {
  execFileSync(process.execPath, [join(import.meta.dirname, "../build.mjs")], { stdio: "inherit" })
}
