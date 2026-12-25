/** `node:os` and `node:child_process` for the engine in the browser: no home folder, and no git to ask. */
export const homedir = (): string => "/home"
export const execFileSync = (): never => { throw new Error("There are no programs to run in a page.") }
