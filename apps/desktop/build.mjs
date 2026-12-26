/** Builds the app's own code into one file. `scripts/package.ts` puts it together with Electron, Node and `splay`. */
import { fileURLToPath } from "node:url"
import { build } from "esbuild"

const here = fileURLToPath(new URL(".", import.meta.url))
await build({
  entryPoints: { main: "src/main.ts" }, outdir: "dist", outExtension: { ".js": ".cjs" }, absWorkingDir: here,
  bundle: true, platform: "node", format: "cjs", target: "node24", external: ["electron"], logLevel: "warning",
})
