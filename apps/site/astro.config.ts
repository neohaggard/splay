import { fileURLToPath } from "node:url"
import { defineConfig } from "astro/config"
import { noticesPlugin } from "../../scripts/notices.ts"

const shim = (name: string) => fileURLToPath(new URL(`./src/engine/shims/${name}.ts`, import.meta.url))
const SHIMS: Record<string, string> = { "node:fs": shim("fs"), "node:path": shim("path"), "node:os": shim("system"), "node:child_process": shim("system") }

/** The engine is written for Node. In the page it gets files in memory instead of a disk; everything else keeps the real thing. */
const engineInPage = {
  name: "splay:engine-in-page",
  enforce: "pre" as const,
  resolveId(this: { environment: { name: string } }, id: string, importer?: string) { return this.environment.name === "client" && importer?.includes("/packages/engine/") ? SHIMS[id] : undefined },
}

const notices = noticesPlugin({ title: "This site includes these packages and fonts. The sample app's are in sample/THIRD_PARTY_NOTICES.txt.", fonts: ["@fontsource-variable/mona-sans", "@fontsource-variable/martian-mono"], resolve: (name: string) => fileURLToPath(new URL(`./node_modules/${name}/package.json`, import.meta.url)) })

/**
 * Static files only, for any host. `SITE_URL` is where it will live, for the share card and the canonical address;
 * `SITE_BASE` is for hosting under a folder.
 */
export default defineConfig({
  site: process.env.SITE_URL,
  base: process.env.SITE_BASE ?? "/",
  devToolbar: { enabled: false },
  build: { inlineStylesheets: "always" },
  vite: { plugins: [engineInPage, notices], optimizeDeps: { include: ["path-browserify", "@babel/parser"] } },
})
