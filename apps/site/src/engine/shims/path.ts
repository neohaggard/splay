/** `node:path` for the engine in the browser. */
import path from "path-browserify"

export const { basename, dirname, extname, isAbsolute, join, normalize, relative, resolve, sep } = path
export const posix = path
export default path
