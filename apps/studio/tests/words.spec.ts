import type { ElementInfo } from "@splay/protocol"
import { expect, test } from "@playwright/test"

import { conditionWords, drawnWhen } from "../src/lib/conditions"
import { readable, shortToken } from "../src/lib/styles"

const styles = (...list: [prop: string, value: string | number, when?: string][]) => ({ styles: list.map(([prop, value, when]) => ({ prop, value, when })) }) as unknown as ElementInfo

test("a selected element shows the state it is drawn in, when only one fits", () => {
  const badge = styles(["fontSize", 12], ["color", "#10B981", "status === \"active\""], ["color", "#888888", "status === \"redeemed\""])
  expect(drawnWhen(badge, { color: "#10b981", fontSize: 12 })).toBe("status === \"active\"")
  expect(drawnWhen(badge, { color: "#000000", fontSize: 12 })).toBeUndefined()
  // With a normal value to show there is nothing to work out, and two that look the same can't be told apart
  expect(drawnWhen(styles(["color", "#111111"], ["color", "#10b981", "on"]), { color: "#10b981" })).toBeUndefined()
  expect(drawnWhen(styles(["color", "#10b981", "a"], ["color", "#10b981", "b"]), { color: "#10b981" })).toBeUndefined()
})

test("names from code read as words", () => {
  expect(["status === \"active\"", "kind !== 'big'", "!open", "a && b"].map(conditionWords)).toEqual(["status is active", "kind isn’t big", "not open", "a && b"])
  expect(["space.lg", "typography.caption.fontSize", "colors.text.primary", "fontSize.sm"].map(shortToken)).toEqual(["lg", "caption", "primary", "sm"])
  expect(["Inter_600SemiBold", "HankenGrotesk-Bold", "Inter-Regular"].map(readable)).toEqual(["Inter Semi Bold", "Hanken Grotesk Bold", "Inter"])
})
