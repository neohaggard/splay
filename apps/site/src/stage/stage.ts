import { layOut, neighbours, type Layout, type Rect } from "./layout"
import { PHONE, pictureOf, sample } from "./project"
import type { Live } from "./live"
import { Progress } from "./progress"

interface Camera { x: number; y: number; z: number }

/** How far the hand spreads, as the studio's does when the app is ready. */
const SPREAD = 74
/** Sheets turn around a point a quarter of their height below them. */
const PIVOT = 1.25
const TODAY = "/"
/** How much of the deal goes by between the first card leaving and the last. */
const STAGGER = 0.5
/** How far one move takes to scroll, in windows. */
const MOVE = 0.7

/** How far through one part of a move it is, from 0 to 1, starting and ending gently. */
function part(at: number, from: number, to: number): number {
  const t = Math.min(1, Math.max(0, (at - from) / (to - from)))
  return t * t * (3 - 2 * t)
}
const between = (from: number, to: number, t: number) => from + (to - from) * t

/**
 * The first three screens of the site are one canvas: a hand of screens, the canvas they are dealt onto, and one of them
 * up close and running. Scrolling moves through them. Every frame is worked out from one number, how far through someone is,
 * so it can stop, turn round or be hurried anywhere without anything jumping.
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
  private hand = { x: 0, y: 0, reach: 1, scale: 1 }
  /** What the hand does by itself: how far it is open, and how each card makes room for the one under the pointer. */
  private spread = 0
  private lifted = -1
  private readonly held: { turn: number; up: number }[]
  private handFrame = 0
  /** The marks and the window, read once per size so that scrolling reads nothing but the scroll. */
  private marks = { from: 0, high: 1, canvas: 1, edit: 2 }
  private scroll = 0
  /** The parts of the view that are cut off up close: top, side and corner. */
  private clip = { top: 0, side: 0, round: 0 }
  private readonly parts: Record<"world" | "view" | "labels" | "flows" | "hero" | "canvasNote" | "closeNote" | "panel", HTMLElement>
  private readonly progress = new Progress((at, rest) => this.draw(at, rest), () => this.reduced.matches)
  private live: Promise<Live> | null = null

  constructor(private readonly tour: HTMLElement) {
    const find = <T extends HTMLElement>(selector: string) => tour.querySelector<T>(selector)!
    this.stage = find(".stage")
    this.name = find(".name")
    this.deal = find(".deal")
    this.boards = [...tour.querySelectorAll<HTMLElement>(".board")]
    this.held = this.boards.map(() => ({ turn: 0, up: 0 }))
    this.parts = { world: find(".world"), view: find(".view"), labels: find(".parts"), flows: find(".flows"), hero: find(".hero"), canvasNote: find('.note[data-step="1"]'), closeNote: find('.note[data-step="2"]'), panel: find(".panel") }
  }

  /** Places everything, opens the hand, and starts listening. */
  start(): void {
    this.measure()
    this.scroll = scrollY
    this.progress.begin(this.wanted())
    this.stage.dataset.ready = ""
    this.turnOver()
    this.open()

    addEventListener("scroll", () => {
      const down = scrollY > this.scroll
      if (scrollY === this.scroll) return
      this.scroll = scrollY
      this.progress.scrolled(this.wanted(), down)
    }, { passive: true })
    new ResizeObserver(() => { this.measure(); this.draw(this.progress.at, Number.isInteger(this.progress.at)) }).observe(this.stage)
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
    const mark = (id: string) => document.getElementById(id)!.offsetTop
    this.marks = { from: this.tour.offsetTop, high: h, canvas: mark("canvas"), edit: mark("edit") }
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
      this.clip = { top: above, side: left, round: 28 }
    } else {
      const near = Math.min(1, (h - above - 30) / PHONE.height), from = wide ? left + words + Math.max(36, w * 0.035) : left
      this.close = { z: near, x: from - at.x * near, y: above - at.y * near }
      const x = from + PHONE.width * near + Math.max(28, w * 0.035), width = Math.min(560, w - left - x)
      Object.assign(panel, { x, y: above, width, height: Math.min(PHONE.height * near, 640) })
      if (wide) panel.y = above + (PHONE.height * near - panel.height) / 2
      this.clip = { top: wide ? 0 : above - 14, side: 0, round: 0 }
    }
    for (const side of ["x", "y", "width", "height"] as const) this.stage.style.setProperty(`--panel-${side}`, `${panel[side]}px`)

    // The hand: as wide as the window, its top just under the words
    const hero = this.stage.querySelector<HTMLElement>(".hero")!, under = hero.offsetTop + hero.offsetHeight + (small ? 26 : 38)
    const rise = Math.max(h - under, 200), reach = Math.max(Math.min(w * (small ? 1.3 : 0.8), rise * 2.6), rise * 1.32), scale = reach / (PHONE.height * PIVOT)
    this.hand = { x: w / 2, y: under + reach, reach, scale }
    this.stage.style.setProperty("--hand-height", `${rise}px`)

    this.place()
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

  // ---------- Drawing ---------- //

  /** Draws one moment of the tour. */
  private draw(at: number, rest: boolean): void {
    const deal = Math.min(1, at), near = Math.max(0, at - 1), step = Math.round(at)
    const { style } = this.stage, { world, view, labels, flows, hero, canvasNote, closeNote, panel } = this.parts

    // The camera grows evenly, and everything on the canvas goes in a straight line from where it was to where it will be
    const zoom = part(near, 0, 1), z = this.canvas.z * (this.close.z / this.canvas.z) ** zoom
    const way = this.close.z === this.canvas.z ? zoom : (z - this.canvas.z) / (this.close.z - this.canvas.z)
    style.setProperty("--z", String(z))
    world.style.transform = `translate(${between(this.canvas.x, this.close.x, way)}px, ${between(this.canvas.y, this.close.y, way)}px) scale(${z})`
    view.style.clipPath = zoom && this.clip.top ? `inset(${this.clip.top * zoom}px ${this.clip.side * zoom}px 0 round ${this.clip.round * zoom}px)` : ""

    // The cards leave the hand one after another. Up close, one screen has the room to itself
    const last = this.boards.length - 1, others = String(1 - part(near, 0.15, 0.6))
    this.boards.forEach((board, i) => {
      board.style.transform = this.seat(board, i, part(deal, (i / last) * STAGGER, (i / last) * STAGGER + 1 - STAGGER))
      if (board.dataset.screen !== TODAY) board.style.opacity = others
    })
    labels.style.opacity = flows.style.opacity = String(part(deal, 0.8, 1) * Number(others))

    // Words leave upwards, as the scroll takes them, and the next ones follow from below
    const say = (words: HTMLElement, come: number, go: number, middle = "0px") => {
      words.style.opacity = String(come * (1 - go))
      words.style.translate = `0 calc(${middle} + ${(1 - come) * 48 - go * 64}px)`
    }
    const beside = this.stage.clientWidth >= 1000, middle = beside ? "-50%" : "0px"
    say(hero, 1, part(deal, 0.02, 0.4))
    say(canvasNote, part(deal, 0.55, 0.95), part(near, 0.02, 0.4), middle)
    // Where the words are above the screen, they wait until it has passed them
    say(closeNote, beside ? part(near, 0.55, 0.95) : part(near, 0.82, 1), 0, middle)
    const open = part(near, 0.6, 1)
    panel.style.opacity = String(open)
    panel.style.visibility = open ? "visible" : "hidden"
    panel.style.translate = this.stage.clientWidth >= 700 ? `${(1 - open) * 36}px 0` : `0 ${(1 - open) * 36}px`

    this.stage.toggleAttribute("data-moving", !rest)
    this.arrive(step, rest)
  }

  /** What depends on the nearest step: what can be pressed, and whether the running screen is in use. */
  private arrive(step: number, rest: boolean): void {
    if (step !== this.step) {
      this.step = step
      this.stage.dataset.step = String(step)
      this.lift(-1)
      if (step > 0) void this.wake()
    }
    if (rest && step === 2) void this.wake().then((live) => { if (this.progress.at === 2) live.enter() })
    else if ("live" in this.stage.dataset) void this.live?.then((live) => { if (this.progress.at !== 2) live.leave() })
  }

  /** Where one card is on its way from the hand to its place. The first screen is the front card, on the right, and is dealt first. */
  private seat(board: HTMLElement, i: number, dealt: number): string {
    if (dealt === 1) return "none"
    const { x, y, scale } = this.hand, { canvas: view } = this, at = this.layout.places[board.dataset.screen!]!, last = this.boards.length - 1
    const { turn, up } = this.held[i]!, angle = ((last - i) / last - 0.5) * this.spread + turn, left = 1 - dealt
    // The camera is already where the canvas needs it, so the hand is worked out in the canvas's own terms
    const dx = (x - view.x) / view.z - (at.x + PHONE.width / 2), dy = (y - view.y) / view.z - (at.y + PHONE.height * PIVOT)
    return `translate(${dx * left}px, ${dy * left}px) rotate(${angle * left}deg) translateY(${(up / view.z) * left}px) scale(${between(scale / view.z, 1, dealt)})`
  }

  // ---------- Steps ---------- //

  /** The place in the tour this scroll asks for. Each move ends at its mark, and the first begins with the first scroll. */
  private wanted(): number {
    const { from, high, canvas, edit } = this.marks, at = this.scroll - from
    const move = (end: number) => Math.min(1, Math.max(0, (at - (end - MOVE * high)) / (MOVE * high)))
    return move(canvas) + move(edit)
  }

  /** The hand opens from a closed pile. */
  private open(): void {
    this.spread = this.reduced.matches ? SPREAD : 5
    this.draw(this.progress.at, Number.isInteger(this.progress.at))
    this.moveHand()
  }

  /** Brings the hand to how it should be, a little closer each frame. */
  private moveHand(): void {
    if (this.handFrame) return
    let before = performance.now()
    const frame = (now: number) => {
      const time = Math.min(50, Math.max(0, now - before)), slow = 1 - Math.exp(-time / 230), quick = 1 - Math.exp(-time / 65), last = this.boards.length - 1
      before = now
      let moving = Math.abs(SPREAD - this.spread) > 0.02
      this.spread = moving ? this.spread + (SPREAD - this.spread) * slow : SPREAD
      this.held.forEach((card, i) => {
        const away = last - i - this.lifted, turn = this.lifted < 0 ? 0 : (Math.sign(away) * 7) / (1 + Math.abs(away) * 0.45), up = this.lifted >= 0 && !away ? -26 : 0
        if (this.reduced.matches || Math.abs(turn - card.turn) + Math.abs(up - card.up) < 0.02) return void Object.assign(card, { turn, up })
        card.turn += (turn - card.turn) * quick
        card.up += (up - card.up) * quick
        moving = true
      })
      this.handFrame = moving ? requestAnimationFrame(frame) : 0
      // On its way to the canvas, the tour draws the cards anyway
      if (this.progress.at < 1) this.draw(this.progress.at, Number.isInteger(this.progress.at))
    }
    this.handFrame = requestAnimationFrame(frame)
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
    const { x, y, reach } = this.hand, { spread } = this, box = this.stage.getBoundingClientRect(), dx = event.clientX - box.left - x, dy = y - (event.clientY - box.top)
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
    if (seat === this.lifted || (this.step !== 0 && seat >= 0)) return
    this.lifted = seat
    this.moveHand()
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
