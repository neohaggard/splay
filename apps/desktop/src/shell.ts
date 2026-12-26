import { execFile } from "node:child_process"
import { randomUUID } from "node:crypto"
import { dirname } from "node:path"

/** How long a login shell may take. Some set up a lot, and one that waits for an answer never ends. */
const PATIENCE = 10_000

/**
 * The environment a terminal would have. An app opened from Finder gets a bare one, without the PATH that Homebrew, nvm
 * and the like add, so the person's own login shell is asked. Interactive, because nvm lives in `.zshrc`.
 *
 * `node` is the Node inside the app. Its folder goes last in PATH: the person's own tools win, and `npm` is always there.
 */
export async function loginEnvironment(node: string, patience = PATIENCE): Promise<NodeJS.ProcessEnv> {
  const found = await ask(node, patience) ?? { ...process.env, PATH: `${process.env.PATH ?? "/usr/bin:/bin"}:/opt/homebrew/bin:/usr/local/bin` }
  return { ...found, PATH: `${found.PATH}:${dirname(node)}` }
}

/** What the shell says its environment is, between two marks, since shells also print greetings. Nothing when it fails. */
function ask(node: string, patience: number): Promise<NodeJS.ProcessEnv | undefined> {
  // Passed as variables, so no shell has to understand another one's quotes
  const mark = randomUUID()
  const command = `"$SPLAY_NODE" -e "const { SPLAY_NODE, SPLAY_MARK, ...env } = process.env; process.stdout.write(SPLAY_MARK + JSON.stringify(env) + SPLAY_MARK)"`
  return new Promise((done) => {
    const shell = execFile(process.env.SHELL || "/bin/zsh", ["-ilc", command], { env: { ...process.env, SPLAY_NODE: node, SPLAY_MARK: mark }, timeout: patience, killSignal: "SIGKILL", maxBuffer: 16 * 1024 * 1024 }, (_error, stdout) => {
      const text = stdout.split(mark)[1]
      done(text ? (JSON.parse(text) as NodeJS.ProcessEnv) : undefined)
    })
    shell.stdin?.end()
  })
}
