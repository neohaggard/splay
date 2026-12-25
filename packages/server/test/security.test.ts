import { mkdirSync, writeFileSync } from "node:fs"
import { request, type OutgoingHttpHeaders } from "node:http"
import { networkInterfaces } from "node:os"
import { join } from "node:path"
import { TOKEN_HEADER } from "@splay/protocol"
import { afterAll, beforeAll, describe, expect, test } from "vitest"
import WebSocket from "ws"
import { SplayServer } from "../src/index.ts"
import { TinyApp } from "./support/app.ts"
import { StudioClient } from "./support/client.ts"
import { FakeParts } from "./support/fakeParts.ts"

const app = new TinyApp()
let server: SplayServer
let studio: StudioClient
let port: number

beforeAll(async () => {
  const studioDir = join(app.base, "studio")
  mkdirSync(join(studioDir, "assets"), { recursive: true })
  writeFileSync(join(studioDir, "index.html"), `<!doctype html><script>theme()</script><script type="module" src="/assets/app.js"></script>`)
  writeFileSync(join(studioDir, "assets/app.js"), "studio()")
  writeFileSync(join(app.base, "outside.txt"), "private")
  server = new SplayServer({ parts: new FakeParts(), studioDir, home: app.home, port: 4540 })
  studio = new StudioClient(await server.start())
  port = Number(new URL(studio.base).port)
  await server.open(app.root)
})

afterAll(async () => {
  await server.close()
  app.remove()
})

/** A raw request, because `fetch` won't let a test forge a Host. */
function send(path: string, { method = "POST", headers = {}, host = "127.0.0.1" }: { method?: string; headers?: OutgoingHttpHeaders; host?: string } = {}): Promise<{ status: number; body: string; headers: Record<string, unknown> }> {
  return new Promise((done, fail) => {
    const req = request({ host, port, path, method, headers: { "content-type": "application/json", ...headers }, timeout: 2000 }, (res) => {
      let body = ""
      res.on("data", (chunk) => (body += chunk)).on("end", () => done({ status: res.statusCode!, body, headers: res.headers }))
    })
    req.on("error", fail).on("timeout", () => req.destroy(new Error("timeout")))
    req.end(method === "POST" ? "{}" : undefined)
  })
}

/** How a WebSocket handshake ends: `open`, or the HTTP status it was refused with. */
function handshake(protocols: string[], origin?: string): Promise<string | number> {
  return new Promise((done) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/events`, protocols, { origin })
    socket.on("open", () => (socket.terminate(), done("open"))).on("unexpected-response", (_, res) => done(res.statusCode!)).on("error", () => {})
  })
}

describe("who can call the API", () => {
  test("the studio can", async () => {
    expect((await send("/api/project.get", { headers: { [TOKEN_HEADER]: studio.token, origin: studio.base } })).status).toBe(200)
  })

  test("nobody can without this launch's token", async () => {
    expect((await send("/api/project.get")).status).toBe(401)
    expect((await send("/api/project.get", { headers: { [TOKEN_HEADER]: "x".repeat(studio.token.length) } })).status).toBe(401)
    expect((await send(`/api/project.get?token=${studio.token}`)).status).toBe(401)
    expect((await send("/api/project.get", { headers: { cookie: `${TOKEN_HEADER}=${studio.token}` } })).status).toBe(401)
  })

  test.each(["https://evil.example", "null", "http://127.0.0.1:4100", "http://home.app.localhost:4100", "http://localhost:3000"])("a page at %s can't, even with the token", async (origin) => {
    expect((await send("/api/edit.apply", { headers: { [TOKEN_HEADER]: studio.token, origin } })).status).toBe(403)
  })

  test("a website can't by pointing its own name at this machine", async () => {
    for (const host of [`evil.example:${port}`, `home.app.localhost:${port}`, "127.0.0.1"]) {
      expect((await send("/api/project.get", { headers: { [TOKEN_HEADER]: studio.token, host } })).status).toBe(403)
      expect((await send("/", { method: "GET", headers: { host } })).status).toBe(403)
    }
  })

  test("a preflight gets no permission", async () => {
    const answer = await send("/api/edit.apply", { method: "OPTIONS", headers: { origin: "https://evil.example", "access-control-request-method": "POST", "access-control-request-headers": TOKEN_HEADER } })
    expect(answer.status).toBeGreaterThanOrEqual(400)
    expect(Object.keys(answer.headers).filter((name) => name.startsWith("access-control"))).toEqual([])
  })

  test("a form can't post to it", async () => {
    expect((await send("/api/project.get", { headers: { [TOKEN_HEADER]: studio.token, "content-type": "text/plain" } })).status).toBe(405)
  })

  test("events need the same", async () => {
    expect(await handshake(["splay", studio.token], studio.base)).toBe("open")
    expect(await handshake(["splay"], studio.base)).toBe(401)
    expect(await handshake(["splay", "wrong"], studio.base)).toBe(401)
    expect(await handshake(["splay", studio.token], "http://home.app.localhost:4100")).toBe(403)
  })

  test("other machines can't reach it at all", async () => {
    const address = Object.values(networkInterfaces()).flat().find((one) => one && one.family === "IPv4" && !one.internal)?.address
    if (!address) return
    await expect(send("/", { method: "GET", host: address, headers: { host: `127.0.0.1:${port}` } })).rejects.toThrow(/ECONNREFUSED|timeout/)
  })
})

describe("what the page gives away", () => {
  test("the page holds no token and can't be framed", async () => {
    const page = await send("/", { method: "GET" })
    expect(page.status).toBe(200)
    expect(page.body).not.toContain(studio.token)
    expect(page.headers["x-frame-options"]).toBe("DENY")
    expect(page.headers["content-security-policy"]).toContain("frame-ancestors 'none'")
    expect(page.headers["content-security-policy"]).toMatch(/script-src 'self' 'sha256-[^']+';/)
  })

  test.each(["/../outside.txt", "/%2e%2e/outside.txt", "/..%2foutside.txt", "/assets/../../outside.txt", "/%00", "//etc/passwd"])("%s doesn't leave the studio's folder", async (path) => {
    const answer = await send(path, { method: "GET" })
    expect(answer.body).not.toContain("private")
    expect(answer.body).not.toContain("root:")
  })

  test("the folder browser lists folders and never files", async () => {
    const { entries } = await studio.call("projects.browse", { path: app.base })
    expect(entries.map((entry) => entry.name)).toEqual(["tiny", "home", "studio"])
    expect(entries[0]!.isExpo).toBe(true)
    expect(JSON.stringify(entries)).not.toContain("outside.txt")
  })
})
