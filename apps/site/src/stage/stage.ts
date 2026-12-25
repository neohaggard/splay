import { layOut, neighbours, type Layout, type Rect } from "./layout"
import { PHONE, pictureOf, sample } from "./project"
import type { Live } from "./live"

interface Camera { x: number; y: number; z: number }

/** How far the hand spreads, as the studio's does when the app is ready. */
const SPREAD = 74
/** Sheets turn around a point a quarter of their height below them. */
const PIVOT = 1.25
const TODAY = "/"

/**
 * The first three screens of the site are one canvas: a hand of screens, the canvas they are dealt onto, and one of them
 * up close and running. Scrolling chooses the step; the movement between steps is the studio's own.
 */
export class Stage {
  private readonly stage: HTMLElement
  private readonly boards: HTMLElement[]
  private readonly name: HTMLElement
  private readonly deal: HTMLElement
  private readonly reduced = matchMedia("(prefers-reduced-motion: reduce)")
  private layout: Layout = { places: {}, sections: [], bounds: { x: 0, y: 0, width: 1, height: 1 } }
  private step = 0
  private canvas: Camera = { x: 0, y: 0, z: 1 }
  private close: Camera = { x: 0, y: 0, z: 1 }
  private hand = { x: 0, y: 0, reach: 1, scale: 1, spread: 0 }
  private lifted = -1
  private live: Promise<Live> | null = null

  constructor(private readonly tour: HTMLElement) {
    const find = <T extends HTMLElement>(selector: string) => tour.querySelector<T>(selector)!
    this.stage = find(".stage")
    this.name = find(".name")
    this.deal = find(".deal")
    this.boards = [...tour.querySelectorAll<HTMLElement>(".board")]
  }

  /** Places everything, opens the hand, and starts listening. */
  start(): void {
    this.measure()
    this.follow()
    this.stage.dataset.ready = ""
    this.turnOver()
    if (this.step === 0) this.open()
    else this.stage.dataset.moves = ""

    addEventListener("scroll", () => this.follow(), { passive: true })
    new ResizeObserver(() => this.measure()).observe(this.stage)
    this.stage.addEventListener("focusin", (event) => this.bring(event.target as HTMLElement))
    this.deal.addEventListener("click", () => document.getElementById("canvas")!.scrollIntoView({ behavior: "smooth" }))
    this.deal.addEventListener("pointermove", (event) => { if (event.pointerType === "mouse") this.feel(event) })
    this.deal.addEventListener("pointerleave", () => this.lift(-1))
    this.warmUp()
  }

  // ---------- Where things are ---------- //

  /** Works out the canvas, both cameras and the hand for this window. */
  private measure(): void {
    const { clientWidth: w, clientHeight: h } = this.stage
    const wide = w >= 1000, small = w < 700
    const left = Math.max(small ? 20 : Math.min(64, Math.max(20, w * 0.04)), (w - 1680) / 2 + 64), bar = 60
    const words = Math.round(Math.min(400, w * 0.25))
    const note = (step: number) => this.stage.querySelector<HTMLElement>(`.note[data-step="${step}"]`)!.offsetHeight
    this.stage.style.setProperty("--left", `${left}px`)
    this.stage.style.setProperty("--words", `${words}px`)

    // The canvas: beside the words, or under them
    const top = wide ? bar + 30 : bar + 16 + note(1) + 22
    const room: Rect = wide ? { x: left + words + 56, y: top, width: w - left * 2 - words - 56, height: h - top - 30 } : { x: left, y: top, width: w - left * 2, height: h - top - 20 }
    this.layout = layOut(sample, room)
    const { bounds } = this.layout, z = Math.min(room.width / bounds.width, room.height / bounds.height)
    this.canvas = { z, x: room.x + (room.width - bounds.width * z) / 2, y: room.y + (wide ? (room.height - bounds.height * z) / 2 : Math.min(18, (room.height - bounds.height * z) / 2)) - bounds.y * z }

    // One screen up close, with its code beside it. On a phone, the part of the screen that matters, with its code below
    const at = this.layout.places[TODAY]!, above = wide ? bar + 14 : bar + 16 + note(2) + 18
    const panel: Rect = { x: 0, y: 0, width: 0, height: 0 }
    if (small) {
      const near = (w - left * 2) / PHONE.width, tall = Math.min(270, Math.max(250, h * 0.33)), room = h - above - tall - 14
      this.close = { z: near, x: left - at.x * near, y: above + room - (at.y + PHONE.height) * near + 22 }
      Object.assign(panel, { x: 10, y: h - tall - 10, width: w - 20, height: tall })
      this.stage.style.setProperty("--clip", `inset(${above}px ${left}px 0 ${left}px round 28px)`)
    } else {
      const near = Math.min(1, (h - above - 30) / PHONE.height), from = wide ? left + words + Math.max(36, w * 0.035) : left
      this.close = { z: near, x: from - at.x * near, y: above - at.y * near }
      const x = from + PHONE.width * near + Math.max(28, w * 0.035), width = Math.min(560, w - left - x)
      Object.assign(panel, { x, y: above, width, height: Math.min(PHONE.height * near, 640) })
      if (wide) panel.y = above + (PHONE.height * near - panel.height) / 2
      this.stage.style.setProperty("--clip", wide ? "inset(0)" : `inset(${above - 14}px 0 0 0)`)
    }
    for (const side of ["x", "y", "width", "height"] as const) this.stage.style.setProperty(`--panel-${side}`, `${panel[side]}px`)

    // The hand: as wide as the window, its top just under the words
    const hero = this.stage.querySelector<HTMLElement>(".hero")!, under = hero.offsetTop + hero.offsetHeight + (small ? 26 : 38)
    const rise = Math.max(h - under, 200), reach = Math.max(Math.min(w * (small ? 1.3 : 0.8), rise * 2.6), rise * 1.32), scale = reach / (PHONE.height * PIVOT)
    this.hand = { ...this.hand, x: w / 2, y: under + reach, reach, scale }
    this.stage.style.setProperty("--hand-height", `${rise}px`)

    this.place()
    this.show()
  }

