/**
 * Splay's half of a previewed screen. It runs before the app, in the same page, and never changes what the app does:
 * it reads what React drew, answers the studio, and lays previews on top.
 */
import type { FromFrame, ToFrame } from "@splay/protocol"
import { OPEN_PARAMETER } from "../address.ts"
import { BlankWatch } from "./blank.ts"
import { config } from "./config.ts"
import { Errors, watchUpdates } from "./errors.ts"
import { FiberIndex, type Entry } from "./fibers.ts"
import { inspect, paints } from "./inspect.ts"
import { Input, scrollAt } from "./input.ts"
import { colorBehind, Phone } from "./phone.ts"
import { Previews } from "./previews.ts"
import { SchemeOverride } from "./scheme.ts"
import { Snapshot } from "./snapshot.ts"
import { SavedState, SHEET_KEY } from "./storage.ts"

/** The page holding this frame. Only one on this machine may read a screen, since what it shows and saves is private. */
const parentOrigin = (location.ancestorOrigins?.[0] ?? (document.referrer ? new URL(document.referrer).origin : "")).replace(/\/$/, "")
const parentIsLocal = /^https?:\/\/(([\w-]+\.)*localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(parentOrigin)

/** Resolves once the browser has had time to paint. Frames off screen aren't painted, so it doesn't wait for long. */
const painted = () => Promise.race([new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))), new Promise((resolve) => setTimeout(resolve, 120))])

const wait = (time: number) => new Promise((resolve) => setTimeout(resolve, time))

/** How long a live update may take to arrive after the server has heard of it. They normally take well under half a second. */
const MISSED_AFTER_MS = 2500
/** How long an app that starts again after an update may take to get back to where it was. */
const SETTLED_AFTER_MS = 1500

