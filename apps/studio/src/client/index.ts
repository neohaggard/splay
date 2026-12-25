import type { Client } from "./client"

export { ApiError, type Client, type Connection } from "./client"

/** The mock is only ever in a build made for it (`VITE_MOCK=1`); the flag folds away, so a real build holds none of it. */
const create = async (): Promise<Client> => {
  if (import.meta.env.VITE_MOCK === "1") return new (await import("../mock/client")).MockClient()
  return new (await import("./http")).HttpClient()
}

export const client: Client = await create()
