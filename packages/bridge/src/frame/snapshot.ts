/** Turns the page into a picture without help from outside: the page is copied into an SVG, which the browser can draw. */
export class Snapshot {
  /** Files already read as data addresses, since the same fonts and images appear every time. */
  readonly #inlined = new Map<string, Promise<string>>()
  #scale = 2

  /** The page as a WebP address, at `scale` pixels per point. Null when the browser refuses. */
  async take(scale = 2): Promise<string | null> {
    const { innerWidth: width, innerHeight: height } = window
    this.#scale = scale
    const root = await this.#copy(document.documentElement)
    if (!root) return null
    const style = document.createElement("style")
    style.textContent = `${await this.#styles()} *,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}`
    ;(root.querySelector("head") ?? root).append(style)

    // `:root` in the page's styles means the SVG here, so it gets the page's own attributes
    const attributes = [...document.documentElement.attributes].filter(({ name }) => name !== "class" && name !== "lang").map(({ name, value }) => `${name}="${escapeAttribute(value)}"`).join(" ")
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width * scale}" height="${height * scale}" viewBox="0 0 ${width} ${height}" ${attributes}><foreignObject width="${width}" height="${height}">${new XMLSerializer().serializeToString(root)}</foreignObject></svg>`

    const image = new Image()
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
    try {
      await image.decode()
      const canvas = Object.assign(document.createElement("canvas"), { width: width * scale, height: height * scale })
      const context = canvas.getContext("2d")!
      context.drawImage(image, 0, 0)
      return canvas.toDataURL("image/webp", 0.9)
    } catch {
      return null
    }
  }

  // ---------- Page ---------- //

  /** Copies an element and what is visible in it, with images and canvases drawn in and scroll positions kept. */
  async #copy(element: Element): Promise<Element | null> {
    if (/^(SCRIPT|NOSCRIPT|STYLE|LINK|META|IFRAME)$/.test(element.tagName)) return null
    if (element !== document.documentElement && element.tagName !== "HEAD" && getComputedStyle(element).display === "none") return null

    // Things whose picture isn't in the markup
    if (element instanceof HTMLCanvasElement) return this.#picture(element, this.#canvas(element))
    if (element instanceof HTMLVideoElement) return this.#picture(element, element.poster ? await this.#inline(element.poster) : "")
    const copy = element.cloneNode(false) as Element
    if (element instanceof HTMLImageElement && copy instanceof HTMLImageElement) {
      copy.removeAttribute("srcset")
      copy.removeAttribute("loading")
      copy.src = await this.#shown(element, element.currentSrc || element.src)
      return copy
    }
    if (element instanceof HTMLInputElement) copy.setAttribute("value", element.value)
    if (element instanceof HTMLTextAreaElement) copy.textContent = element.value
    const inlineStyle = copy.getAttribute("style")
    if (inlineStyle?.includes("url(")) copy.setAttribute("style", await this.#inlineUrls(inlineStyle, document.baseURI, element))

    // Children, including what lives in a shadow root
    const children = [...(element.shadowRoot?.childNodes ?? []), ...element.childNodes]
    for (const child of children) {
      if (child instanceof Text) copy.append(child.data)
      else if (child instanceof Element) {
        const inner = element.shadowRoot && child.tagName === "STYLE" ? this.#scoped(child.textContent ?? "") : await this.#copy(child)
        if (inner) copy.append(inner)
      }
    }

    // A copy starts unscrolled, so its contents are moved instead
    if (element.scrollTop || element.scrollLeft) {
      for (const child of copy.children) {
        const style = (child as HTMLElement).style
        if (style) style.setProperty("translate", `${-element.scrollLeft}px ${-element.scrollTop}px`)
      }
    }
    return copy
  }

  /** The phone's own styles, which live in its shadow root on the page and beside everything else in the copy. */
  #scoped(css: string): Element {
    const style = document.createElement("style")
    style.textContent = css
      .replace(/:host\(\[([\w-]+)\]\)/g, "[data-splay-phone][$1]").replace(/:host/g, "[data-splay-phone]")
      .replace(/(^|})\s*\.(time|icons|island|home)/g, "$1 [data-splay-phone] .$2").replace(/(^|})\s*svg/g, "$1 [data-splay-phone] svg")
    return style
  }

  /** An image the size of the element it replaces. */
  #picture(element: HTMLElement, source: string): Element {
    const image = document.createElement("img")
    for (const { name, value } of element.attributes) if (name === "class" || name === "style") image.setAttribute(name, value)
    image.style.width ||= `${element.clientWidth}px`
    image.style.height ||= `${element.clientHeight}px`
    if (source) image.src = source
    return image
  }

  #canvas(canvas: HTMLCanvasElement): string {
    try {
      return canvas.toDataURL()
    } catch {
      return ""
    }
  }

  // ---------- Styles ---------- //

  /** Every rule in effect, with its fonts and images inside it. */
  async #styles(): Promise<string> {
    const parts = await Promise.all([...document.styleSheets, ...document.adoptedStyleSheets].filter((sheet) => !sheet.disabled).map(async (sheet) => {
      try {
        const css = [...sheet.cssRules].map((rule) => rule.cssText).join("\n")
        return await this.#inlineUrls(css, sheet.href ?? document.baseURI)
      } catch {
        return ""
      }
    }))
    return parts.join("\n")
  }

  /** Puts the files a style names inside it. `on` is the one element the style is for, when there is one. */
  async #inlineUrls(css: string, base: string, on?: Element): Promise<string> {
    const urls = [...new Set([...css.matchAll(/url\((["']?)(?!data:|#)([^"')]+)\1\)/g)].map((match) => match[2]!))]
    const inlined = await Promise.all(urls.map((url) => (on ? this.#shown(on, new URL(url, base).href) : this.#inline(new URL(url, base).href))))
    urls.forEach((url, index) => { css = css.replaceAll(new RegExp(`url\\((["']?)${url.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\1\\)`, "g"), `url("${inlined[index]}")`) })
    return css
  }

  /** An image at the size an element shows it, which for a list of photos is a hundredth of the files. Empty when it is out of sight. */
  #shown(element: Element, url: string): Promise<string> {
    if (!url || url.startsWith("data:")) return Promise.resolve(url)
    const { width, height, top, bottom, left, right } = element.getBoundingClientRect()
    if (!width || !height || bottom < 0 || top > innerHeight || right < 0 || left > innerWidth) return Promise.resolve(EMPTY_IMAGE)
    const key = `${url} ${Math.round(width)}x${Math.round(height)} ${this.#scale}`
    const known = this.#inlined.get(key)
    if (known) return known
    const drawing = this.#shrink(url, width * this.#scale, height * this.#scale).catch(() => this.#inline(url))
    this.#inlined.set(key, drawing)
    return drawing
  }

  /** Redraws an image just large enough to cover a size. Fails for drawings, and for images another site won't share. */
  async #shrink(url: string, width: number, height: number): Promise<string> {
    if (/\.svg(\?|$)/.test(url)) throw new Error("Drawings stay as they are.")
    const image = Object.assign(new Image(), { crossOrigin: "anonymous", src: url })
    await image.decode()
    const factor = Math.min(1, Math.max(width / image.naturalWidth, height / image.naturalHeight))
    const canvas = Object.assign(document.createElement("canvas"), { width: Math.ceil(image.naturalWidth * factor), height: Math.ceil(image.naturalHeight * factor) })
    canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL("image/webp", 0.85)
  }

  /** A file as a data address, or an empty one when it can't be read. */
  #inline(url: string): Promise<string> {
    if (!url || url.startsWith("data:")) return Promise.resolve(url)
    const known = this.#inlined.get(url)
    if (known) return known
    const reading = fetch(url).then((response) => response.blob()).then((blob) => new Promise<string>((resolve) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result as string)
      reader.onerror = () => resolve("data:,")
      reader.readAsDataURL(blob)
    })).catch(() => "data:,")
    this.#inlined.set(url, reading)
    return reading
  }
}

/** A see-through pixel. */
const EMPTY_IMAGE = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"

const escapeAttribute = (text: string): string => text.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;")
