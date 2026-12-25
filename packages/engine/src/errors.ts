/** Why the engine said no. `stale` means "look again and retry"; the others need a different request. */
export type EngineErrorCode = "refused" | "stale" | "missing" | "conflict" | "outside" | "unparseable" | "unchanged" | "not-expo"

/**
 * A refusal the person can read. `message` says what is in the way, `hint` what to do instead.
 * Whenever one is thrown, no file has been changed.
 */
export class EngineError extends Error {
  /** Machine-readable reason, for callers that react to staleness or conflicts. */
  readonly code: EngineErrorCode
  /** What the person can do about it. */
  readonly hint?: string

  /** Creates a refusal with a plain-English message and an optional next step. */
  constructor(code: EngineErrorCode, message: string, hint?: string) {
    super(message)
    this.name = "EngineError"
    this.code = code
    if (hint) this.hint = hint
  }
}

/** Shorthand for the most common refusal. */
export function refuse(message: string, hint?: string): never {
  throw new EngineError("refused", message, hint)
}
