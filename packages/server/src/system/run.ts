import { execFile } from "node:child_process"

/** How a short command ended. */
export interface Ran { code: number; stdout: string; stderr: string }

/** Runs a short command to its end and never throws: a missing program is code 127. No shell is involved. */
export function run(command: string, args: string[], options: { cwd?: string; timeout?: number; env?: NodeJS.ProcessEnv } = {}): Promise<Ran> {
  return new Promise((done) => {
    execFile(command, args, { timeout: 15_000, maxBuffer: 64 * 1024 * 1024, ...options }, (error, stdout, stderr) => {
      const failure = error as (Error & { code?: number | string }) | null
      const code = !failure ? 0 : failure.code === "ENOENT" ? 127 : typeof failure.code === "number" ? failure.code : 1
      done({ code, stdout, stderr })
    })
  })
}
