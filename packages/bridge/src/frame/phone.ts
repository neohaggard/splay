/** What a page has painted behind a point, as `[r, g, b]`, or null where it can't be known (a photo, a canvas). */
export function colorBehind(x: number, y: number): [number, number, number] | null {
  for (const element of document.elementsFromPoint(x, y)) {
    if (element.closest("[data-splay-phone], [data-splay-tabs] > nav")) continue
    if (/^(IMG|CANVAS|VIDEO|svg)$/.test(element.tagName)) return null
    const style = getComputedStyle(element)
    const parts = /^rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/.exec(style.backgroundColor)
    if (parts && Number(parts[4] ?? 1) > 0.5) return [Number(parts[1]), Number(parts[2]), Number(parts[3])]
    if (style.backgroundImage.includes("url(")) return null
  }
  return null
}

/** Whether white reads better than black on a colour. */
const isDarkColor = ([red, green, blue]: [number, number, number]) => 0.299 * red + 0.587 * green + 0.114 * blue < 128

/** The studio's devices, told apart by their size, which is all a page knows of them. The rest are iPhones with an island. */
const HOME_BUTTON = "@media (max-width: 380px) and (min-height: 600.1px) and (max-height: 700px)"
const ANDROID = "@media (width: 412px) and (height: 923px)"
const TABLET = "@media (min-width: 700px) and (min-height: 600.1px)"

/**
 * Makes the frame feel like the phone it stands for: the safe areas the app reserves room for, and the clock, battery and home
 * indicator that fill them. Drawn over the page, out of the app's reach.
 */
