/** A failure worth showing as it is: what happened in plain words, and what to do about it. */
export class PreviewError extends Error {
  /** The next step for the person, when there is one. */
  readonly hint?: string
  /** The raw output behind it, for a "show details" control. */
  readonly detail?: string

  constructor(message: string, options: { hint?: string; detail?: string } = {}) {
    super(message)
    this.name = "PreviewError"
    if (options.hint) this.hint = options.hint
    if (options.detail) this.detail = options.detail
  }
}
