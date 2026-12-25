/** What the page and the app's modules share on `window.__SPLAY__`. The server fills in the first part. */
export interface FrameConfig {
  /** This frame's host label, or null when the preview is opened on its own. */
  frame: string | null
  /** Full address of the app's bundle. */
  bundle: string
  /** Address of files every frame shares. */
  shared: string
  /** Version of the captured storage to start from, or null for none. */
  seed: string | null
  /** The version of the code this page was made for, or null when the code never changes, as on Splay's website. */
  version: number | null
  /** The app's folder on disk, to shorten file names in errors. */
  root: string
  /** The one scheme the app's config allows. */
  lockedScheme: "light" | "dark" | null
  /** Whether the app draws with Skia, which needs its web engine loaded first. */
  canvasKit: boolean

  // Set by the runtime, called by the modules Splay adds to the bundle
  router?: { navigate(path: string): void; push(path: string): void; replace(path: string): void; /** Back to a screen that is still open, or in place of this one. Missing before Expo Router 4. */ dismissTo?(path: string): void }
  nativeOnly?: (missing: { module: string; name: string; reason: string; shown: boolean }) => void
  dynamicColor?: (light: unknown, dark: unknown) => string
  setAppScheme?: (scheme: "light" | "dark" | null) => void
}

declare global {
  interface Window {
    __SPLAY__: FrameConfig
    /** The tags in each file as they are written, by element index. */
    __SPLAY_TAGS__?: Record<string, string[]>
    /** For words with computed parts: each child's source, or 0 for plain words. By file, then element index. */
    __SPLAY_WORDS__?: Record<string, Record<number, (string | 0)[]>>
  }
}

export const config = window.__SPLAY__
