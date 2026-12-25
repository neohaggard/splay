import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { fileURLToPath } from "node:url"
import { defineConfig, type Plugin } from "vite"
import { noticesPlugin } from "../../scripts/notices.ts"

/** Serves the sample's screens at `/preview/<route>`, the way a real preview server would. */
const samplePreview = (): Plugin => ({
  name: "splay:sample-preview",
  configureServer(server) { server.middlewares.use((req, _res, next) => { if (req.url?.startsWith("/preview")) req.url = "/mock-frame.html"; next() }) },
})

/**
 * `bun run dev` runs on the mock. To work against a real server, start it with SPLAY_DEV_ORIGIN=http://localhost:4417 and run
 * `SPLAY_SERVER=http://127.0.0.1:45xx bun run dev`, then open the page with the `#token=` the server printed.
 */
const server = process.env.SPLAY_SERVER

export default defineConfig(({ command }) => ({
  plugins: [react(), tailwindcss(), ...(server ? [] : [samplePreview()]), noticesPlugin({ title: "Splay's studio includes these packages and fonts.", fonts: ["@fontsource-variable/mona-sans", "@fontsource-variable/martian-mono"], resolve: (name: string) => fileURLToPath(new URL(`./node_modules/${name}/package.json`, import.meta.url)) })],
  define: { "import.meta.env.VITE_MOCK": JSON.stringify(command === "serve" && !server ? "1" : "0") },
  // It is read from this computer, where one file of any size is quickest
  build: { target: "es2023", chunkSizeWarningLimit: 1000 },
  // The mock and a real server can run side by side (`--bypass-lock`), so each keeps its own cache.
  cacheDir: server ? "node_modules/.vite-server" : "node_modules/.vite",
  server: { proxy: server ? { "/api": server, "/events": { target: server, ws: true, changeOrigin: true } } : undefined },
}))
