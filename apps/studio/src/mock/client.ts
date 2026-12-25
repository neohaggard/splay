import type { Api, Project, ServerEvent } from "@splay/protocol"

import { ApiError, Emitter, type Client, type Connection } from "../client/client"
import { MockEngine } from "./engine"
import { THEME_FILE } from "./print"
import { picture } from "./render"
import { links, screens, sections } from "./shoal"

const wait = (ms: number) => new Promise(r => setTimeout(r, ms))
const HOME = "/Users/noor/Code"
const FOLDERS: Record<string, { name: string; isExpo: boolean }[]> = {
  [HOME]: [{ name: "field-notes", isExpo: true }, { name: "harbour-api", isExpo: false }, { name: "shoal", isExpo: true }, { name: "tideline-site", isExpo: false }],
  [`${HOME}/harbour-api`]: [{ name: "src", isExpo: false }, { name: "test", isExpo: false }], [`${HOME}/tideline-site`]: [{ name: "app", isExpo: false }],
}

/** Stands in for the server. `?boot=fail`, `?broken` (a save that doesn't compile), `?stops` (the app ends by itself on a `mock-stop` event), `?blank` (a screen that waits for another), `?slow` (a busy machine), `?late` (screens that take their time to show a change) and `?native=none` show the unhappy paths. */
export class MockClient implements Client {
  private readonly events = new Emitter<ServerEvent>()
  private readonly engine = new MockEngine()
  private readonly flags = new URLSearchParams(location.search)
  private open = false
  private opened = 0
  private params: Record<string, Record<string, string>> = {}

  constructor() {
    ;(window as unknown as { __splayMock: MockEngine }).__splayMock = this.engine
  }

  onEvent(fn: (event: ServerEvent) => void) { return this.events.on(fn) }
  onConnection(fn: (state: Connection) => void) { fn("open"); return () => {} }

  frameUrl(base: string, _frame: string, path: string) { return base + path }

  async call<M extends keyof Api>(method: M, input: Api[M]["in"]): Promise<Api[M]["out"]> {
    await wait(method !== "element.get" ? 45 : this.flags.has("slow") ? 400 : 12)
    const handler = this.handlers[method] as (i: Api[M]["in"]) => Api[M]["out"] | Promise<Api[M]["out"]>
    return structuredClone(await handler(input))
  }

  private get project(): Project {
    return {
      id: "shoal", name: "Shoal", root: `${HOME}/shoal`, expoVersion: "58.1.4", styling: ["stylesheet"], sections, links, isSample: false, git: { branch: "main", dirty: this.engine.diffOf().length },
      screens: screens.map(s => (this.params[s.id] ? { ...s, params: s.params.map(p => ({ ...p, example: this.params[s.id]![p.name] ?? p.example, guessed: false })), path: s.params.reduce((path, p) => path.replace(`[${p.name}]`, this.params[s.id]![p.name] ?? p.example), s.id) } : s)),
      tokens: this.engine.model.tokens.map(t => ({ name: t.name, group: t.group, value: t.value, dark: t.dark, file: THEME_FILE, uses: this.engine.tokenUses(t.name), editable: t.group !== "shadow" })),
    }
  }

  private async boot() {
    const say = async (ms: number, event: Extract<ServerEvent, { type: "boot" }>) => { await wait(ms); this.events.emit(event) }
    await say(60, { type: "boot", stage: "reading", detail: "13 screens in 6 sections" })
    await say(280, { type: "boot", stage: "starting", detail: "Starting the app's own bundler" })
    if (this.flags.get("boot") === "fail" && this.opened === 1) return say(500, { type: "boot", stage: "failed", detail: "app/_layout.tsx, line 14: Unable to resolve “expo-blur”. Install it in your project, then try again." })
    for (const progress of [0.18, 0.37, 0.58, 0.79, 0.94]) await say(170, { type: "boot", stage: "bundling", progress, detail: "Building for the web" })
    await say(140, { type: "boot", stage: "ready", progress: 1, previewUrl: `${location.origin}/preview` })
    if (this.flags.has("stops") && this.opened === 1) {
      // When the page says so, so nothing has to be drawn within a certain time
      await new Promise(stop => addEventListener("mock-stop", stop, { once: true }))
      await say(0, { type: "boot", stage: "starting", detail: "The app stopped by itself." })
      await say(1500, { type: "boot", stage: "ready", previewUrl: `${location.origin}/preview` })
      await say(1500, { type: "boot", stage: "failed", detail: "The app keeps stopping by itself. Run `npx expo start --web` in its folder to see why." })
    }
    if (this.flags.has("broken")) { await wait(2500); this.events.emit({ type: "build", problem: { file: "app/(tabs)/index.tsx", line: 80, message: "Unexpected token, expected \",\"" } }) }
  }