/** Joins the parts of the runtime to the studio's messages. */
class Bridge {
  readonly #index = new FiberIndex()
  readonly #scheme = new SchemeOverride()
  readonly #phone = new Phone()
  readonly #previews = new Previews(this.#index)
  readonly #snapshot = new Snapshot()
  readonly #input = new Input((message) => this.#send(message))
  readonly #errors = new Errors((error) => {
    this.#send({ splay: 1, type: "error", ...error })
    // An app that fails before it draws won't draw later either, so the studio shouldn't wait for it
    if (!this.#ready) setTimeout(() => this.#sendReady(), 1000)
  })
  readonly #blank = new BlankWatch(() => this.#sendBlank(), () => this.#hasLoaded || this.#index.hasDrawn)
  readonly #missing = new Map<string, { module: string; name: string; reason: string }>()
  /** Whether the app's code has run. */
  #hasLoaded = false
  #frame = config.frame ?? ""
  #ready = false
  #path = ""
  #tracked: string[] = []
  #lastRects = ""
  #afterCommit: (() => void) | null = null
  /** A screen to open over the first one, for sheets. */
  #open: string | null = null
  #opening = false
  /** The sheet this frame shows and the screen under it. */
  #sheet: { under: string; path: string } | null = null
  /** The page to be on once an update has settled. Null when nothing is updating, or when someone has gone elsewhere since. */
  #stayAt: string | null = null
  #settling = 0
  /** False when the code didn't compile as this page loaded, so it has nothing to update. */
  #didLoad = true
  /** Settles once this page is known to have the newest code. */
  #isNewest = () => {}
  readonly #newest = new Promise<void>((resolve) => { this.#isNewest = resolve })
  #returning = false
  /** When the last live update arrived, whether or not it changed anything here. */
  #heardAt = -Infinity

  /** Sets everything up, then loads the app. */
  async start(): Promise<void> {
    window.addEventListener("message", (event) => {
      if (parentIsLocal && event.source === window.parent && event.origin === parentOrigin && event.data?.splay === 1) void this.#receive(event.data as ToFrame)
    })
    watchUpdates({ listening: () => void this.#catchUp(), heard: () => this.#onHeard(), lost: () => this.#reload(), failed: (message) => this.#errors.expectBuildError(message), updated: () => this.#onUpdate() })
    config.nativeOnly = ({ module, name, reason, shown }) => {
      if (!shown) return
      this.#missing.set(`${module}/${name}`, { module, name, reason })
      this.#sendMissing()
    }
    this.#index.onCommit(() => {
      queueMicrotask(() => {
        this.#phone.fitScrollViews((element) => this.#index.headerHeight(element))
        this.#phone.fitPictures()
      })
      this.#afterCommit?.()
      if (!this.#ready) this.#checkReady()
    })
    this.#open = this.#sheetToOpen()
    this.#path = location.pathname + location.search
    this.#watchPath()
    this.#hurryStyles()
    this.#blank.followRequests()

    // The app starts from its saved state, and Skia from its engine
    SavedState.allowCookies()
    await SavedState.prepare().catch((error: Error) => this.#errors.send(`Splay couldn't restore this app's saved state. ${error.message}`))
    if (config.canvasKit) await this.#loadCanvasKit().catch(() => this.#errors.send("Skia's web engine didn't load, so its drawings are missing."))
    this.#loadApp()
    void this.#watchForMissedUpdates()
    setTimeout(() => this.#sendReady(), 8000)
  }

  /** The sheet the address asks for, taken out of it before the app looks. An app can reload its page itself, so the tab remembers. */
  #sheetToOpen(): string | null {
    const url = new URL(location.href)
    const asked = url.searchParams.get(OPEN_PARAMETER)
    if (asked) {
      url.searchParams.delete(OPEN_PARAMETER)
      history.replaceState(null, "", url)
      sessionStorage.setItem(SHEET_KEY, JSON.stringify([url.pathname + url.search, asked]))
      return asked
    }
    const isReload = (performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined)?.type === "reload"
    const [under, sheet] = JSON.parse((isReload && sessionStorage.getItem(SHEET_KEY)) || "[]") as string[]
    if (!under || !sheet || ![under, sheet].includes(url.pathname + url.search)) return null
    history.replaceState(null, "", under)
    return sheet
  }

  #send(message: FromFrame): void { if (window.parent !== window && parentIsLocal) window.parent.postMessage(message, parentOrigin) }

  // ---------- Loading ---------- //

  /** Adds the app's bundle, and explains it when it doesn't compile. */
  #loadApp(): void {
    const script = document.createElement("script")
    script.src = config.bundle
    script.crossOrigin = "anonymous"
    script.onload = () => { this.#hasLoaded = true }
    script.onerror = async () => {
      this.#didLoad = false
      const body = await fetch(config.bundle).then((response) => response.json(), () => null)
      const first = body?.errors?.[0]
      this.#errors.send(body?.message ?? "The app's code didn't load.", body?.filename ?? first?.filename, body?.lineNumber ?? first?.lineNumber)
    }
    document.head.append(script)
  }

  /**
   * Uniwind reads the app's stylesheet when the browser is idle, which is after the first drawing, and icons drawn before
   * that keep the wrong colour. Until the app has drawn, idle work is done straight away.
   */
  #hurryStyles(): void {
    const real = window.requestIdleCallback?.bind(window)
    if (!real) return
    window.requestIdleCallback = (callback, options) => {
      if (this.#index.hasDrawn) return real(callback, options)
      queueMicrotask(() => callback({ didTimeout: false, timeRemaining: () => 50 }))
      return 0
    }
  }

  /** Skia draws in software here: browsers allow only 16 live WebGL canvases, and a canvas of screens needs more. */
  async #loadCanvasKit(): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      const script = Object.assign(document.createElement("script"), { src: `${config.shared}/__splay/canvaskit.js`, crossOrigin: "anonymous", onload: () => resolve(), onerror: reject })
      document.head.append(script)
    })
    const scope = window as unknown as { CanvasKitInit: (options: object) => Promise<any>; CanvasKit: any }
    const kit = await scope.CanvasKitInit({ locateFile: () => `${config.shared}/__splay/canvaskit.wasm` })
    kit.MakeWebGLCanvasSurface = (canvas: HTMLCanvasElement | OffscreenCanvas) => {
      // A canvas keeps the first kind of context it is asked for, and Skia's views ask for WebGL next
      canvas.getContext("2d")
      // A hidden screen's canvas has no size yet, which Skia refuses
      canvas.width ||= 1
      canvas.height ||= 1
      return kit.MakeSWCanvasSurface(canvas)
    }
    scope.CanvasKit = kit
  }

  /** Ready means the app has drawn something, not only that it has started: many apps draw nothing while they load. */
  #checkReady(): void {
    if (!this.#hasContent()) return

    // Then a sheet slides over the screen it belongs to, and that is what the frame shows
    if (this.#open && config.router) {
      const path = this.#open
      this.#open = null
      this.#opening = true
      this.#sheet = { under: location.pathname + location.search, path }
      void this.#openOver(path)
    }
    if (!this.#opening) void this.#sendReady()
  }

  #hasContent(): boolean {
    return this.#index.entries.some((entry) => {
      const [element] = this.#index.elements(entry)
      return element && (this.#index.texts(entry).length > 0 || element.querySelector("img,svg,canvas,input") !== null) && this.#index.rect(entry) !== null
    })
  }

  /** Presents a screen over the first one, and waits until it is up and has finished moving. */
  async #openOver(path: string): Promise<void> {
    const from = location.href
    await wait(50)
    config.router?.push(path)
    for (let tries = 0; tries < 60 && location.href === from; tries++) await wait(50)
    await wait(500)
    this.#opening = false
    this.#checkReady()
  }

  async #sendReady(): Promise<void> {
    if (this.#ready) return
    this.#ready = true
    // A page that is about to load again isn't ready, so nobody asks it anything
    await Promise.race([Promise.all([document.fonts.ready, this.#newest]), wait(1000)])
    await painted()
    this.#phone.refresh()
    this.#announce()
    this.#blank.start()
  }

  #announce(): void {
    const behind = this.#pageColor()
    this.#path = location.pathname + location.search
    this.#send({
      splay: 1, type: "ready", frame: this.#frame, path: this.#path,
      background: behind ?? (this.#scheme.scheme === "dark" ? "rgb(0,0,0)" : "rgb(255,255,255)"),
      ...(config.lockedScheme ? { lockedScheme: config.lockedScheme } : {}),
    })
    if (this.#missing.size) this.#sendMissing()
    if (this.#blank.isBlank) this.#sendBlank()
  }

  /** Says whether the screen shows nothing, and whether that is all of the app: then no other screen will bring it to life. */
  #sendBlank(): void {
    const blank = this.#blank.isBlank
    this.#send({ splay: 1, type: "blank", blank, ...(blank && !this.#index.entries.length ? { app: true } : {}) })
  }

  /** The colour most of the page's edge has, where buttons and cards rarely reach. */
  #pageColor(): string | null {
    const counts = new Map<string, number>()
    for (const y of [0.3, 0.4, 0.5, 0.6, 0.7]) {
      for (const x of [2, innerWidth - 3]) {
        const color = colorBehind(x, innerHeight * y)
        if (color) counts.set(`rgb(${color.join(",")})`, (counts.get(`rgb(${color.join(",")})`) ?? 0) + 1)
      }
    }
    return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
  }

  #sendMissing(): void { this.#send({ splay: 1, type: "nativeOnly", parts: [...this.#missing.values()] }) }

  // ---------- Changes ---------- //

  /** Loads again when the code changed after this page got it and before it was listening for changes. */
  async #catchUp(): Promise<void> {
    const version = await fetch("/__splay/version").then((response) => response.text(), () => null)
    if (version && version !== String(config.version)) this.#reload()
    else this.#isNewest()
  }

  /**
   * Reloads this frame when the code changed and no live update arrived, so a screen never goes on showing old code. The
   * server answers each question when there is news.
   */
  async #watchForMissedUpdates(): Promise<void> {
    let version = config.version
    if (version === null) return
    for (;;) {
      const now: number = Number(await fetch(`/__splay/version?after=${version}`).then((response) => (response.ok ? response.text() : null), () => null))
      if (!now) { await wait(3000); continue }
      const told = performance.now()
      version = now
      if (!this.#didLoad) return this.#reload()
      await wait(MISSED_AFTER_MS)
      if (this.#heardAt < told - 1000) return this.#reload()
    }
  }

  /** An update is about to be applied. */
  #onHeard(): void {
    this.#heardAt = performance.now()
    if (this.#ready) this.#stayAt ??= this.#path
  }

  /** Loads again on the page this frame should be on, with a sheet back over its screen. */
  #reload(): void {
    const here = location.pathname + location.search
    const path = this.#stayAt ?? this.#open ?? (this.#opening && this.#sheet ? this.#sheet.path : here)
    const under = this.#open ? here : this.#sheet?.path === path ? this.#sheet.under : null
    const url = new URL(under ?? path, location.origin)
    if (under !== null) url.searchParams.set(OPEN_PARAMETER, path)
    if (url.href === location.href) location.reload()
    else location.replace(url)
  }

  /**
   * Keeps the frame on its page through an update. When a file its root layout imports changes, the whole app starts again,
   * and a layout that waits for its fonts makes the router forget where it was and open the first page.
   */
  async #stay(): Promise<void> {
    if (this.#returning) return
    const path = this.#stayAt
    if (path && !this.#returning && config.router && location.pathname + location.search !== path) {
      const under = this.#sheet?.path === path ? this.#sheet.under : null
      this.#returning = true
      await wait(50)
      if (under === null) config.router.replace(path)
      else {
        if (location.pathname + location.search !== under) config.router.replace(under)
        await wait(50)
        config.router.push(path)
      }
      for (let tries = 0; tries < 20 && location.pathname + location.search !== path; tries++) await wait(50)
      this.#returning = false
    }
    this.#stayAt = null
    this.#reportPath()
  }

  /** Whether an update has taken the app off its page for now, or left it with nothing drawn. */
  #isAway(): boolean {
    return this.#returning || (this.#stayAt !== null && (location.pathname + location.search !== this.#stayAt || !this.#hasContent()))
  }

  /** Waits until the frame shows its own page again, so nobody is told about another one's elements. */
  async #settled(): Promise<void> {
    for (let tries = 0; tries < 40 && this.#isAway(); tries++) await wait(50)
  }

  /** After a save: waits for React to draw the new code, then lets previews go. A stylesheet change draws nothing. */
  #onUpdate(): void {
    // Its fonts and saved state take a moment to load again
    clearTimeout(this.#settling)
    this.#settling = window.setTimeout(() => void this.#stay(), SETTLED_AFTER_MS)
    const finish = () => {
      clearTimeout(timer)
      this.#afterCommit = null
      queueMicrotask(async () => {
        this.#previews.outdate()
        await this.#settled()
        this.#send({ splay: 1, type: "updated" })
      })
    }
    const timer = setTimeout(finish, 200)
    this.#afterCommit = finish
  }

  /** Reports the path whenever the app changes it. */
  #watchPath(): void {
    const check = () => {
      if (this.#returning) return
      if (this.#stayAt !== null && location.pathname + location.search !== this.#stayAt) {
        clearTimeout(this.#settling)
        this.#settling = window.setTimeout(() => void this.#stay(), 0)
      } else this.#reportPath()
    }
    // Whoever uses the app or the studio may go anywhere, update or not
    for (const name of ["pointerdown", "keydown"]) window.addEventListener(name, (event) => { if (event.isTrusted) this.#stayAt = null }, true)
    for (const name of ["pushState", "replaceState"] as const) {
      const real = history[name].bind(history)
      history[name] = (...args) => { real(...args); queueMicrotask(check) }
    }
    window.addEventListener("popstate", check)
  }

  #reportPath(): void {
    const path = location.pathname + location.search
    if (path === this.#path) return
    this.#path = path
    if (this.#ready) this.#send({ splay: 1, type: "path", path })
  }

  // ---------- Following elements ---------- //

  /** Sends where the tracked elements are, on every frame in which something moved. */
  readonly #follow = (): void => {
    if (!this.#tracked.length) return
    if (this.#isAway()) return void requestAnimationFrame(this.#follow)
    const nodes = this.#tracked.flatMap((id) => this.#index.find(id)).flatMap((entry) => this.#index.node(entry) ?? [])
    const text = JSON.stringify(nodes)
    if (text !== this.#lastRects) {
      this.#lastRects = text
      this.#send({ splay: 1, type: "rects", nodes })
    }
    requestAnimationFrame(this.#follow)
  }

  /**
   * What is under a point. The topmost element that draws something wins, so an empty overlay covering the screen doesn't
   * hide what a person sees and means to pick.
   */
  #hit(x: number, y: number): Entry[] {
    const elements = document.elementsFromPoint(x, y).filter((element) => !element.closest("[data-splay-phone]"))
    const target = elements.find((element) => this.#draws(element)) ?? elements[0]
    return target ? this.#index.around(target) : []
  }

  /** Whether an element itself puts anything on screen. */
  #draws(element: Element): boolean {
    if (/^(IMG|CANVAS|VIDEO|INPUT|TEXTAREA)$/.test(element.tagName) || element instanceof SVGElement) return true
    if ([...element.childNodes].some((child) => child instanceof Text && child.data.trim())) return true
    const style = getComputedStyle(element)
    if (Number(style.opacity) === 0) return false
    return !/^(transparent|rgba\(.*, 0\))$/.test(style.backgroundColor) || style.backgroundImage !== "none" || style.boxShadow !== "none" ||
      (style.borderTopStyle !== "none" && parseFloat(style.borderTopWidth) > 0)
  }

  // ---------- Messages ---------- //

  async #receive(message: ToFrame): Promise<void> {
    switch (message.type) {
      case "hello":
        this.#frame = message.frame
        if (this.#ready) this.#announce()
        break
      case "mode": this.#input.set(message.mode); break
      case "scheme":
        this.#scheme.set(message.scheme)
        await painted()
        this.#phone.refresh()
        break
      case "hitTest":
        this.#send({ splay: 1, type: "hit", req: message.req, stack: this.#hit(message.x, message.y).flatMap((entry) => this.#index.node(entry) ?? []) })
        break
      case "tree":
        await this.#settled()
        this.#send({ splay: 1, type: "tree", req: message.req, root: this.#index.tree() })
        break
      case "track": {
        const wasIdle = this.#tracked.length === 0
        this.#tracked = message.ids
        this.#lastRects = ""
        if (!message.ids.length) this.#send({ splay: 1, type: "rects", nodes: [] })
        else if (wasIdle) this.#follow()
        break
      }
      case "inspect": {
        const entry = this.#index.get(message.key)
        const element = entry && this.#index.elements(entry)[0]
        this.#send({ splay: 1, type: "inspected", req: message.req, computed: entry && element ? { ...inspect(element), paints: paints(this.#index.ownElements(entry)) } : {} })
        break
      }
      case "caret": {
        const entry = this.#index.get(message.key)
        this.#send({ splay: 1, type: "caret", req: message.req, rects: entry ? this.#previews.caret(entry, message.start, message.end) : [] })
        break
      }
      case "preview": this.#previews.setStyles(message.id, message.styles, { key: message.key }); break
      case "previewText": this.#previews.setText(message.id, message.value, { item: message.item, key: message.key }); break
      case "scroll": scrollAt(message.x, message.y, message.dx, message.dy); break
      case "navigate":
        this.#stayAt = null
        // `navigate` would put another copy on top each time
        if (config.router) (config.router.dismissTo ?? config.router.navigate)(message.path)
        else location.assign(message.path)
        break
      case "snapshot":
        this.#send({ splay: 1, type: "snapshot", req: message.req, image: await this.#snapshot.take(message.scale) })
        break
      case "capture": this.#send({ splay: 1, type: "captured", req: message.req, state: await SavedState.capture() }); break
    }
  }
}

void new Bridge().start()
