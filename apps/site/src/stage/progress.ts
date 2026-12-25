/** How quickly the tour catches up with the scroll, as a spring's stiffness. High enough to feel attached to the hand. */
const PULL = 11
/** The fastest it goes, in steps a second. A flick through the page still shows the cards being dealt. */
const FASTEST = 1.5
/** After this long without scrolling, a move that has begun finishes by itself. */
const PAUSE = 160
/** Less than this much of a move counts as a nudge, and goes back. */
const NUDGE = 0.08

/**
 * How far through the tour someone is: 0 is the hand, 1 the canvas, 2 one screen up close, and anything between is a move
 * under way. It follows the scroll in both directions. When the scroll stops halfway it carries on to the end of the move,
 * and scrolling on from there never takes back what already happened.
 */
export class Progress {
  at = 0
  private goal = 0
  private speed = 0
  private before = 0
  private frame = 0
  private pause: ReturnType<typeof setTimeout> | undefined
  private way: 1 | -1 = 1

  /** `draw` is called for each new position, and once more with `rest` when it has arrived. */
  constructor(private readonly draw: (at: number, rest: boolean) => void, private readonly still: () => boolean) {}

  /** Starts somewhere, without moving there. */
  begin(at: number): void {
    this.at = this.goal = Math.round(at)
    this.draw(this.at, true)
  }

  /** The page was scrolled to this place in the tour. */
  scrolled(to: number, down: boolean): void {
    this.way = down ? 1 : -1
    this.goal = down ? Math.max(this.goal, to) : Math.min(this.goal, to)
    clearTimeout(this.pause)
    this.pause = setTimeout(() => this.finish(), PAUSE)
    this.run()
  }

  /** Goes on to the end of a move, or back from one that hardly began. */
  private finish(): void {
    this.goal = this.way > 0 ? Math.ceil(this.goal - NUDGE) : Math.floor(this.goal + NUDGE)
    this.run()
  }

  private run(): void {
    if (this.still()) {
      const to = Math.round(this.goal)
      if (to !== this.at) this.draw((this.at = to), true)
      return
    }
    if (this.frame || this.goal === this.at) return
    this.before = performance.now()
    this.frame = requestAnimationFrame((now) => this.step(now))
  }

  private step(now: number): void {
    // After a pause of the page's own, go on from here instead of leaping
    let left = Math.min(0.05, Math.max(0, now - this.before) / 1000)
    this.before = now
    for (; left > 0; left -= 0.004) {
      const dt = Math.min(left, 0.004)
      this.speed += (PULL * PULL * (this.goal - this.at) - 2 * PULL * this.speed) * dt
      this.speed = Math.max(-FASTEST, Math.min(FASTEST, this.speed))
      this.at += this.speed * dt
    }
    const there = Math.abs(this.goal - this.at) < 0.0005 && Math.abs(this.speed) < 0.005
    if (there) { this.at = this.goal; this.speed = 0 }
    this.frame = there ? 0 : requestAnimationFrame((next) => this.step(next))
    this.draw(this.at, there && Number.isInteger(this.at))
  }
}