  /** Puts screens, labels and lines on the canvas. */
  private place(): void {
    for (const board of this.boards) {
      const at = this.layout.places[board.dataset.screen!]!
      board.style.setProperty("--x", `${at.x}px`)
      board.style.setProperty("--y", `${at.y}px`)
    }
    for (const { id, rect: { x, y, width } } of this.layout.sections) {
      const label = this.stage.querySelector<HTMLElement>(`[data-part="${id}"]`)!
      label.style.setProperty("--x", `${x}px`)
      label.style.setProperty("--y", `${y}px`)
      // A name wider than its screens would run into the next one, so only its sheets are shown
      delete label.dataset.short
      const room = (width + 180) * this.canvas.z
      label.toggleAttribute("data-short", label.firstElementChild!.scrollWidth + 6 > room)
    }
    this.stage.querySelector(".flows")!.innerHTML = neighbours(sample, this.layout).map(({ from, to, hue }) => {
      const y = from.y + PHONE.height * 0.36, a = from.x + PHONE.width, b = to.x
      return `<g style="color: var(--fan-${hue})"><path stroke="currentColor" d="M${a} ${y}H${b}"/><circle cx="${a}" cy="${y}" style="r: calc(3.5 * var(--u))" fill="currentColor"/><path fill="currentColor" d="M0 0L-9 -5.5V5.5Z" style="fill: currentColor; transform: translate(${b}px, ${y}px) scale(calc(1 / var(--z)))"/></g>`
    }).join("")
  }

  /** Draws the current step. */
  private show(): void {
    const { x, y, z } = this.step === 2 ? this.close : this.canvas
    this.stage.style.setProperty("--z", String(z))
    this.stage.style.setProperty("--vx", `${x}px`)
    this.stage.style.setProperty("--vy", `${y}px`)
    this.stage.querySelector<HTMLElement>(".view")!.style.clipPath = this.step === 2 ? "var(--clip)" : "inset(0)"
    this.boards.forEach((board, i) => {
      board.toggleAttribute("data-hand", this.step === 0)
      if (this.step === 0) this.hold(board, i)
    })
  }

  /** One sheet in the hand. The first screen is the front card, on the right, and is dealt first. */
  private hold(board: HTMLElement, i: number): void {
    const { x, y, spread, scale } = this.hand, { canvas: view } = this, at = this.layout.places[board.dataset.screen!]!, last = this.boards.length - 1
    const seat = last - i, apart = this.lifted < 0 ? 0 : Math.sign(seat - this.lifted) * 7 / (1 + Math.abs(seat - this.lifted) * 0.45)
    const angle = (seat / last - 0.5) * spread + (spread ? apart : 0)
    // The camera is already where the canvas needs it, so the hand is worked out in the canvas's own terms
    const pivot = { x: (x - view.x) / view.z, y: (y - view.y) / view.z }
    const set = (name: string, value: string) => board.style.setProperty(name, value)
    set("--hx", `${pivot.x - (at.x + PHONE.width / 2)}px`)
    set("--hy", `${pivot.y - (at.y + PHONE.height * PIVOT)}px`)
    set("--ha", `${angle}deg`)
    set("--hs", String(scale / view.z))
    set("--up", seat === this.lifted ? `${-26 / view.z}px` : "0px")
  }

  // ---------- Steps ---------- //

