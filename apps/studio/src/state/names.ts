import { useEffect, useState } from "react"

import type { ElementInfo } from "@splay/protocol"

import { toId } from "../lib/ids"
import { isComponent, type Level } from "./levels"
import { infoOf } from "./selection"

const known = new Map<string, ElementInfo>()

/** What the source says about a layer, fetched when it is first shown. */
export const useLayerInfo = (level?: Level): ElementInfo | undefined => {
  const id = level && toId(level.ref), [, bump] = useState(0)
  useEffect(() => {
    if (!id || known.has(id)) return
    let on = true
    infoOf(level.ref).then(i => { known.set(id, i); if (on) bump(n => n + 1) }, () => {})
    return () => { on = false }
  }, [id])
  return id ? known.get(id) : undefined
}

/** What someone would call it: its words, its component, or the name its author gave its style. */
export const layerName = (level: Level, info?: ElementInfo): string => {
  if (level.text) return [...level.text.replace(/\s+/g, " ")].slice(0, 48).join("")
  if (isComponent(level.name)) return level.name
  const sheet = info?.styles.find(s => s.sheet)?.sheet?.split(".").pop()
  if (sheet) return sheet.replace(/([A-Z])/g, " $1").replace(/^./, c => c.toUpperCase())
  // A bare View says nothing; which way its contents run at least says something.
  if (level.name === "View" && info?.children.length) return info.styles.some(s => s.prop === "flexDirection" && s.value === "row") ? "Row" : "Column"
  return level.name
}
