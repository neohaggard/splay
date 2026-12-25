import type { Api, ServerEvent } from "@splay/protocol"

/** How the studio is connected right now. `unauthorized` means the tab outlived the server that opened it. */
export type Connection = "connecting" | "open" | "lost" | "unauthorized"

/** Everything the studio needs from the outside. The real server and the mock both implement it, and nothing else may know which is in use. */
export interface Client {
  call<M extends keyof Api>(method: M, input: Api[M]["in"]): Promise<Api[M]["out"]>
  onEvent(fn: (event: ServerEvent) => void): () => void
  onConnection(fn: (state: Connection) => void): () => void
  /** Where a screen loads from, inside its own frame. `base` is a `previewUrl`; `over` is the screen a sheet covers. */
  frameUrl(base: string, frame: string, path: string, options?: { over?: string }): string
}

/** A failure with plain words for the user and, when there is one, a way forward. */
export class ApiError extends Error {
  constructor(message: string, readonly hint?: string, readonly status = 500, readonly code?: string) { super(message); this.name = "ApiError" }
}

export class Emitter<T> {
  private readonly listeners = new Set<(value: T) => void>()
  on(fn: (value: T) => void) { this.listeners.add(fn); return () => { this.listeners.delete(fn) } }
  emit(value: T) { this.listeners.forEach(fn => fn(value)) }
}
