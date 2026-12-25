import { config } from "./config.ts"

/**
 * Decides light or dark for this frame alone. The browser's own setting is hidden from the app: `matchMedia` answers from
 * here, and `prefers-color-scheme` rules in stylesheets are rewritten to match or not.
 */
export class SchemeOverride {
  /** Emulated iOS system colours, light then dark. */
  static readonly #iosColors: Record<string, [string, string]> = {
    label: ["#000000", "#ffffff"], secondaryLabel: ["#3c3c4399", "#ebebf599"], tertiaryLabel: ["#3c3c434d", "#ebebf54d"], quaternaryLabel: ["#3c3c432e", "#ebebf52e"],
    placeholderText: ["#3c3c434d", "#ebebf54d"], separator: ["#3c3c434a", "#54545899"], opaqueSeparator: ["#c6c6c8", "#38383a"], link: ["#007aff", "#0b84ff"],
    systemBackground: ["#ffffff", "#000000"], secondarySystemBackground: ["#f2f2f7", "#1c1c1e"], tertiarySystemBackground: ["#ffffff", "#2c2c2e"],
    systemGroupedBackground: ["#f2f2f7", "#000000"], secondarySystemGroupedBackground: ["#ffffff", "#1c1c1e"], tertiarySystemGroupedBackground: ["#f2f2f7", "#2c2c2e"],
    systemFill: ["#78788033", "#7878805c"], secondarySystemFill: ["#78788029", "#78788052"], tertiarySystemFill: ["#7676801f", "#7676803d"], quaternarySystemFill: ["#74748014", "#7474802e"],
    systemBlue: ["#007aff", "#0a84ff"], systemGreen: ["#34c759", "#30d158"], systemIndigo: ["#5856d6", "#5e5ce6"], systemOrange: ["#ff9500", "#ff9f0a"], systemPink: ["#ff2d55", "#ff375f"],
    systemPurple: ["#af52de", "#bf5af2"], systemRed: ["#ff3b30", "#ff453a"], systemTeal: ["#30b0c7", "#40c8e0"], systemYellow: ["#ffcc00", "#ffd60a"], systemMint: ["#00c7be", "#63e6e2"],
    systemCyan: ["#32ade6", "#64d2ff"], systemBrown: ["#a2845e", "#ac8e68"], systemGray: ["#8e8e93", "#8e8e93"], systemGray2: ["#aeaeb2", "#636366"], systemGray3: ["#c7c7cc", "#48484a"],
    systemGray4: ["#d1d1d6", "#3a3a3c"], systemGray5: ["#e5e5ea", "#2c2c2e"], systemGray6: ["#f2f2f7", "#1c1c1e"], darkText: ["#000000", "#000000"], lightText: ["#ffffff99", "#ffffff99"], clear: ["#00000000", "#00000000"],
  }

  #scheme: "light" | "dark"
  readonly #queries = new Set<SchemeQuery>()
  /** Rules seen so far, with the media text they had. */
  readonly #rules = new Map<CSSMediaRule | CSSImportRule | CSSStyleSheet, string>()
  readonly #scanned = new WeakMap<CSSStyleSheet, number>()
  readonly #dynamic: string[] = []
  readonly #colors = document.createElement("style")

  constructor() {
    const real = window.matchMedia.bind(window)
    // Out of the canvas there is no one to say which, so a page on its own, such as for a picture, follows its browser
    const own = window.parent === window && real("(prefers-color-scheme: dark)").matches ? "dark" : "light"
    this.#scheme = config.lockedScheme ?? own
    window.matchMedia = (query) => {
      if (!/prefers-color-scheme/.test(query)) return real(query)
      const fake = new SchemeQuery(query, this.#scheme)
      this.#queries.add(fake)
      return fake as unknown as MediaQueryList
    }

    // Colours by name, and the ones apps define with a light and a dark value
    config.dynamicColor = (light, dark) => {
      const name = `--splay-dynamic-${this.#dynamic.length}`
      this.#dynamic.push(`:root{${name}:${String(light)}}:root[data-splay-scheme=dark]{${name}:${String(dark)}}`)
      this.#writeColors()
      return `var(${name})`
    }
    config.setAppScheme = (scheme) => this.set(scheme ?? config.lockedScheme ?? "light")
    document.documentElement.append(this.#colors)
    this.#writeColors()

    // Rules arrive at any time: from the bundle, from a save, from a styling library
    const insertRule = CSSStyleSheet.prototype.insertRule
    const override = this
    CSSStyleSheet.prototype.insertRule = function (rule, index) {
      const at = insertRule.call(this, rule, index)
      if (rule.includes("prefers-color-scheme")) override.#readRule(this.cssRules[at])
      return at
    }
    new MutationObserver(() => this.#readSheets()).observe(document.documentElement, { childList: true, subtree: true, characterData: true })
    this.#apply()
  }

  get scheme(): "light" | "dark" { return this.#scheme }

  /** Switches the frame. An app fixed to one scheme stays there, as it would on a phone. */
  set(scheme: "light" | "dark"): void {
    const next = config.lockedScheme ?? scheme
    if (next === this.#scheme) return
    this.#scheme = next
    this.#apply()
    for (const query of this.#queries) query.update(next)
  }

  #apply(): void {
    document.documentElement.dataset.splayScheme = this.#scheme
    document.documentElement.style.colorScheme = this.#scheme
    this.#readSheets()
    for (const [rule, media] of this.#rules) this.#write(rule, media)
  }

  #writeColors(): void {
    const colors = Object.entries(SchemeOverride.#iosColors)
    const list = (index: 0 | 1) => colors.map(([name, pair]) => `--splay-ios-${name}:${pair[index]}`).join(";")
    this.#colors.textContent = `:root{${list(0)}}:root[data-splay-scheme=dark]{${list(1)}}${this.#dynamic.join("")}`
  }

  /** Looks through stylesheets that have changed size since last time. */
  #readSheets(): void {
    for (const sheet of [...document.styleSheets, ...document.adoptedStyleSheets]) {
      try {
        if (this.#scanned.get(sheet) === sheet.cssRules.length) continue
        this.#scanned.set(sheet, sheet.cssRules.length)
        for (const rule of sheet.cssRules) this.#readRule(rule)
      } catch {
        // A stylesheet from another origin can't be read
      }
    }
  }

  #readRule(rule: CSSRule | undefined): void {
    if (!rule) return
    if (rule instanceof CSSMediaRule && rule.media.mediaText.includes("prefers-color-scheme") && !this.#rules.has(rule)) {
      this.#rules.set(rule, rule.media.mediaText)
      this.#write(rule, rule.media.mediaText)
    }
    if ("cssRules" in rule) for (const inner of (rule as CSSGroupingRule).cssRules) this.#readRule(inner)
  }

  /** Replaces the scheme condition with one that always or never holds. */
  #write(rule: CSSMediaRule | CSSImportRule | CSSStyleSheet, media: string): void {
    rule.media.mediaText = media.replace(/\(\s*prefers-color-scheme\s*:\s*(light|dark)\s*\)/g, (_, wanted) => (wanted === this.#scheme ? "(min-width:0px)" : "(max-width:0px)"))
  }
}

/** A `MediaQueryList` for a colour scheme query that the frame controls. */
class SchemeQuery extends EventTarget {
  readonly media: string
  matches: boolean
  onchange: ((event: Event) => void) | null = null
  readonly #wanted: string

  constructor(media: string, scheme: string) {
    super()
    this.media = media
    this.#wanted = /prefers-color-scheme\s*:\s*(light|dark)/.exec(media)?.[1] ?? "light"
    this.matches = this.#wanted === scheme
  }

  addListener(listener: EventListener): void { this.addEventListener("change", listener) }
  removeListener(listener: EventListener): void { this.removeEventListener("change", listener) }

  update(scheme: string): void {
    const matches = this.#wanted === scheme
    if (matches === this.matches) return
    this.matches = matches
    const event = Object.assign(new Event("change"), { matches, media: this.media })
    this.onchange?.(event)
    this.dispatchEvent(event)
  }
}
