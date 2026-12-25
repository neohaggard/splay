import type { ElementInfo } from "@splay/protocol"

import { conditionsOf } from "../lib/conditions"
import { get, set, useStudio } from "./store"

export const useConditions = () => conditionsOf(useStudio(s => s.source))

/**
 * One value for each property, as it is in one state. The controls read this, so none of them has to know about
 * conditions; what a state doesn't change shows its normal value.
 */
export const asSeen = (source: ElementInfo | null, when?: string): ElementInfo | null => {
  if (!source?.styles.some(s => s.when)) return source
  const own = source.styles.filter(s => s.when !== undefined && s.when === when), props = new Set(own.map(s => s.prop))
  return { ...source, styles: [...source.styles.filter(s => s.when === undefined && !props.has(s.prop)), ...own] }
}

export const viewWhen = (when?: string) => set({ when, info: asSeen(get().source, when) })
