import type { IncomingHttpHeaders } from "node:http"

/** Names that can only mean this machine. `10.0.2.2` is how an Android emulator calls the computer it runs on. */
const LOCAL = /^(([\w-]+\.)*localhost|127\.0\.0\.1|\[::1\]|10\.0\.2\.2)(?::(\d+))?$/

/** Whether a host, with or without a port, is this machine. Given a port, it has to be that one. */
const isLocal = (host: string, port?: number) => {
  const found = LOCAL.exec(host)
  return found !== null && (port === undefined || found[3] === String(port))
}

/**
 * Whether a request comes from this machine's own pages and tools, and not from a website that happens to be open. Any
 * site can make a browser call `127.0.0.1`, and what listens here answers with the app's source.
 *
 * - **Host**: a site can point its own name at this machine.
 * - **Origin**: sent with every WebSocket, POST and cross-origin read. With `port`, only pages from there may ask.
 * - **Sec-Fetch-Site**: tells apart a `<script>` on another site, which has no origin. Opening a page is fine: what may
 *   show it in a frame is up to the page.
 */
export function isFromHere(headers: IncomingHttpHeaders, port?: number): boolean {
  const { host = "", origin } = headers
  if (!isLocal(host, port)) return false
  if (origin !== undefined && /^https?:|^null$/.test(origin) && !(/^http:/.test(origin) && isLocal(origin.slice("http://".length), port))) return false
  return origin !== undefined || headers["sec-fetch-site"] !== "cross-site" || headers["sec-fetch-mode"] === "navigate"
}
