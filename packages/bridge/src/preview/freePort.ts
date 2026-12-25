import net from "node:net"
import { PreviewError } from "./PreviewError.ts"

/** The first port that is free on this machine, from a starting point. It can be gone a moment later. */
export async function freePort(from: number): Promise<number> {
  // An address this machine doesn't have, or has no IPv6 for, can't be taken by anyone
  const isMissing = (error: NodeJS.ErrnoException) => error.code === "EADDRNOTAVAIL" || error.code === "EAFNOSUPPORT"
  const isFree = (port: number, host: string) => new Promise<boolean>((resolve) => {
    const probe = net.createServer()
    probe.once("error", (error: NodeJS.ErrnoException) => resolve(isMissing(error)))
    probe.listen(port, host, () => probe.close(() => resolve(true)))
  })
  // Every address of this machine, because a browser asks `localhost` under each of them
  const isFreeEverywhere = async (port: number) => (await isFree(port, "127.0.0.1")) && (await isFree(port, "::1")) && (await isFree(port, "::"))
  for (let port = from; port < from + 200; port++) if (await isFreeEverywhere(port)) return port
  throw new PreviewError("Splay couldn't find a free port.")
}
