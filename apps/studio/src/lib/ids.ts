import type { ElementId, ElementRef } from "@splay/protocol"

export const parseId = (id: ElementId): ElementRef => {
  const at = id.lastIndexOf("@"), body = at < 0 ? id : id.slice(0, at), hash = body.lastIndexOf("#")
  return { file: body.slice(0, hash), index: Number(body.slice(hash + 1)), hash: at < 0 ? undefined : id.slice(at + 1) }
}

/** The same element whatever version of the file it was read from. */
export const refKey = (ref: ElementRef) => `${ref.file}#${ref.index}`
export const idKey = (id: ElementId) => { const at = id.lastIndexOf("@"); return at < 0 ? id : id.slice(0, at) }
export const toId = (ref: ElementRef): ElementId => (ref.hash ? `${refKey(ref)}@${ref.hash}` : refKey(ref))
export const fileName = (path: string) => path.split("/").pop() ?? path
