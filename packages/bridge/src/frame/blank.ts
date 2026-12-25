/** How long nothing may move before a screen counts as settled. */
const QUIET_MS = 5000
/** How long to wait for a screen that keeps loading or moving without showing anything. */
const PATIENCE_MS = 30_000
/** Elements that are a picture themselves. What is in them isn't judged: a canvas can't be read, and a photo may still be on its way. */
const PICTURES = /^(IMG|CANVAS|VIDEO|IFRAME|INPUT|TEXTAREA|SELECT|PROGRESS|OBJECT|EMBED|svg)$/

/**
 * Notices when a screen has settled with nothing to see on it, and when something appears after all. One flat colour from
 * edge to edge counts as nothing. When in doubt it says nothing: a page that is loading, moving, or not painted isn't judged.
 */
export class BlankWatch {
  readonly #report: () => void
  /** Whether the app has had its chance to draw. */
  readonly #hasStarted: () => boolean
  #isBlank = false
  #requests = 0
  #movedAt = performance.now()
  /** When the current wait began. */
  #since = performance.now()
  #timer = 0

  constructor(report: () => void, hasStarted: () => boolean) {
    this.#report = report
    this.#hasStarted = hasStarted
  }

  get isBlank(): boolean { return this.#isBlank }

  /** Follows the app's requests from the start, since the first ones are made before anything is drawn. */
  followRequests(): void {
    const finish = () => { this.#requests--; this.#moved() }
    const real = window.fetch.bind(window)
    window.fetch = (...args) => {
      const [target] = args
      // Splay's own questions stay open for as long as there is no news
      if (String(target instanceof Request ? target.url : target).includes("/__splay/")) return real(...args)
      this.#requests++
      const answer = real(...args)
      answer.then(finish, finish)
      return answer
    }
    const { send } = XMLHttpRequest.prototype
    const watch = this
    XMLHttpRequest.prototype.send = function (body) {
      watch.#requests++
      this.addEventListener("loadend", finish, { once: true })
      try { send.call(this, body) } catch (error) { this.removeEventListener("loadend", finish); finish(); throw error }
    }
  }

  /** Starts judging. Every change to the page starts the wait again. */
  start(): void {
    new MutationObserver(() => this.#moved()).observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["style", "class"] })
    document.addEventListener("visibilitychange", () => this.#moved())
    this.#since = performance.now()
    this.#moved()
  }

  #moved(): void {
    this.#movedAt = performance.now()
    // Something may have appeared, which should show at once
    this.#timer ||= window.setTimeout(() => void this.#judge(), this.#isBlank ? 100 : QUIET_MS)
  }

  async #judge(): Promise<void> {
    // A page nobody sees isn't painted, and its animations stand still. Once it is painted they go on
    const asked = performance.now()
    await new Promise((resolve) => requestAnimationFrame(resolve))
    if (performance.now() - asked > 500) this.#since = this.#movedAt = performance.now()
    this.#timer = 0

    const now = performance.now()
    const showsSomething = hasPicture()
    if (showsSomething) this.#since = now
    if (this.#isBlank !== showsSomething) return
    if (this.#isBlank) return this.#set(false)
    const quiet = now - this.#movedAt
    const isBusy = !this.#hasStarted() || quiet < QUIET_MS - 50 || this.#requests > 0 || document.fonts.status === "loading" || isAnimating()
    if (innerWidth && innerHeight && this.#hasStarted() && (!isBusy || now - this.#since > PATIENCE_MS)) return this.#set(true)
    this.#timer = window.setTimeout(() => void this.#judge(), Math.max(500, QUIET_MS - quiet))
  }

  #set(blank: boolean): void {
    this.#isBlank = blank
    this.#report()
  }
}

/** Whether an animation is on its way to an end. Endless ones say nothing about being done. */
function isAnimating(): boolean {
  return document.getAnimations().some((animation) => animation.playState === "running" && Number.isFinite(animation.effect?.getComputedTiming().endTime))
}

/** Whether a person would see anything in the window: words, a picture, or an edge between two colours. */
function hasPicture(): boolean {
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT)
  for (let node = walker.nextNode() as Element | null; node; node = walker.nextNode() as Element | null) {
    if (/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(node.tagName) || node.closest("[data-splay-phone]")) continue
    if (isInView(node) && drawsSomething(node)) return true
  }
  return false
}

/**
 * Whether an element is inside the window and neither hidden nor see-through. What lies wholly behind the clock and the
 * island, or behind the home indicator, doesn't count: apps park things there that wait for their turn.
 */
function isInView(element: Element): boolean {
  const { left, top, right, bottom, width, height } = element.getBoundingClientRect()
  const inset = (side: string) => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(`--splay-inset-${side}`)) || 0
  return width > 0 && height > 0 && right > 0 && bottom > inset("top") && left < innerWidth && top < innerHeight - inset("bottom") &&
    (element.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) ?? true)
}

/** Whether an element itself puts something on the screen, leaving out what is inside it. */
function drawsSomething(element: Element): boolean {
  if (PICTURES.test(element.tagName)) return true
  if ([...element.childNodes].some((child) => child instanceof Text && child.data.trim())) return true
  const style = getComputedStyle(element)
  if (style.backgroundImage !== "none" || style.boxShadow !== "none") return true
  const behind = colorAround(element.parentElement)
  const differs = (color: string) => !isClear(color) && color !== behind
  if (["Top", "Right", "Bottom", "Left"].some((side) => parseFloat(style.getPropertyValue(`border-${side.toLowerCase()}-width`)) > 0 && differs(style.getPropertyValue(`border-${side.toLowerCase()}-color`)))) return true
  if (!differs(style.backgroundColor)) return false
  // From edge to edge it is only the colour of the page
  const { left, top, right, bottom } = element.getBoundingClientRect()
  return left > 1 || top > 1 || right < innerWidth - 1 || bottom < innerHeight - 1
}

/** The colour an element stands on: the nearest one around it. */
function colorAround(element: Element | null): string {
  for (; element; element = element.parentElement) {
    const { backgroundColor } = getComputedStyle(element)
    if (!isClear(backgroundColor)) return backgroundColor
  }
  return "rgb(255, 255, 255)"
}

const isClear = (color: string): boolean => /^(transparent|rgba\(.*, 0\))$/.test(color)
