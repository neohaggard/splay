import { existsSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { SplayError } from "../errors.ts"
import { run } from "./run.ts"

/** An editor and how it is told to open a line. */
interface Editor { app: string; command: string; args(file: string, line: number, column: number): string[] }

const goto = (file: string, line: number, column: number) => ["-g", `${file}:${line}:${column}`]
const plain = (file: string, line: number, column: number) => [`${file}:${line}:${column}`]

/** Editors with a command inside their app, so nobody has to install a shell command first. */
const EDITORS: Editor[] = [
  { app: "Cursor", command: "Contents/Resources/app/bin/cursor", args: goto },
  { app: "Visual Studio Code", command: "Contents/Resources/app/bin/code", args: goto },
  { app: "Windsurf", command: "Contents/Resources/app/bin/windsurf", args: goto },
  { app: "Zed", command: "Contents/MacOS/cli", args: plain },
  { app: "Sublime Text", command: "Contents/SharedSupport/bin/subl", args: plain },
  { app: "WebStorm", command: "Contents/MacOS/webstorm", args: (file, line, column) => ["--line", String(line), "--column", String(column), file] },
]

/** Opens source in the user's own editor: the one that is running, or else the first one installed. */
export class EditorOpener {
  async open(file: string, line: number, column: number): Promise<void> {
    const command = await this.find()
    const ran = await run(command.path, command.editor.args(file, line, column))
    if (ran.code !== 0) throw new SplayError(`${command.editor.app} didn't open ${file}.`, ran.stderr.trim().split("\n")[0])
  }

  private async find(): Promise<{ path: string; editor: Editor }> {
    // Installed in either Applications folder
    const installed = EDITORS.flatMap((editor) =>
      ["/Applications", join(homedir(), "Applications")].map((folder) => ({ path: join(folder, `${editor.app}.app`, editor.command), editor })),
    ).filter(({ path }) => existsSync(path))

    // Elsewhere, VS Code's command is on PATH when it is installed
    if (!installed.length) {
      const code = EDITORS[1]!
      if ((await run("code", ["--version"])).code === 0) return { path: "code", editor: code }
      throw new SplayError("Splay didn't find an editor it can open.", "It knows Cursor, VS Code, Windsurf, Zed, Sublime Text and WebStorm.")
    }

    // Prefer the one already in use
    const running = (await run("ps", ["-axo", "comm="])).stdout
    return installed.find(({ editor }) => running.includes(`/${editor.app}.app/`)) ?? installed[0]!
  }
}