  /** Chooses the step from how far the page has scrolled. */
  private follow(): void {
    const from = this.tour.offsetTop, at = scrollY - from, high = this.stage.clientHeight
    const canvas = document.getElementById("canvas")!.offsetTop, edit = document.getElementById("edit")!.offsetTop
    const step = at >= edit - high * 0.4 ? 2 : at >= canvas * 0.42 ? 1 : 0
    if (step === this.step) return
    delete this.stage.dataset.opening
    delete this.stage.dataset.held
    this.lifted = -1
    this.stage.dataset.moves = ""
    this.stage.toggleAttribute("data-close", step === 2)
    this.step = step
    this.stage.dataset.step = String(step)
    this.show()
    if (step > 0) void this.wake()
    if (step === 2) void this.wake().then((live) => { if (this.step === 2) live.enter() })
    else void this.live?.then((live) => live.leave())
  }

  /** The hand opens from a closed pile. */
  private open(): void {
    if (this.reduced.matches) { this.hand.spread = SPREAD; return this.show() }
    this.hand.spread = 5
    this.show()
    requestAnimationFrame(() => requestAnimationFrame(() => {
      this.stage.dataset.opening = ""
      this.hand.spread = SPREAD
      this.show()
    }))
  }

  /** Each sheet turns over once its picture is really there. */
  private turnOver(): void {
    for (const board of this.boards) {
      const image = board.querySelector("img")!
      const up = () => board.setAttribute("data-up", "")
      setTimeout(() => image.decode().then(up, up), this.reduced.matches || this.step ? 0 : 420)
    }
  }

  /** Someone reached a control with the keyboard in a step that isn't showing: go there. */
  private bring(target: HTMLElement): void {
    const step = target.closest<HTMLElement>(".step")?.dataset.step ?? (target.closest(".panel, .face") ? "2" : target === this.deal ? "0" : null)
    if (step === null || Number(step) === this.step) return
    const mark = this.tour.querySelectorAll<HTMLElement>(".marks i")[Number(step)]!
    scrollTo({ top: this.tour.offsetTop + mark.offsetTop })
  }

  // ---------- The hand under the pointer ---------- //

  /** Finds the card under the pointer by its angle around the pivot, and makes room for it. */
  private feel(event: PointerEvent): void {
    const { x, y, reach, spread } = this.hand, box = this.stage.getBoundingClientRect(), dx = event.clientX - box.left - x, dy = y - (event.clientY - box.top)
    if (Math.hypot(dx, dy) > reach + 20) return this.lift(-1)
    // A card's visible strip is its left edge, so aim a little inside it
    const angle = (Math.atan2(dx, dy) * 180) / Math.PI, half = (Math.atan2(PHONE.width / 2, PHONE.height * PIVOT) * 180) / Math.PI, last = this.boards.length - 1
    const seat = Math.round(((angle + half * 0.72) / spread + 0.5) * last)
    this.lift(Math.min(last, Math.max(0, seat)))
    const screen = sample.screens[last - this.lifted]!
    this.name.textContent = screen.title
    this.name.style.translate = `${Math.min(box.width - 130, event.clientX - box.left + 14)}px ${event.clientY - box.top - 34}px`
    this.name.toggleAttribute("data-on", true)
  }

  private lift(seat: number): void {
    if (seat < 0) this.name.removeAttribute("data-on")
    if (seat === this.lifted || this.step !== 0) return
    this.lifted = seat
    delete this.stage.dataset.opening
    delete this.stage.dataset.moves
    this.stage.dataset.held = ""
    this.show()
  }

  // ---------- The live screen ---------- //

  /** Loads the running app and the engine, once. */
  private wake(): Promise<Live> {
    return (this.live ??= import("./live").then(({ Live }) => new Live(this.stage, this.tour.dataset.base ?? "")))
  }

  /** Gets the heavier things while nobody is waiting, unless the visitor is saving data. */
  private warmUp(): void {
    const connection = (navigator as { connection?: { saveData?: boolean; effectiveType?: string } }).connection
    const later = () => setTimeout(() => {
      if (connection?.saveData || /2g|3g/.test(connection?.effectiveType ?? "")) return
      this.sharpen()
      void this.wake()
    }, 1800)
    if (document.readyState === "complete") later()
    else addEventListener("load", later, { once: true })
  }

  /** Swaps in the larger pictures where the small ones would look soft. Each is ready before it is shown. */
  private sharpen(): void {
    if (this.hand.scale * devicePixelRatio < 1.15) return
    const base = `${this.tour.dataset.base}/sample/screens/`, scheme = document.documentElement.dataset.theme === "dark" ? "dark" : "light"
    for (const board of this.boards) {
      const screen = sample.screens.find((one) => one.id === board.dataset.screen)!, larger = new Image()
      larger.src = `${base}${pictureOf(screen, scheme)}@2x.webp`
      larger.decode().then(() => {
        board.querySelector("source")!.srcset = `${base}${pictureOf(screen, "dark")}@2x.webp`
        board.querySelector("img")!.src = `${base}${pictureOf(screen, "light")}@2x.webp`
      }, () => {})
    }
  }
}
