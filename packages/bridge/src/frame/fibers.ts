import type { ElementId, LiveNode, LiveTree, Rect } from "@splay/protocol"

/** The parts of a React fiber this file reads. They have kept these names from React 17 to 19. */
export interface Fiber {
  tag: number
  index: number
  type: any
  memoizedProps: any
  memoizedState: any
  stateNode: any
  child: Fiber | null
  sibling: Fiber | null
  return: Fiber | null
  alternate: Fiber | null
  _debugOwner?: Fiber | null
}

/** Fiber tags, from React's own list. */
const HOST_TEXT = 6, PORTAL = 4, FRAGMENT = 7, OFFSCREEN = 22
/** Whether a fiber is a DOM element. Other renderers on the page (Skia, three.js) have host fibers that aren't. */
const isHostElement = (fiber: Fiber) => (fiber.tag === 5 || fiber.tag === 26 || fiber.tag === 27) && fiber.stateNode instanceof Element

/** One stamped element on screen, tied to its fiber until the next commit. */
export interface Entry { key: string; id: ElementId; fiber: Fiber; parent: Entry | null; children: Entry[] }

/** The file and index in an id, without the content hash, which changes on every save. */
export const place = (id: ElementId): string => id.replace(/@[0-9a-z]+$/, "")

/**
 * Knows every source element on screen. React reports each commit through the hook its developer tools use, and the
 * tree is read again only when someone asks after one.
 */
export class FiberIndex {
  readonly #roots = new Set<{ current: Fiber }>()
  /** Keys outlive commits: a fiber and its alternate take turns being the current one. */
  readonly #keys = new WeakMap<Fiber, string>()
  readonly #listeners = new Set<() => void>()
  #entries: Entry[] = []
  #byFiber = new Map<Fiber, Entry>()
  #byPlace = new Map<string, Entry[]>()
  #byKey = new Map<string, Entry>()
  #stale = true
  #count = 0