  private changed(change: Extract<ServerEvent, { type: "change" }>["change"]) {
    this.events.emit({ type: "change", change, canUndo: this.engine.canUndo, canRedo: this.engine.canRedo })
    this.events.emit({ type: "project", project: this.project })
  }

  private readonly handlers: { [M in keyof Api]: (input: Api[M]["in"]) => Api[M]["out"] | Promise<Api[M]["out"]> } = {
    "projects.recent": () => (this.flags.has("fresh") ? [] : [{ name: "Shoal", root: `${HOME}/shoal`, at: Date.now() - 2 * 3600e3 }, { name: "Field Notes", root: `${HOME}/field-notes`, at: Date.now() - 3 * 86400e3 }, { name: "Orchard", root: `${HOME}/orchard`, at: Date.now() - 19 * 86400e3, missing: true }]),
    "projects.browse": ({ path = HOME }) => ({ path, parent: path === HOME ? undefined : path.slice(0, path.lastIndexOf("/")), entries: (FOLDERS[path] ?? []).map(f => ({ ...f, path: `${path}/${f.name}` })) }),
    "projects.open": input => {
      if ("root" in input && !input.root.endsWith("/shoal")) throw new ApiError("Field Notes uses plain React Navigation.", "Splay needs Expo Router to find an app's screens by itself.", 422)
      this.open = true
      this.opened++
      void this.boot()
      return this.project
    },
    "projects.close": () => { this.open = false; return {} },
    "project.get": () => (this.open ? this.project : null),
    "screen.params": ({ screen, params }) => { this.params[screen] = params; return this.project.screens.find(s => s.id === screen)! },
    "preview.state": () => ({}),
    "element.get": ({ ref }) => this.engine.info(ref),
    "element.source": ({ ref, context }) => this.engine.source(ref, context),
    "element.open": () => ({}),
    "build.open": () => { this.events.emit({ type: "build", problem: null }); return {} },
    "usage.find": query => this.engine.usage(query),
    "edit.apply": sent => { const out = this.engine.apply("edits" in sent ? sent.edits : [sent.edit]); queueMicrotask(() => this.changed(out.change)); return out },
    "history.list": () => this.engine.history,
    "history.undo": () => { const change = this.engine.undo(); if (change) this.changed(change); return { change } },
    "history.redo": () => { const change = this.engine.redo(); if (change) this.changed(change); return { change } },
    "history.revert": ({ id }) => { const change = this.engine.revert(id); this.changed(change); return { change } },
    "history.diff": ({ id }) => this.engine.diffOf(id),
    "native.status": () => (this.flags.get("native") === "none" ? { available: false, devices: [], reason: "Xcode isn't installed on this Mac, so there is no simulator to compare with." } : { available: true, devices: [{ udid: "A1", name: "iPhone 17 Pro", booted: true }, { udid: "B2", name: "iPhone 17", booted: false }, { udid: "C3", name: "iPad Air", booted: true, reason: "Another app is using it" }] }),
    "native.capture": async ({ screen }) => { await wait(900); return { image: picture(this.engine.model, this.pathOf(screen), "light", 393, 852, asNative), at: Date.now() } },
  }

  private pathOf(id: string) { return this.project.screens.find(s => s.id === id)?.path ?? "/" }
}

/** What a real iPhone adds and changes: its own status bar, home bar and slightly tighter text. */
const asNative = (root: HTMLElement) => {
  root.style.letterSpacing = "-0.01em"
  const bar = document.createElement("div")
  bar.innerHTML = `<div style="position:absolute;top:0;left:0;right:0;height:54px;padding:17px 30px 0;display:flex;justify-content:space-between;font-size:16px;font-weight:600;color:#0C2A35;z-index:9"><span>9:41</span><span style="width:26px;height:13px;border-radius:4px;background:#0C2A35;margin-top:3px"></span></div><div style="position:absolute;top:11px;left:134px;width:125px;height:36px;border-radius:20px;background:#000;z-index:9"></div><div style="position:absolute;bottom:8px;left:127px;width:139px;height:5px;border-radius:3px;background:#0C2A35;z-index:9"></div>`
  root.append(bar)
}
