/** What Splay tells the code it loads into the app's own Expo process. Passed as one JSON environment variable. */
export interface InsideEnv {
  /** The app's folder. */
  projectRoot: string
  /** The outermost folder the app owns: the monorepo root, or the app's folder. Nothing under it may be written. */
  guardRoot: string
  /** Where writes meant for `guardRoot` go instead, at the same relative path. */
  overlay: string
  /** Packages taken from `webDeps` because the app doesn't have its own: `react-dom`, `react-native-web`. */
  supplied: string[]
  /** A folder holding `node_modules` with react-native-web and react-dom. */
  webDeps: string
  /** Where small wrapper modules are written. Metro watches it. */
  generated: string
  /** Splay's own built files. */
  assets: string
  /** Names this run of Expo. Splay sends it with every request, and an Expo that is somebody else's turns it away. */
  run: string
}

/** The header with `InsideEnv.run`. */
export const RUN_HEADER = "x-splay-run"

const KEY = "SPLAY_INSIDE"

/** Writes the settings into an environment for a child process. */
export function encodeInsideEnv(env: InsideEnv): Record<string, string> {
  return { [KEY]: JSON.stringify(env) }
}

/** Reads the settings back inside Expo's process or one of its workers. */
export function readInsideEnv(): InsideEnv | null {
  const raw = process.env[KEY]
  return raw ? (JSON.parse(raw) as InsideEnv) : null
}