  constructor() {
    // React looks for this once, when its renderer loads
    const target = window as unknown as { __REACT_DEVTOOLS_GLOBAL_HOOK__?: any }
    const hook = (target.__REACT_DEVTOOLS_GLOBAL_HOOK__ ??= {
      renderers: new Map(), supportsFiber: true, isDisabled: false, checkDCE() {}, on() {}, off() {}, emit() {}, sub: () => () => {},
      inject(renderer: unknown) { const id = this.renderers.size + 1; this.renderers.set(id, renderer); return id },
      onCommitFiberRoot() {}, onCommitFiberUnmount() {}, onPostCommitFiberRoot() {}, onScheduleFiberRoot() {},
    })
    const commit = hook.onCommitFiberRoot
    hook.onCommitFiberRoot = (...args: any[]) => {
      this.#roots.add(args[1])
      this.#stale = true
      for (const listener of this.#listeners) listener()
      return commit?.apply(hook, args)
    }
  }

  /** Whether React has drawn anything yet. */
  get hasDrawn(): boolean { return this.#roots.size > 0 }

  /** Runs after every React commit, before the browser paints. */
  onCommit(listener: () => void): void { this.#listeners.add(listener) }

  /** Every element on screen, outermost first. */
  get entries(): Entry[] {
    this.#refresh()
    return this.#entries
  }

  /** All the places one source element appears. */
  find(id: ElementId): Entry[] {
    this.#refresh()
    return this.#byPlace.get(place(id)) ?? []
  }

  get(key: string): Entry | undefined {
    this.#refresh()
    return this.#byKey.get(key)
  }

  /** The source elements around a DOM node, outermost first. */
  around(node: Element): Entry[] {
    this.#refresh()
    const stack: Entry[] = []
    for (let fiber = this.#fiberOf(node); fiber; fiber = fiber.return) {
      const entry = this.#byFiber.get(fiber) ?? (fiber.alternate ? this.#byFiber.get(fiber.alternate) : undefined)
      if (entry && stack.at(-1) !== entry) stack.push(entry)
    }
    return stack.reverse()
  }

  /** The outermost DOM elements an element rendered. */
  elements(entry: Entry): Element[] {
    const inline: Element[] = [], elsewhere: Element[] = []
    const visit = (fiber: Fiber | null, inPortal: boolean) => {
      for (; fiber; fiber = fiber.sibling) {
        if (isHostElement(fiber)) (inPortal ? elsewhere : inline).push(fiber.stateNode as Element)
        else visit(fiber.child, inPortal || fiber.tag === PORTAL)
      }
    }
    if (isHostElement(entry.fiber)) return [entry.fiber.stateNode as Element]
    visit(entry.fiber.child, false)
    return inline.length ? inline : elsewhere
  }

  /** What an element draws itself: its outermost DOM elements, and all inside them that belongs to no other source element. */
  ownElements(entry: Entry): Element[] {
    const others = new Set<Element>()
    const leaveOut = (inner: Entry) => { for (const child of inner.children) { for (const element of this.elements(child)) others.add(element); leaveOut(child) } }
    leaveOut(entry)
    const visit = (element: Element): Element[] => [element, ...[...element.children].filter((child) => !others.has(child)).flatMap(visit)]
    return this.elements(entry).flatMap(visit)
  }

  /** The height of the navigation header around a DOM node, which React Navigation shares through a context. */
  headerHeight(node: Element): number {
    for (let fiber = this.#fiberOf(node); fiber; fiber = fiber.return) {
      const context = fiber.type?._context ?? fiber.type
      if (context?.displayName === "HeaderHeightContext" && typeof fiber.memoizedProps?.value === "number") return fiber.memoizedProps.value as number
    }
    return 0
  }

  /** The text fibers under an element, stopping at stamped elements inside it. */
  texts(entry: Entry): { node: Text | Element; value: string }[] {
    const found: { node: Text | Element; value: string }[] = []
    const visit = (fiber: Fiber | null) => {
      for (; fiber; fiber = fiber.sibling) {
        const other = this.#byFiber.get(fiber)
        if (other && other !== entry) continue
        const only = isHostElement(fiber) ? fiber.memoizedProps?.children : undefined
        if (fiber.tag === HOST_TEXT) found.push({ node: fiber.stateNode as Text, value: String(fiber.memoizedProps) })
        else if (typeof only === "string" || typeof only === "number") found.push({ node: fiber.stateNode as Element, value: String(only) })
        else visit(fiber.child)
      }
    }
    visit(entry.fiber.child)
    return found
  }

  // ---------- Protocol shapes ---------- //

  /** Where an element is, in the frame's own pixels. Null when it isn't visible. */
  rect(entry: Entry): Rect | null {
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity
    const add = (element: Element) => {
      const box = element.getBoundingClientRect()
      if (box.width || box.height) {
        left = Math.min(left, box.left); top = Math.min(top, box.top)
        right = Math.max(right, box.right); bottom = Math.max(bottom, box.bottom)
      } else if (element.isConnected && element.children.length) {
        // `display: contents` and zero-size wrappers are as big as what they hold
        for (const child of element.children) add(child)
      }
    }
    for (const element of this.elements(entry)) if (element.checkVisibility?.() ?? true) add(element)
    return right > left || bottom > top ? { x: left, y: top, width: right - left, height: bottom - top } : null
  }

  /** An element as the studio sees it, or null when it isn't visible. */
  node(entry: Entry): LiveNode | null {
    const rect = this.rect(entry)
    if (!rect) return null
    const element = this.elements(entry)[0]
    const radius = element ? parseFloat(getComputedStyle(element).borderTopLeftRadius) : 0
    const text = this.texts(entry).map(({ value }) => value).join("")
    return {
      key: entry.key, id: entry.id, name: nameOf(entry.id, entry.fiber), rect, owners: this.#owners(entry), ...itemField(entry.fiber),
      ...(radius ? { radius } : {}),
      ...(text ? { text: text.slice(0, 200) } : {}),
    }
  }

  /** The visible tree. Several top elements are returned under the first one that holds the rest, or a wrapper of the page. */
  tree(): LiveTree | null {
    const build = (entry: Entry): LiveTree[] => {
      const node = this.node(entry)
      const children = entry.children.flatMap(build)
      return node ? [{ node, children }] : children
    }
    const tops = this.entries.filter((entry) => !entry.parent).flatMap(build)
    if (tops.length < 2) return tops[0] ?? null
    const [first, ...rest] = tops
    return { node: first!.node, children: [...first!.children, ...rest] }
  }

  // ---------- Reading React's tree ---------- //

  #refresh(): void {
    if (!this.#stale) return
    this.#stale = false
    this.#entries = []
    this.#byFiber = new Map()
    this.#byPlace = new Map()
    this.#byKey = new Map()
    for (const root of this.#roots) this.#read(root.current.child, null)
  }

  #read(fiber: Fiber | null, parent: Entry | null): void {
    for (; fiber; fiber = fiber.sibling) {
      // A hidden subtree is mounted but not on screen
      if (fiber.tag === OFFSCREEN && fiber.memoizedState !== null) continue
      const id = fiber.memoizedProps?.["data-splay"] as unknown
      let inside = parent
      if (typeof id === "string") {
        // A component that passes its props on carries the same id twice: it is still one element
        if (parent?.id === id) this.#byFiber.set(fiber, parent)
        else inside = this.#add(fiber, id, parent)
      }
      this.#read(fiber.child, inside)
    }
  }

  #add(fiber: Fiber, id: ElementId, parent: Entry | null): Entry {
    const key = this.#keys.get(fiber) ?? (fiber.alternate ? this.#keys.get(fiber.alternate) : undefined) ?? `n${++this.#count}`
    this.#keys.set(fiber, key)
    const entry: Entry = { key, id, fiber, parent, children: [] }
    parent?.children.push(entry)
    this.#entries.push(entry)
    this.#byFiber.set(fiber, entry)
    this.#byKey.set(key, entry)
    const siblings = this.#byPlace.get(place(id))
    if (siblings) siblings.push(entry)
    else this.#byPlace.set(place(id), [entry])
    return entry
  }

  /** The fiber React attached to a DOM node, or to its nearest ancestor that has one. */
  #fiberOf(node: Element | null): Fiber | null {
    for (; node; node = node.parentElement) {
      for (const key in node) if (key.startsWith("__reactFiber$")) return (node as unknown as Record<string, Fiber>)[key]!
    }
    return null
  }

  /**
   * The app's own components an element was written in, outermost first. React records who created each element. When that
   * was a library (a list calling `renderItem`), the library's component is skipped: the element isn't in its source.
   * A screen's elements don't list the layouts around it, which hold every screen alike.
   */
  #owners({ id: own, fiber }: Entry): LiveNode["owners"] {
    const owners: LiveNode["owners"] = []
    const isLayout = (id: string) => /(^|\/)_layout\.[jt]sx?#/.test(id)
    let throughLibrary = false
    // A component that passes its props on repeats its id, so each is judged once
    let last: unknown
    for (let owner = fiber._debugOwner; owner; owner = owner._debugOwner) {
      const id = owner.memoizedProps?.["data-splay"] as unknown
      if (typeof id !== "string") throughLibrary = true
      else {
        if (isLayout(id) && !isLayout(own)) break
        if (!throughLibrary && id !== last) owners.unshift({ id, name: nameOf(id, owner), ...itemField(owner) })
        throughLibrary = false
        last = id
      }
    }
    return owners
  }
}

/**
 * Which item of a list an element is, when it comes from an array and not from children written one by one. React freezes
 * the array it makes of written children, and gives a list among other children a fragment whose props are the array.
 */
export function itemOf(fiber: Fiber): number | undefined {
  for (let row: Fiber | null = fiber; row?.return; row = row.return) {
    const props = row.return.memoizedProps as unknown
    if (Array.isArray(props)) return row.index
    const children = (props as { children?: unknown } | null)?.children
    if (Array.isArray(children) && !Object.isFrozen(children)) return row.index
    // A row made of several elements is one item
    if (row.return.tag !== FRAGMENT) return undefined
  }
  return undefined
}

/** The row as a field, left out when there is none. */
const itemField = (fiber: Fiber): { item?: number } => { const item = itemOf(fiber); return item === undefined ? {} : { item } }

/** An element's tag as the source has it, or the component's own name for one from an older build. */
function nameOf(id: ElementId, fiber: Fiber): string {
  const at = place(id).lastIndexOf("#")
  const { type } = fiber
  return window.__SPLAY_TAGS__?.[id.slice(0, at)]?.[Number(place(id).slice(at + 1))] ?? (typeof type === "string" ? type : (type?.displayName ?? type?.name ?? "Component"))
}
