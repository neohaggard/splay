import type { Rect } from "@splay/protocol"

export interface View { x: number; y: number; z: number }
export const MIN_ZOOM = 0.06
export const MAX_ZOOM = 6
const SETTLE_MS = 140

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))
const easeOut = (t: number) => 1 - (1 - t) ** 4

/**
 * Where we're looking. Moves the world element directly rather than through React, so panning never waits for a render;
 * everything drawn in the world reads `--z` to stay the same size on screen.
 */
class Camera {
  view: View = { x: 0, y: 0, z: 0.4 }
  /** Part of the window covered by panels, so "fit" means the part you can see. */
  inset = { left: 0, right: 0, top: 0, bottom: 0 }
  private world: HTMLElement | null = null
  private host: HTMLElement | null = null
  private flight = 0
  private target: View | null = null
  private settle = 0
  private readonly listeners = new Set<(v: View) => void>()

  attach(host: HTMLElement | null, world: HTMLElement | null) { this.host = host; this.world = world; if (world) this.draw() }
  subscribe = (fn: (v: View) => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn) } }
  snapshot = () => this.view

  /** Where we're looking, or on the way to. The same object until something else moves the canvas. */
  get goal(): View { return this.target ?? this.view }

  get box() { return this.host?.getBoundingClientRect() ?? new DOMRect(0, 0, innerWidth, innerHeight) }

  toWorld(clientX: number, clientY: number) { const b = this.box; return { x: (clientX - b.left - this.view.x) / this.view.z, y: (clientY - b.top - this.view.y) / this.view.z } }

  pan(dx: number, dy: number) { this.stop(); this.set({ ...this.view, x: this.view.x + dx, y: this.view.y + dy }) }

  zoomAt(clientX: number, clientY: number, factor: number) {
    this.stop()
    const b = this.box, z = clamp(this.view.z * factor, MIN_ZOOM, MAX_ZOOM), k = z / this.view.z, px = clientX - b.left, py = clientY - b.top
    this.set({ z, x: px - (px - this.view.x) * k, y: py - (py - this.view.y) * k })
  }

  zoomTo(z: number) { const b = this.box, k = z / this.view.z, px = (b.width + this.inset.left - this.inset.right) / 2, py = b.height / 2; this.fly({ z, x: px - (px - this.view.x) * k, y: py - (py - this.view.y) * k }, 220) }

  /** The view that shows all of `rect` in the clear part of the canvas. */
  fitView(rect: Rect, padding = 64, max = 1): View {
    const b = this.box, w = Math.max(80, b.width - this.inset.left - this.inset.right), h = Math.max(80, b.height - this.inset.top - this.inset.bottom)
    const z = clamp(Math.min((w - padding * 2) / rect.width, (h - padding * 2) / rect.height, max), MIN_ZOOM, MAX_ZOOM)
    return { z, x: this.inset.left + w / 2 - (rect.x + rect.width / 2) * z, y: this.inset.top + h / 2 - (rect.y + rect.height / 2) * z }
  }

  fly(to: View, ms = 480) {
    this.stop()
    if (matchMedia("(prefers-reduced-motion: reduce)").matches || document.hidden) return this.set(to)
    this.target = to
    const from = this.view, start = performance.now(), b = this.box, c = { x: b.width / 2, y: b.height / 2 }
    const mid = (v: View) => ({ x: (c.x - v.x) / v.z, y: (c.y - v.y) / v.z }), a = mid(from), d = mid(to)
    const step = (now: number) => {
      const t = clamp((now - start) / ms, 0, 1), k = easeOut(t), z = from.z * (to.z / from.z) ** k, far = Math.abs(to.z - from.z) < 1e-4 ? k : (1 / from.z - 1 / z) / (1 / from.z - 1 / to.z)
      this.set(t === 1 ? to : { z, x: c.x - (a.x + (d.x - a.x) * far) * z, y: c.y - (a.y + (d.y - a.y) * far) * z })
      if (t < 1) this.flight = requestAnimationFrame(step)
    }
    this.flight = requestAnimationFrame(step)
  }

  stop() { cancelAnimationFrame(this.flight); this.target = null }
  set(v: View) { this.view = v; this.draw(); this.listeners.forEach(fn => fn(v)) }

  private draw() {
    const w = this.world
    if (!w) return
    w.style.willChange = "transform"
    w.style.transform = `translate3d(${this.view.x}px, ${this.view.y}px, 0) scale(${this.view.z})`
    w.style.setProperty("--z", String(this.view.z))
    clearTimeout(this.settle)
    // Letting go of the layer makes the browser redraw the screens sharp at the new size.
    this.settle = window.setTimeout(() => { w.style.willChange = "auto" }, SETTLE_MS)
  }
}

export const camera = new Camera()