export class Phone {
  static readonly #style = `
    :host { all: initial; position: fixed; inset: 0; z-index: 2147483647; pointer-events: none; color: #000; font-family: -apple-system, "SF Pro Text", system-ui, sans-serif }
    :host([data-on-dark]) { color: #fff }
    :host([data-no-status]) :is(.time, .icons) { display: none }
    :host([data-light-home]) .home { background: #fff }
    .time { position: absolute; top: 18px; left: 0; width: calc(50% - 63px); padding-left: 10px; box-sizing: border-box; text-align: center; font-size: 17px; line-height: 22px; font-weight: 600; letter-spacing: -0.2px }
    .icons { position: absolute; top: 23px; right: 0; width: calc(50% - 63px); padding-right: 10px; box-sizing: border-box; display: flex; justify-content: center; gap: 7px; align-items: center }
    .island { position: absolute; top: 11px; left: 50%; width: 126px; height: 37px; margin-left: -63px; border-radius: 19px; background: #000 }
    .home { position: absolute; bottom: 8px; left: 50%; width: 139px; height: 5px; margin-left: -69.5px; border-radius: 3px; background: #000 }
    svg { display: block; fill: currentColor }
    ${HOME_BUTTON} { .island, .home { display: none } .time { top: 2px; width: 100%; padding: 0; font-size: 12px; line-height: 16px } .icons { top: 0; width: auto; padding-right: 4px; scale: .72; transform-origin: 100% 0; margin-top: 4px } }
    ${ANDROID} { .time, .icons { width: auto; padding: 0 } .time { left: 24px; top: 13px; font-size: 15px; font-weight: 500 } .icons { right: 22px; top: 18px; scale: .92; transform-origin: 100% 50% }
      .island { top: 12px; width: 22px; height: 22px; margin-left: -11px } .home { width: 108px; height: 4px; margin-left: -54px } }
    ${TABLET} { .island { display: none } .time, .icons { width: auto; padding: 0 } .time { left: 22px; top: 5px; font-size: 13px; line-height: 16px } .icons { right: 20px; top: 7px; scale: .8; transform-origin: 100% 50% } .home { width: 230px; margin-left: -115px } }`

  readonly #host = document.createElement("div")

  constructor() {
    // Variables that stand in for `env(safe-area-inset-*)`
    const style = document.createElement("style")
    style.textContent = `
      :root { --splay-inset-top: 59px; --splay-inset-right: 0px; --splay-inset-bottom: 34px; --splay-inset-left: 0px }
      ${HOME_BUTTON} { :root { --splay-inset-top: 20px; --splay-inset-bottom: 0px } }
      ${ANDROID} { :root { --splay-inset-top: 46px; --splay-inset-bottom: 24px } }
      ${TABLET} { :root { --splay-inset-top: 24px; --splay-inset-bottom: 20px } }
      @media (max-height: 600px) { :root { --splay-inset-top: 20px; --splay-inset-bottom: 0px } }
      * { scrollbar-width: none } *::-webkit-scrollbar { display: none }
      html, body { overscroll-behavior: none; -webkit-font-smoothing: antialiased }
      [data-splay-inset] { padding-top: var(--splay-auto-top, 0px); padding-bottom: var(--splay-auto-bottom, 0px) }
      :root { --splay-tab-idle: #1c1c1e; --splay-glass: rgba(250,250,252,.72); --splay-glass-edge: rgba(255,255,255,.8); --splay-glass-lens: rgba(120,120,128,.16) }
      :root[data-splay-scheme=dark] { --splay-tab-idle: #f2f2f7; --splay-glass: rgba(38,38,42,.66); --splay-glass-edge: rgba(255,255,255,.14); --splay-glass-lens: rgba(120,120,128,.32) }
      :root { --splay-sheet: #fff } :root[data-splay-scheme=dark] { --splay-sheet: #1c1c1e }
      [data-splay-sheet] { --splay-inset-top: 0px; position: absolute; inset: 0; display: flex; flex-direction: column; justify-content: flex-end }
      [data-splay-sheet] > [data-dim] { position: absolute; inset: 0; background: rgba(0,0,0,.22); animation: splay-dim .3s }
      [data-splay-sheet] > section { position: relative; display: flex; flex-direction: column; min-height: 0; max-height: calc(100% - 68px); overflow: hidden; box-shadow: 0 0 40px rgba(0,0,0,.14); animation: splay-rise .38s cubic-bezier(.32,.72,0,1) }
      [data-splay-sheet] > section > i { position: absolute; z-index: 2; top: 5px; left: 50%; width: 36px; height: 5px; margin-left: -18px; border-radius: 3px; background: rgba(127,127,135,.5) }
      [data-splay-sheet] > section > header { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; height: 58px; padding: 0 16px; flex: none; font: 600 17px/22px -apple-system, system-ui, sans-serif; color: var(--splay-ios-label) }
      [data-splay-sheet] > section > header > :last-child { justify-self: end }
      @keyframes splay-rise { from { transform: translateY(100%) } } @keyframes splay-dim { from { opacity: 0 } }
      [data-splay-large-title] { position: relative; flex: 1; display: flex; flex-direction: column; min-height: 0; overflow: hidden }
      [data-splay-large-title] > h1 { position: absolute; z-index: 1; top: var(--splay-bar, 103px); left: 20px; right: 20px; margin: 0; pointer-events: none; font: 700 34px/41px -apple-system, system-ui, sans-serif; letter-spacing: .3px; color: var(--splay-ios-label); white-space: nowrap; overflow: hidden; text-overflow: ellipsis }
      [data-splay-tabs] { position: relative; flex: 1; display: flex; min-height: 0; max-width: 100%; height: 100% }
      [data-splay-tabs] > [data-content] { flex: 1; display: flex; min-width: 0 }
      [data-splay-tabs] > [data-content][hidden] { display: none }
      [data-splay-tabs] > nav { position: absolute; z-index: 10; bottom: 21px; left: 50%; transform: translateX(-50%); display: flex; padding: 4px; border-radius: 32px; box-sizing: border-box; width: max-content; max-width: calc(100% - 42px);
        background: var(--splay-glass); -webkit-backdrop-filter: blur(20px) saturate(1.8); backdrop-filter: blur(20px) saturate(1.8); box-shadow: 0 8px 32px rgba(0,0,0,.12), 0 0 0 .5px rgba(0,0,0,.05), inset 0 0 0 .5px var(--splay-glass-edge) }
      [data-splay-tabs] > nav button { all: unset; position: relative; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 1px; width: 76px; flex: 0 1 auto; min-width: 0; padding: 0 4px; height: 54px; border-radius: 27px; box-sizing: border-box; cursor: pointer; -webkit-tap-highlight-color: transparent }
      [data-splay-tabs] > nav button[data-active] { background: var(--splay-glass-lens) }
      [data-splay-tabs] > nav span { font: 600 10px/12px -apple-system, system-ui, sans-serif; white-space: nowrap }
      [data-splay-tabs] > nav i { position: absolute; top: 4px; right: 16px; min-width: 18px; height: 18px; padding: 0 5px; box-sizing: border-box; border-radius: 9px; background: #ff3b30; color: #fff; font: 500 12px/18px -apple-system, system-ui, sans-serif; text-align: center }`
    document.documentElement.append(style)

    this.#host.dataset.splayPhone = ""
    this.#host.attachShadow({ mode: "open" }).innerHTML = `<style>${Phone.#style}</style>
      <div class="time">9:41</div><div class="island"></div>
      <div class="icons">
        <svg width="19" height="12" viewBox="0 0 19 12"><rect y="8" width="3" height="4" rx="1"/><rect x="5.3" y="5.5" width="3" height="6.5" rx="1"/><rect x="10.6" y="2.8" width="3" height="9.2" rx="1"/><rect x="15.9" width="3" height="12" rx="1"/></svg>
        <svg width="17" height="12" viewBox="0 0 17 12"><path d="M8.5 2.4c2.3 0 4.4.9 6 2.4.1.1.3.1.4 0l1.2-1.2c.1-.1.1-.3 0-.4a11 11 0 0 0-15.2 0c-.1.1-.1.3 0 .4l1.2 1.2c.1.1.3.1.4 0 1.6-1.5 3.7-2.4 6-2.4Zm0 3.9c1.3 0 2.5.5 3.4 1.3.1.1.3.1.4 0l1.2-1.2c.1-.1.1-.3 0-.4a7.3 7.3 0 0 0-10 0c-.1.1-.1.3 0 .4l1.2 1.2c.1.1.3.1.4 0 .9-.8 2.1-1.3 3.4-1.3Zm2.3 2.6c.1.1.1.3 0 .4l-2.1 2.1a.3.3 0 0 1-.4 0L6.2 9.3a.3.3 0 0 1 0-.4 3.6 3.6 0 0 1 4.6 0Z"/></svg>
        <svg width="27" height="13" viewBox="0 0 27 13"><rect x=".5" y=".5" width="23" height="12" rx="3.8" fill="none" stroke="currentColor" opacity=".35"/><path d="M25 4.5v4c.8-.3 1.4-1.1 1.4-2s-.6-1.700-1.400-2Z" opacity=".4"/><rect x="2" y="2" width="20" height="9" rx="2.5"/></svg>
      </div><div class="home"></div>`
    document.documentElement.append(this.#host)
    setInterval(() => this.refresh(), 1000)
  }

  /**
   * Gives scroll views that ask for it the room iOS would: below the header, or the status bar when there is none, and
   * above the tab bar. `headerHeight` finds the height React Navigation worked out for the screen around an element.
   */
  fitScrollViews(headerHeight: (element: Element) => number): void {
    const root = getComputedStyle(document.documentElement)
    const [safeTop, safeBottom] = ["top", "bottom"].map((side) => parseFloat(root.getPropertyValue(`--splay-inset-${side}`)) || 0) as [number, number]
    for (const element of document.querySelectorAll<HTMLElement>("[data-splay-inset]")) {
      const box = element.getBoundingClientRect()
      if (!box.height) continue
      const bars = element.closest("[data-splay-tabs]") ? 83 : safeBottom
      const bar = headerHeight(element)
      const large = element.closest<HTMLElement>("[data-splay-large-title]")
      large?.style.setProperty("--splay-bar", `${bar - Math.max(0, large.getBoundingClientRect().top)}px`)
      const inSheet = element.closest("[data-splay-sheet]") !== null
      const top = inSheet ? 0 : Math.max(0, Math.max(bar, safeTop) + (large ? 52 : 0) - Math.max(0, box.top))
      const bottom = Math.max(0, bars - Math.max(0, innerHeight - box.bottom))
      element.style.setProperty("--splay-auto-top", `${top}px`)
      element.style.setProperty("--splay-auto-bottom", `${bottom}px`)
    }
  }

  /** Stretches pictures pinned to all four sides. The web keeps an SVG's own shape there, and a phone fills the space. */
  fitPictures(): void {
    for (const svg of document.querySelectorAll<SVGSVGElement>("svg:not([data-splay-fit])")) {
      if (svg.closest("[data-splay-phone]")) continue
      svg.dataset.splayFit = ""
      const { position, top, right, bottom, left } = svg.style.cssText || svg.classList.length ? getComputedStyle(svg) : ({} as CSSStyleDeclaration)
      if (position !== "absolute") continue
      const parent = svg.parentElement?.getBoundingClientRect()
      if (!svg.hasAttribute("height") && !svg.style.height && top === "0px" && bottom !== "auto" && parent) svg.style.height = "-webkit-fill-available"
      if (!svg.hasAttribute("width") && !svg.style.width && left === "0px" && right !== "auto" && parent) svg.style.width = "-webkit-fill-available"
    }
  }

  /** Shows dark or light symbols as the app asked, or, when it never did, for what is behind them. */
  refresh(): void {
    const { splayStatus: asked, splayStatusHidden, splayScheme } = document.documentElement.dataset
    const isDark = splayScheme === "dark"
    const behind = asked ? null : (colorBehind(40, 28) ?? colorBehind(innerWidth / 2, 70))
    const onDark = asked === "light" || (asked !== "dark" && (asked === "inverted" ? !isDark : behind ? isDarkColor(behind) : isDark))
    this.#host.toggleAttribute("data-on-dark", onDark)

    // iOS picks the home indicator's colour from what is behind it, whatever the app says
    const under = colorBehind(innerWidth / 2 + 80, innerHeight - 10)
    this.#host.toggleAttribute("data-light-home", under ? isDarkColor(under) : isDark)
    this.#host.toggleAttribute("data-no-status", splayStatusHidden !== undefined)
  }
}
