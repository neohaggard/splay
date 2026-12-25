import { formatId, type ElementRef, type Through } from "@splay/protocol"
import type { Engine } from "../../src/index.ts"
import type { Model } from "../../src/read/model.ts"
import { outerFunction } from "../../src/read/tracer.ts"
import type { Workspace } from "../../src/source/workspace.ts"

/** The parts of an engine the corpus looks into. */
export interface Inside { model: Model; workspace: Workspace }

/**
 * The chains an element can be drawn through, worked out from the source instead of a running app: one for each use
 * of the component around it, up to `most`, followed outwards along the first use of each.
 */
export function chainsOf(engine: Engine, ref: ElementRef, most = 3): Through[] {
  const { model, workspace } = engine as unknown as Inside
  const above = (at: ElementRef): ElementRef[] => {
    const file = workspace.source(at.file)
    const node = file?.elements[at.index]?.node
    const component = file && node && outerFunction(file, node)
    return file && component ? model.tracer.usesOf(file, component) : []
  }
  return above(ref).slice(0, most).map((use) => {
    const owners = [use]
    for (let next = above(use)[0]; next && owners.length < 8 && !owners.some((known) => known.file === next?.file && known.index === next.index); next = above(next)[0]) owners.unshift(next)
    return { owners: owners.map((owner) => ({ id: formatId(owner) })) }
  })
}
