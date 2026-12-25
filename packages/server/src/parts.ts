import { Engine } from "@splay/engine"
import type { Parts } from "./ports.ts"
import { realPreview } from "./preview.ts"

/** The real engine and preview. `assets` is the preview's built files when it was bundled into another package. */
export function realParts(assets?: string): Parts {
  return { openSource: (root, options) => Engine.open(root, options), ...realPreview(assets) }
}
