import { createReadStream, existsSync, statSync } from "node:fs"
import { createServer, type Server } from "node:http"
import { extname, join, normalize, sep } from "node:path"

const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png", ".woff2": "font/woff2", ".ttf": "font/ttf", ".txt": "text/plain; charset=utf-8", ".xml": "application/xml" }

/** Serves a folder the way a plain static host does, for the scripts that look at the site in a browser. */
export class StaticServer {
  readonly url: string
  private readonly server: Server

  private constructor(server: Server, url: string) {
    this.server = server
    this.url = url
  }

  /** Starts on this machine only. With a base, the folder is served under that path and nothing else is. */
  static async start(folder: string, port: number, base = ""): Promise<StaticServer> {
    const server = createServer((request, response) => {
      const path = decodeURIComponent(new URL(request.url ?? "/", "http://localhost").pathname)
      if (!path.startsWith(`${base}/`)) return void response.writeHead(404).end()
      let file = join(folder, normalize(path.slice(base.length)))
      if (file !== folder && !file.startsWith(folder.replace(/\/$/, "") + sep)) return void response.writeHead(403).end()
      if (existsSync(file) && statSync(file).isDirectory()) file = join(file, "index.html")
      if (!existsSync(file)) return void response.writeHead(404).end()
      response.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" })
      createReadStream(file).pipe(response)
    })
    await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve))
    return new StaticServer(server, `http://127.0.0.1:${port}${base}`)
  }

  /** Stops, without waiting for browsers to let go. */
  async close(): Promise<void> {
    this.server.closeAllConnections()
    await new Promise<void>((resolve) => this.server.close(() => resolve()))
  }
}
