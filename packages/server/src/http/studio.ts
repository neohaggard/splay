import { createHash } from "node:crypto"
import { existsSync, readFileSync, statSync } from "node:fs"
import type { ServerResponse } from "node:http"
import { extname, join, normalize } from "node:path"
import { inside } from "../system/paths.ts"

/** File types the studio's build contains. */
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp",
  ".ico": "image/x-icon", ".woff2": "font/woff2", ".woff": "font/woff", ".mp4": "video/mp4", ".webmanifest": "application/manifest+json",
}

/** Shown when the studio hasn't been built, which only happens when working on Splay itself. */
const UNBUILT = `<!doctype html><meta charset="utf-8"><title>Splay</title><body style="font:16px system-ui;margin:15vh auto;max-width:32rem">
<h1>The studio isn't built</h1><p>Run <code>bun run build</code> in Splay's folder, then reload.</p>`

/** Serves the studio's build. These files hold no secrets, so they need no token; everything they do goes through the gate. */
export class StudioFiles {
  constructor(private readonly dir: string) {}

  /** Answers a GET. Unknown addresses get the page itself, so the studio can route. */
  serve(url: string, res: ServerResponse): void {
    // Find the file, never outside the build
    let name: string
    try {
      name = normalize(decodeURIComponent(new URL(url, "http://splay").pathname))
    } catch {
      name = "/"
    }
    const wanted = join(this.dir, name)
    const isFile = inside(this.dir, wanted) && existsSync(wanted) && statSync(wanted).isFile()
    if (!isFile && extname(name)) return void res.writeHead(404, { "content-type": "text/plain" }).end("Not found")
    const path = isFile ? wanted : join(this.dir, "index.html")

    // The page carries the rules for what it may load; hashed files can be kept forever
    const type = TYPES[extname(path)] ?? "application/octet-stream"
    const common = { "content-type": type, "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "cross-origin-resource-policy": "same-origin" }
    if (extname(path) !== ".html") {
      const kept = name.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache"
      return void res.writeHead(200, { ...common, "cache-control": kept }).end(readFileSync(path))
    }
    const html = existsSync(path) ? readFileSync(path, "utf8") : UNBUILT
    res.writeHead(200, { ...common, "cache-control": "no-store", "x-frame-options": "DENY", "content-security-policy": StudioFiles.policy(html) }).end(html)
  }

  /** Only our own scripts run, only local pages can be framed, and nothing can frame the studio. */
  private static policy(html: string): string {
    const inline = [...html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((match) => `'sha256-${createHash("sha256").update(match[1] ?? "").digest("base64")}'`)
    return [
      "default-src 'self'",
      `script-src 'self' ${inline.join(" ")}`.trim(),
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "font-src 'self' data:",
      "connect-src 'self' ws://127.0.0.1:* ws://localhost:*",
      "frame-src http://127.0.0.1:* http://localhost:* http://*.localhost:*",
      "frame-ancestors 'none'",
      "base-uri 'none'",
      "form-action 'none'",
    ].join("; ")
  }
}
