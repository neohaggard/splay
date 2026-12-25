/**
 * How much of the text on real screens can be edited. Runs each app in a headless browser, takes every piece of text
 * with the chain it was drawn through, and asks the engine. It also checks that what the engine says is written there
 * is what is on screen.
 *
 *   node test/corpus/visible.ts [app …]
 *   WHY=1 node test/corpus/visible.ts     what can't be edited, and why
 *
 * Uses the copies and the canvas of the bridge's tests, so run those once first.
 */
import { existsSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { parseId, type ElementRef, type LiveNode, type LiveTree } from "@splay/protocol"
import { Canvas } from "../../../bridge/test/support/Canvas.ts"
import { appFolder, fixture, follow, preview, testApps, type TestApp } from "../../../bridge/test/support/fixtures.ts"
import { Engine } from "../../src/index.ts"
import type { Inside } from "./chains.ts"

/** Text as people see it: one run of spaces, no icon-font characters. */
const plain = (text: string | undefined): string => (text ?? "").replace(/[\ue000-\uf8ff\u{f0000}-\u{10ffff}]/gu, "").replace(/\s+/g, " ").trim()

/** One text on screen: its node, and the row of the nearest list around it. */
interface Seen { path: string; node: LiveNode; item?: number }

/** Draws an app's screens and returns every text on them. */
async function texts(app: TestApp, port: number): Promise<Seen[]> {
  const home = mkdtempSync(join(tmpdir(), "splay-visible-"))
  const running = await preview(appFolder(app), port, { home })
  const canvas = await Canvas.open({ width: 393 * 8, height: 852 * 3 })
  try {
    // Past what a new install shows first
    if (app.begin) {
      const first = await canvas.add(running.previewUrl, "first", "/")
      await follow(first, app.begin)
      running.setSeed(await first.capture())
    }
    const paths: { path: string; over?: string }[] = [...app.screens, ...(app.more ?? []).map((path) => ({ path }))]
    const trees = await Promise.all(paths.map(async ({ path, over }, index) => {
      const screen = await canvas.add(running.previewUrl, `s${index}`, path, { ...(over ? { over } : {}), x: (index % 8) * 393, y: Math.floor(index / 8) * 852 })
      await canvas.page.waitForTimeout(1500)
      return { path, tree: await screen.tree() }
    }))
    return trees.flatMap(({ path, tree }) => (tree ? innermost(path, tree) : []))
  } finally {
    await canvas.close()
    await running.stop()
    rmSync(home, { recursive: true, force: true })
  }
}

/** The outermost elements that hold one text and nothing else of a different size. */
function innermost(path: string, { node, children }: LiveTree, above?: number): Seen[] {
  const item = node.item ?? above
  const inside = children.filter((child) => plain(child.node.text))
  const same = inside.every(({ node: { text, rect } }) => plain(text) === plain(node.text) && Math.abs(rect.width - node.rect.width) < 1 && Math.abs(rect.height - node.rect.height) < 1)
  if (plain(node.text) && same) return [{ path, node, ...(item === undefined ? {} : { item }) }]
  return children.flatMap((child) => innermost(path, child, item))
}

/** Asks the engine about every text of one app. */
async function measure(app: TestApp, port: number): Promise<void> {
  if (!existsSync(fixture(app.name))) return console.log(`${app.name}: the bridge's tests haven't made its copy yet, skipped`)
  const seen = await texts(app, port)
  const engine = await Engine.open(fixture(appFolder(app)), { watch: false })
  const { model, workspace } = engine as unknown as Inside
  const count = { before: 0, now: 0, words: 0, wordsNow: 0 }
  const why = new Map<string, number>()
  for (const { path, node, item } of seen) {
    const ref = parseId(node.id) as ElementRef
    // What could be typed over without following anything: this element, or the one that draws it
    const written = [node.id, node.owners.at(-1)?.id].some((id) => {
      const at = id ? parseId(id) : null
      const file = at && workspace.source(at.file)
      const element = file?.elements[at?.index ?? -1]
      return file && element && model.elements.text(file, element.node)?.editable
    })
    const { text } = engine.element(ref, { owners: node.owners, ...(item === undefined ? {} : { item }), ...(node.text ? { text: node.text } : {}) })
    const word = /\p{L}{2,}/u.test(plain(node.text)) && !/\d/.test(plain(node.text))
    if (written) count.before++
    if (word) count.words++
    if (text?.editable) {
      count.now++
      if (word) count.wordsNow++
    } else {
      const reason = `${path}: ${(text?.reason ?? "It shows more than one text").replace(/ or from .*/, " …")}`
      why.set(reason, (why.get(reason) ?? 0) + 1)
    }

    // A wrong answer is worse than none. Computed parts can be anything
    if (text?.editable && !/[{<]/.test(text.value) && (node.text ?? "").length < 200 && plain(text.value) !== plain(node.text)) {
      console.log(`  WRONG at ${node.id}: “${node.text}” on screen, “${text.value}” in ${text.from?.label ?? "its own tags"}`)
      process.exitCode = 1
    }
  }
  engine.close()
  const share = (part: number, whole: number): string => `${part} of ${whole} (${((part / Math.max(1, whole)) * 100).toFixed(1)}%)`
  console.log(`${app.name}: ${share(count.now, seen.length)} texts can be edited, ${share(count.before, seen.length)} without following props. Words without numbers: ${share(count.wordsNow, count.words)}`)
  if (process.env.WHY) for (const [reason, times] of [...why].sort((a, b) => b[1] - a[1])) console.log(`  ${times}× ${reason}`)
}

const wanted = process.argv.slice(2)
for (const [index, app] of testApps().filter(({ name }) => !wanted.length || wanted.includes(name)).entries()) await measure(app, 4190 + index * 2)
