import { Preview } from "@splay/bridge"
import type { Parts, RunningPreview } from "./ports.ts"

/** The real preview, in the shape the server uses. `assets` is its built files when it was bundled into another package. */
export function realPreview(assets?: string): Pick<Parts, "startPreview"> {
  return {
    async startPreview({ root, home, onBoot, onProcess, onSave, onEnd }): Promise<RunningPreview> {
      const preview = await Preview.start({ root, home, assets, onBoot, onProcess, onUpdate: onSave, onEnd })
      return {
        previewUrl: preview.previewUrl,
        metroUrl: preview.metroUrl,
        setState: (state) => preview.setSeed(state),
        stop: () => preview.stop(),
      }
    },
  }
}
