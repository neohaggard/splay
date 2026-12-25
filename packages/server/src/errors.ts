/** An error meant for a person: says what went wrong, and `hint` says what to do next. Anything else is a bug. */
export class SplayError extends Error {
  readonly hint?: string
  readonly status: number
  /** The engine's own code, for callers that treat some refusals differently. */
  readonly code?: string

  constructor(message: string, hint?: string, status = 400, code?: string) {
    super(message)
    this.name = "SplayError"
    this.hint = hint
    this.status = status
    this.code = code
  }
}

/** The message of whatever was thrown, for logs and events. */
const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))

/**
 * Turns whatever was thrown into something to show. The engine and the preview throw their own errors with a `hint`;
 * those are meant for people too. The preview's raw output goes to the terminal, or the app's log. Anything else is a bug and says so.
 */
export function explain(error: unknown): SplayError {
  if (error instanceof SplayError) return error
  const { name, hint, code, detail } = (error ?? {}) as { name?: string; hint?: string; code?: string; detail?: string }
  if (detail) console.error(detail)
  if (name === "EngineError" || name === "PreviewError") return new SplayError(messageOf(error), hint ?? detail?.split("\n")[0]?.replace(/^\w*Error: /, "").slice(0, 300), code === "outside" ? 403 : code === "missing" ? 404 : 409, code)
  console.error(error)
  return new SplayError(messageOf(error), "This is a bug in Splay. The terminal has the details, or Help → Show Log in the app.", 500)
}
