/** A separate Splay-like process for the crash test: opens a project with stand-in parts, prints pids, then waits. */
import { SplayServer } from "../../src/index.ts"
import { FakeParts } from "./fakeParts.ts"

const [root, home, port] = process.argv.slice(2)
const parts = new FakeParts()
const server = new SplayServer({ parts, studioDir: home!, home, port: Number(port) })
const url = await server.start()
await server.open(root!)
console.log(JSON.stringify({ url, preview: parts.started[0] }))
