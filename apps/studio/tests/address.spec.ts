import { expect, test } from "@playwright/test"

import * as bridge from "../../../packages/bridge/src/address"
import { frameUrl } from "../src/client/address"

test("frames load from where the bridge serves them", () => {
  for (const base of ["http://app.localhost:4100", "http://take1-3.localhost:4100/"]) {
    for (const [frame, path] of [["/", "/"], ["/spots/[id]", "/spots/pilot"], ["/crew/[id]~m3x", "/crew/marg?tab=swims"], ["compare-/", "/"]] as const) expect(frameUrl(base, frame, path)).toBe(bridge.frameUrl(base, frame, path))
    expect(frameUrl(base, "/check-in", "/check-in", { over: "/" })).toBe(bridge.frameUrl(base, "/check-in", "/check-in", { over: "/" }))
  }
})
