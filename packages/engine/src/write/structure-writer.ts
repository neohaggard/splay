import { join } from "node:path"
import type * as t from "@babel/types"
import type { Edit, ElementRef } from "@splay/protocol"
import { EngineError, refuse } from "../errors.ts"

import { attribute, attributeValue, calleeName, endOf, isFunction, memberName, startOf, unwrap, walk, type Node } from "../source/ast.ts"
import type { TextPatch } from "../source/patch.ts"
import type { SourceFile } from "../source/source-file.ts"
import { allDependencies, readJson } from "../source/json.ts"
import { isFile } from "../source/layout.ts"
import { namesUsed } from "./imports.ts"
import type { Found, Scribe } from "./scribe.ts"
import { contentsOf, sameEntry, sheetOf } from "./style-writer.ts"
import { SyntaxWriter, wrappedEnd, wrappedStart } from "./syntax.ts"

/** Something that holds children in JSX. */
type Holder = t.JSXElement | t.JSXFragment

/** How an element sits in the code around it, which decides what can be done with it. */
type Position =
  /** A child of `holder`. `node` is the whole child, condition included. `through` says what lies between. */
  | { kind: "child"; node: Node; holder: Holder; through: "nothing" | "condition" | "branch" | "list" | "other" }
  /** An item of an array, such as `rows={[<Tile />, <Tile />]}`. */
  | { kind: "item"; list: t.ArrayExpression }
  /** The value of a prop. `direct` when nothing else is involved. */
  | { kind: "prop"; attr: t.JSXAttribute; direct: boolean }
  /** What a component returns, or one item of a list. */
  | { kind: "root"; list: boolean }
  | { kind: "other" }

/** Tags that draw rows from data and can't take children. */
const DATA_LISTS = /^(FlatList|SectionList|VirtualizedList|FlashList|LegendList)$/
/** Components that show what is inside them as it is. */
const WRAPPERS = /(Provider|Boundary|Detector|Fragment|Suspense)$/

/** Moves, copies, removes, wraps and inserts elements as text, keeping imports, styles and indentation right. */
export class StructureWriter {
  private readonly scribe: Scribe

  /** Makes its edits through `scribe`. */
  constructor(scribe: Scribe) {
    this.scribe = scribe
  }

  // ---------- Remove ---------- //

  /** Deletes an element, with the condition it hangs on and whatever only it used. */
  remove(ref: ElementRef): void {
    const found = this.scribe.element(ref.file, ref.index)
    const { source, node, tag } = found
    const position = positionOf(source, node)
    const names = [...namesUsed(source, position.kind === "child" ? position.node : node).keys()]
    const styles = this.stylesIn(source, node)
    switch (position.kind) {
      case "child":
        if (position.through === "list") refuse(`This \`${tag}\` is drawn once for every item of a list.`, "Remove the element around the list, or change the data.")
        this.scribe.edit(ref.file, (_, patch) => {
          if (position.through === "branch" || position.through === "other") patch.replace(wrappedStart(node), wrappedEnd(source, node), "null")
          else cut(source, position.node, position.holder, patch, undefined, this.leaving(source, position.holder))
        })
        break
      case "item":
        this.scribe.edit(ref.file, (write) => write.removeItem(position.list, position.list.elements as Node[], node))
        break
      case "prop":
        this.scribe.edit(ref.file, (write, patch) => {
          const holder = source.enclosingElement(position.attr)
          const needed = holder && this.scribe.model.elements.needs(source, holder, String(position.attr.name.name))
          if (position.direct && !needed) write.removeAttribute(position.attr)
          else patch.replace(startOf(node), endOf(node), "null")
        })
        break
      case "root":
        refuse(position.list ? `This \`${tag}\` is drawn once for every item of a list.` : `This is the outermost element of its component, so removing it would leave nothing.`, position.list ? "Remove the element around the list, or change the data." : "Remove the component where it is used instead.")
        break
      default:
        refuse(`Splay can't tell where this \`${tag}\` ends up on screen.`, "Remove it in code.")
    }
    this.clean(ref.file, names, styles)
  }

  // ---------- Duplicate ---------- //

  /** Adds a copy right after an element. Returns the copy's position. */
  duplicate(ref: ElementRef): ElementRef {
    const { source, node, tag } = this.scribe.element(ref.file, ref.index)
    const position = positionOf(source, node)
    if (position.kind === "item") {
      const copy = this.freshKey(source, node, source.raw(node))
      this.scribe.edit(ref.file, (_, patch) => {
        const ownLine = !source.text.slice(source.lineStart(startOf(node)), startOf(node)).trim()
        patch.insert(endOf(node), ownLine ? `,${source.conventions().eol}${source.indentAt(startOf(node))}${copy}` : `, ${copy}`)
      })
      return this.scribe.ref(ref.file, ref.index + countElements(node))
    }
    if (position.kind !== "child" || position.through === "list") {
      const list = (position.kind === "child" && position.through === "list") || (position.kind === "root" && position.list)
      return refuse(list ? `This \`${tag}\` is drawn once for every item of a list, so a copy would double every row.` : position.kind === "root" ? "This is the outermost element of its component, and a component returns only one." : `Splay can't tell where a copy of this \`${tag}\` would go.`, list ? "Add an item to the data instead." : position.kind === "root" ? "Duplicate the component where it is used instead." : "Copy it in code.")
    }
    if (position.through === "branch" || position.through === "other") return refuse(`This \`${tag}\` is one side of a condition, where only one element fits.`, "Wrap it first, then duplicate it inside.")
    const unit = position.node
    const code = this.freshKey(source, node, source.raw(unit), startOf(unit))
    this.scribe.edit(ref.file, (_, patch) => {
      if (standsAlone(source, unit)) patch.insert(endOf(unit), `${source.conventions().eol}${source.indentAt(startOf(unit))}${code}`)
      else patch.insert(endOf(unit), code)
    })
    // Counted from the start of the unit, whose condition may hold elements too
    const before = source.elements.filter((element) => startOf(element.node) >= startOf(unit) && endOf(element.node) <= endOf(unit)).length
    return this.scribe.ref(ref.file, ref.index + before)
  }

  /** Changes a literal `key` in copied code, since two siblings can't share one. */
  private freshKey(source: SourceFile, element: t.JSXElement, code: string, from = startOf(element)): string {
    const key = attribute(element, "key")
    const value = key && attributeValue(key)
    if (value?.type !== "StringLiteral") return code
    const taken = new Set<string>()
    walk(source.ast.program, (node) => {
      if (node.type === "StringLiteral") taken.add(node.value)
    })
    let next = `${value.value}-2`
    for (let n = 3; taken.has(next); n++) next = `${value.value}-${n}`
    const at = startOf(value) - from + 1
    return code.slice(0, at) + next + code.slice(at + source.raw(value).length - 2)
  }

  // ---------- Wrap ---------- //

  /** Puts a plain View around an element. Returns the wrapper's position. */
  wrap(ref: ElementRef): ElementRef {
    const { source, node, tag } = this.scribe.element(ref.file, ref.index)
    const above = source.enclosingElement(node)
    const inText = above && this.scribe.model.elements.kind(source, above, (source.elements[source.indexOf(above)] as { tag: string }).tag) === "text"
    if (inText) refuse(`This \`${tag}\` is inside text, and text can't hold a View.`, "Wrap the whole text instead.")

    const { elements } = this.scribe.model
    const drawing = above && elements.drawing(source, above)
    if (drawing || (!elements.styleable(source, node, tag) && !WRAPPERS.test(tag))) refuse(`\`${tag}\` can't have a View around it.`, drawing ? "It is part of a drawing. Wrap the whole drawing instead." : "Wrap an element that shows something.")

    // In a list the key belongs on the outermost element
    const key = attribute(node, "key")
    const { eol, indent } = source.conventions()
    const view = this.scribe.import(ref.file, { source: "react-native", imported: "View" })
    if (key) this.scribe.edit(ref.file, (write, _, file) => write.removeAttribute(attribute((file.elements[ref.index] as { node: t.JSXElement }).node, "key") as t.JSXAttribute))
    const now = this.scribe.element(ref.file, ref.index)
    const keyText = key ? ` ${source.raw(key)}` : ""
    this.scribe.edit(ref.file, (_, patch, file) => {
      const start = startOf(now.node)
      const end = endOf(now.node)
      const outer = file.indentAt(start)
      const alone = !file.text.slice(file.lineStart(start), start).trim()
      const base = alone ? outer : `${outer}${file.raw(now.node).includes("\n") ? "" : indent}`
      if (!alone && inlineReturn(file, now.node)) {
        // return <View /> → return (<View>…</View>) on lines of its own
        patch.insert(start, `(${eol}${outer}${indent}<${view}${keyText}>${eol}${outer}${indent}${indent}`)
        shiftLines(file, now.node, `${indent}${indent}`, patch)
        patch.insert(end, `${eol}${outer}${indent}</${view}>${eol}${outer})`)
        return
      }
      patch.insert(start, `<${view}${keyText}>${eol}${base}${indent}`)
      shiftLines(file, now.node, indent, patch)
      patch.insert(end, `${eol}${base}</${view}>`)
    })
    return this.scribe.ref(ref.file, ref.index)
  }

  // ---------- Move ---------- //

  /** Moves an element to a place among the children of another, in the same file or a different one. */
  move(ref: ElementRef, parent: ElementRef, at: number): ElementRef {
    const { source, node, tag } = this.scribe.element(ref.file, ref.index)
    const position = positionOf(source, node)
    if (position.kind === "root") refuse(position.list ? `This \`${tag}\` is drawn once for every item of a list.` : "This is the outermost element of its component.", position.list ? "Move the element around the list instead." : "Move the component where it is used instead.")
    if (position.kind !== "child" || position.through === "branch" || position.through === "other" || position.through === "list") {
      return refuse(position.kind === "child" && position.through === "list" ? `This \`${tag}\` is drawn once for every item of a list.` : position.kind === "child" ? `This \`${tag}\` is one side of a condition, so it can't move on its own.` : `This \`${tag}\` is handed to another component, so its place is decided there.`, "Move the element around it instead.")
    }
    const unit = position.node
    const target = this.scribe.element(parent.file, parent.index)
    if (parent.file === ref.file && startOf(target.node) >= startOf(unit) && endOf(target.node) <= endOf(unit)) refuse("An element can't be moved inside itself.")
    this.checkHolds(target, this.scribe.model.elements.kind(source, node, tag) === "text" ? "text" : "other")

    if (parent.file !== ref.file) return this.moveAcross(ref, source, node, unit, position.holder, target, at)
    this.checkScope(source, unit, target.node)
    if (this.scribe.model.elements.children(target.node).indexOf(node) === at) throw new EngineError("unchanged", "It is already there.")

    // Both halves in one step, addressed in the same text
    const siblings = this.scribe.model.elements.children(target.node).filter((child) => child !== node)
    let mark = { start: -1 }
    this.scribe.edit(ref.file, (_, patch) => {
      mark = place(source, target.node, siblings[at], unitText(source, unit, position.holder), patch, unit)
      cut(source, unit, position.holder, patch, target.node, this.leaving(source, position.holder))
    })
    return this.scribe.ref(ref.file, this.landed(ref.file, mark.start, elementsBefore(source, unit, node)))
  }

  /** Moves code to another file, taking along the imports and styles it needs. */
  private moveAcross(ref: ElementRef, source: SourceFile, node: t.JSXElement, unit: Node, holder: Holder, target: Found, at: number): ElementRef {
    const { workspace } = this.scribe.model
    const file = target.source.file
    const sheet = sheetOf(source)
    const styles = this.stylesIn(source, unit)
    const names = namesUsed(source, unit)

    // Everything the code reads has to exist on the other side
    const wanted: { source: string; imported: string; local: string }[] = []
    const need = (name: string, used: Node): void => {
      const bound = source.lookup(name, used)
      if (!bound || (sheet && name === sheet.name)) return
      if (declaredInside(bound, unit)) return
      if (bound.kind === "import") {
        const own = workspace.resolver.resolve(source.file, bound.source)
        wanted.push({ source: own && bound.source.startsWith(".") ? workspace.resolver.specifier(file, own) : bound.source, imported: bound.imported, local: name })
      } else if (source.isTopLevel(bound) && source.exports().get(name)?.kind === "local") wanted.push({ source: workspace.resolver.specifier(file, source.file), imported: name, local: name })
      else refuse(`This element uses \`${name}\`, which only exists in ${source.file}.`, "Move it within the same component, or turn it into a component of its own first.")
    }
    for (const [name, used] of names) need(name, used)
    if (sheet && names.has(sheet.name)) {
      if (!styles) refuse(`This element picks its style from \`${sheet.name}\` while the app runs, so its styles can't be moved with it.`)
      for (const style of styles ?? []) {
        const entry = SyntaxWriter.property(sheet.object, style)
        if (entry) for (const [name, used] of namesUsed(source, entry.value)) need(name, used)
      }
    }

    // Styles first, so the code can be written with their new names
    let code = unitText(source, unit, holder)
    if (sheet && styles?.length) code = this.copyStyles(source, sheet, styles, file, code)
    for (const request of wanted) {
      const local = this.scribe.import(file, request)
      if (local !== request.local) refuse(`\`${request.local}\` already means something else in ${file}.`, "Rename one of them in code first.")
    }

    // In, then out
    const now = this.scribe.element(file, target.index)
    const siblings = this.scribe.model.elements.children(now.node)
    let mark = { start: -1 }
    this.scribe.edit(file, (_, patch) => {
      mark = place(now.source, now.node, siblings[at], code, patch, null)
    })
    const result = this.landed(file, mark.start, elementsBefore(source, unit, node))
    this.remove(ref)
    return this.scribe.ref(file, result)
  }

  /** Copies style entries into another file's sheet, making one if needed. Returns the code using their names there. */
  private copyStyles(source: SourceFile, sheet: { name: string; object: t.ObjectExpression }, styles: string[], file: string, code: string): string {
    const target = this.scribe.model.workspace.require(file)
    const { eol, semicolons, indent } = target.conventions()
    if (!sheetOf(target)) {
      if (target.topLevel().has("styles")) refuse(`\`styles\` already means something else in ${file}.`)
      this.scribe.replace(file, `${target.text.trimEnd()}${eol}${eol}const styles = StyleSheet.create({})${semicolons ? ";" : ""}${eol}`)
      this.scribe.import(file, { source: "react-native", imported: "StyleSheet" })
    }
    const renamed = new Map<string, string>()
    for (const style of styles) {
      const entry = SyntaxWriter.property(sheet.object, style)
      if (!entry) continue
      const text = source.raw(entry.value)
      const now = this.scribe.model.workspace.require(file)
      const into = sheetOf(now) as { name: string; object: t.ObjectExpression }
      const same = SyntaxWriter.property(into.object, style)
      if (same && squash(now.raw(same.value)) === squash(text)) continue
      const equal = sameEntry(now, into.object, contentsOf(source, entry.value))
      if (equal) {
        renamed.set(style, equal)
        continue
      }
      let name = style
      for (let n = 2; SyntaxWriter.property(into.object, name); n++) name = `${style}${n}`
      renamed.set(style, name)
      const inside = into.object.properties.length ? now.indentAt(startOf(into.object.properties.at(-1) as Node)) : indent
      const value = reindent(text, source.indentAt(startOf(entry)), inside, new Set()).replace(/\r?\n/g, eol)
      this.scribe.edit(file, (write, patch) => {
        if (into.object.properties.length) write.addProperties(into.object, [[name, value]])
        else patch.replace(startOf(into.object), endOf(into.object), `{${eol}${inside}${SyntaxWriter.key(now, name)}: ${value},${eol}}`)
      })
    }

    // styles.card → styles.card2, and the sheet's own name when it differs
    const local = (sheetOf(this.scribe.model.workspace.require(file)) as { name: string }).name
    if (local === sheet.name && [...renamed].every(([from, to]) => from === to)) return code
    return code.replace(new RegExp(`\\b${sheet.name}\\.(\\w+)`, "g"), (whole, name: string) => (styles.includes(name) ? `${local}.${renamed.get(name) ?? name}` : whole))
  }

  /** Makes sure code that moves within a file still sees the same names. */
  private checkScope(source: SourceFile, unit: Node, target: Node): void {
    for (const [name, used] of namesUsed(source, unit)) {
      const bound = source.lookup(name, used)
      if (!bound || declaredInside(bound, unit)) continue
      if (source.lookup(name, target) !== bound) refuse(`This element uses \`${name}\`, which doesn't exist where it would go.`, "Move it within the same component or list row.")
    }
  }

  // ---------- Insert ---------- //

  /** Adds a new element among the children of another. */
  insert(parent: ElementRef, at: number, what: (Edit & { type: "insert" })["what"]): ElementRef {
    const target = this.scribe.element(parent.file, parent.index)
    this.checkHolds(target, what === "text" ? "text" : "other")
    const code = this.starter(parent.file, target, what)
    const now = this.scribe.element(parent.file, parent.index)
    const siblings = this.scribe.model.elements.children(now.node)
    let mark = { start: -1 }
    this.scribe.edit(parent.file, (_, patch) => {
      mark = place(now.source, now.node, siblings[at], code, patch, null)
    })
    return this.scribe.ref(parent.file, this.landed(parent.file, mark.start, 0))
  }

  /** Starting code for a new element: the project's own parts where it has them, plain React Native otherwise. */
  private starter(file: string, target: Found, what: (Edit & { type: "insert" })["what"]): string {
    const { workspace } = this.scribe.model
    const source = workspace.require(file)
    const { indent } = source.conventions()
    const classes = this.scribe.model.classes !== null && (attribute(target.node, "className") !== undefined || source.elements.filter(({ node }) => attribute(node, "className")).length > 0)
    const styled = (style: string, names: string): string => (classes ? `className=${source.conventions().jsxQuote}${names}${source.conventions().jsxQuote}` : `style={{ ${style} }}`)
    const quote = source.conventions().quote
    if (what === "text") return `<${this.textTag(file)}>New text</${this.textTag(file)}>`
    if (what === "view") {
      const view = this.scribe.import(file, { source: "react-native", imported: "View" })
      return `<${view} ${styled(`height: 80, borderRadius: 12, backgroundColor: ${quote}#8E8E9333${quote}`, "h-20 rounded-[12px] bg-[#8E8E9333]")} />`
    }
    if (what === "image") {
      const image = this.scribe.import(file, { source: "expo-image" in allDependencies(workspace.layout.pkg) ? "expo-image" : "react-native", imported: "Image" })
      // A picture that is already in the project, so nothing is fetched
      const picture = this.projectPicture()
      const path = picture ? workspace.resolver.specifier(file, picture) : null
      const from = path ? `require(${quote}${path}${quote})` : `{ uri: ${quote}data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E${quote} }`
      return `<${image} source={${from}} style={{ width: 120, height: 120 }} />`
    }
    const own = this.ownButton(file)
    if (own) return own
    const pressable = this.scribe.import(file, { source: "react-native", imported: "Pressable" })
    const text = this.textTag(file)
    return [
      `<${pressable} accessibilityRole=${source.conventions().jsxQuote}button${source.conventions().jsxQuote} ${styled(`alignItems: ${quote}center${quote}, paddingHorizontal: 20, paddingVertical: 14, borderRadius: 12, backgroundColor: ${quote}#111111${quote}`, "items-center px-5 py-3.5 rounded-[12px] bg-[#111111]")}>`,
      `${indent}<${text} ${styled(`color: ${quote}#FFFFFF${quote}, fontWeight: ${quote}600${quote}`, "text-[#FFFFFF] font-semibold")}>Button</${text}>`,
      `</${pressable}>`,
    ].join("\n")
  }

  /** The text component this file already uses, or React Native's. */
  private textTag(file: string): string {
    const source = this.scribe.model.workspace.require(file)
    const used = source.elements.find(({ node, tag }) => tag === "Text" && source.lookup("Text", node)?.kind === "import")
    if (used) return "Text"
    return this.scribe.import(file, { source: "react-native", imported: "Text" })
  }

  /** The project's own button with a label, when it can be used knowing only that. */
  private ownButton(file: string): string | null {
    const { workspace, evaluator } = this.scribe.model
    for (const other of workspace.scripts()) {
      if (!/(^|\/)button\.[jt]sx$/i.test(other)) continue
      const place = evaluator.exportPlace(other, "Button") ?? evaluator.exportPlace(other, "default")
      if (!place || !isFunction(place.node) || place.file.file !== other) continue
      const required = requiredProps(place.file, place.node)
      const label = required?.find((name) => /^(label|title|text)$/.test(name))
      if (!required || !label || required.some((name) => name !== label && name !== "onPress")) continue
      const named = place.file.exports().has("Button")
      const local = this.scribe.import(file, { source: workspace.resolver.specifier(file, other), imported: named ? "Button" : "default", local: "Button" })
      const { jsxQuote } = workspace.require(file).conventions()
      return `<${local} ${label}=${jsxQuote}Button${jsxQuote}${required.includes("onPress") ? " onPress={() => {}}" : ""} />`
    }
    return null
  }

  /** The app's icon or another picture it ships. */
  private projectPicture(): string | null {
    const { app } = this.scribe.model.workspace.layout
    const config = readJson<{ expo?: { icon?: unknown } }>(join(app, "app.json"))
    const candidates = [config?.expo?.icon, "assets/icon.png", "assets/images/icon.png", "src/assets/icon.png"]
    for (const candidate of candidates) if (typeof candidate === "string" && isFile(join(app, candidate))) return candidate.replace(/^\.\//, "")
    return null
  }

  // ---------- Shared steps ---------- //

  /** What to leave in an element that is about to be empty: nothing, or `{null}` when its component insists on children. */
  private leaving(source: SourceFile, holder: Holder): string {
    return holder.type === "JSXElement" && this.scribe.model.elements.needs(source, holder, "children") ? "{null}" : ""
  }

  /** Refuses parents that can't show a new child. */
  private checkHolds(target: Found, child: "text" | "other"): void {
    const { source, node, tag } = target
    const { elements } = this.scribe.model
    const kind = elements.kind(source, node, tag)
    if (!elements.styleable(source, node, tag) && !WRAPPERS.test(tag)) refuse(`\`${tag}\` doesn't hold ordinary elements.`, "Put it inside a screen instead.")
    if (elements.drawing(source, node)) refuse(`\`${tag}\` is part of a drawing, which only holds shapes.`, "Put it next to the drawing instead.")
    if (kind === "text" && child !== "text") refuse(`\`${tag}\` holds text, so only text can go inside it.`, "Put it next to the text instead.")
    if (kind === "image" || kind === "input") refuse(`\`${tag}\` can't have anything inside it.`, "Put it next to it instead.")
    if (DATA_LISTS.test(tag.split(".").at(-1) as string)) refuse(`\`${tag}\` draws its rows from data.`, "Edit the row it draws, or put the element beside the list.")
    const inner = node.children.filter((candidate) => candidate.type === "JSXExpressionContainer")
    if (inner.some((container) => isFunction(unwrap(container.expression as Node)))) refuse(`What is inside \`${tag}\` is decided by a function.`, "Edit it in code.")
    const component = elements.component(source, node, tag)
    if (component?.node && !elements.accepts(component, "children")) refuse(`\`${tag}\` doesn't show anything placed inside it.`, `Edit \`${tag}\` itself, or put the element next to it.`)
    if (kind === "other" && /^[A-Z]/.test(tag) && node.openingElement.selfClosing && !tag.includes(".")) refuse(`Splay can't tell whether \`${tag}\` shows anything placed inside it.`, "Put the element next to it instead.")
  }

  /** The styles an element takes from the file's sheet. Null when some are chosen while the app runs. */
  private stylesIn(source: SourceFile, node: Node): string[] | null {
    const sheet = sheetOf(source)
    const names = new Set<string>()
    let known = true
    if (sheet) walk(node, (inner) => {
      if (inner.type !== "Identifier" || inner.name !== sheet.name || !source.isReference(inner)) return
      const above = source.parent(inner)
      const name = above && above.type === "MemberExpression" && above.object === inner ? memberName(above) : null
      if (name) names.add(name)
      else known = false
    })
    return known ? [...names] : null
  }

  /** Removes imports and styles that an edit left without a use. */
  private clean(file: string, names: string[], styles: string[] | null): void {
    const all = new Set(names)
    for (const style of styles ?? []) {
      const source = this.scribe.model.workspace.require(file)
      const sheet = sheetOf(source)
      const entry = sheet && SyntaxWriter.property(sheet.object, style)
      if (!sheet || !entry || source.exports().has(sheet.name)) continue
      // Only when every other use of the sheet names its style
      const uses = source.references(sheet.name).map((node) => source.parent(node)).map((above) => (above?.type === "MemberExpression" ? memberName(above) : null))
      if (uses.includes(null) || uses.includes(style)) continue
      for (const name of namesUsed(source, entry.value).keys()) all.add(name)
      this.scribe.edit(file, (write) => write.removeItem(sheet.object, sheet.object.properties, entry))
    }
    this.scribe.prune(file, all)
  }

  /** The index of an element that was just put in: the first one from an offset on, after `skip` others that came with it. */
  private landed(file: string, start: number, skip: number): number {
    const first = this.scribe.model.workspace.require(file).elements.find(({ node }) => startOf(node) >= start)
    if (!first) throw new EngineError("refused", "Splay lost track of the element.", "Try again.")
    return first.index + skip
  }
}

// ---------- Positions ---------- //

/** Works out how an element sits in the code around it. */
export function positionOf(source: SourceFile, element: t.JSXElement): Position {
  let through: "nothing" | "condition" | "branch" | "list" | "other" = "nothing"
  let below: Node = element
  for (const above of source.ancestors(element)) {
    switch (above.type) {
      case "JSXElement":
      case "JSXFragment":
        return { kind: "child", node: below, holder: above, through }
      case "JSXExpressionContainer": {
        const outer = source.parent(above)
        if (outer?.type === "JSXAttribute") return { kind: "prop", attr: outer, direct: through === "nothing" }
        below = above
        continue
      }
      case "LogicalExpression":
        through = through === "nothing" || through === "condition" ? (above.operator === "&&" && above.right === below ? "condition" : "other") : through
        break
      case "ConditionalExpression": {
        // `open ? <Menu /> : null` is a plain condition
        const other = above.consequent === below ? above.alternate : above.consequent
        const nothing = other.type === "NullLiteral" || (other.type === "Identifier" && other.name === "undefined")
        if (through === "nothing" || through === "condition") through = nothing ? "condition" : "branch"
        break
      }
      case "ArrayExpression":
        return { kind: "item", list: above }
      case "ReturnStatement":
      case "ArrowFunctionExpression":
      case "FunctionExpression":
      case "BlockStatement":
      case "IfStatement": {
        if (!isFunction(above)) break
        const call = source.parent(above)
        if (call?.type === "CallExpression" && /^(map|flatMap|from)$/.test(calleeName(call) ?? "")) {
          through = "list"
          break
        }
        return { kind: "root", list: call?.type === "JSXExpressionContainer" }
      }
      case "FunctionDeclaration":
      case "ObjectMethod":
      case "ClassMethod":
        return { kind: "root", list: false }
      case "CallExpression":
      case "TSAsExpression":
      case "TSNonNullExpression":
        break
      default:
        return { kind: "other" }
    }
    below = above
  }
  return { kind: "other" }
}

/** How many elements a subtree has, itself included. */
function countElements(node: Node): number {
  let count = 0
  walk(node, (inner) => {
    if (inner.type === "JSXElement") count++
  })
  return count
}

/** How many elements of a unit come before one of them, such as those in the condition it hangs on. */
function elementsBefore(source: SourceFile, unit: Node, node: t.JSXElement): number {
  return source.elements.filter((element) => startOf(element.node) >= startOf(unit) && startOf(element.node) < startOf(node)).length
}

/** True when a name is declared inside a piece of code, such as the parameter of a callback in it. */
function declaredInside(bound: NonNullable<ReturnType<SourceFile["lookup"]>>, unit: Node): boolean {
  const at = bound.kind === "param" ? bound.fn : bound.node
  return startOf(at) >= startOf(unit) && endOf(at) <= endOf(unit)
}

// ---------- Text surgery ---------- //

/** True when nothing else shares the lines a node is on. */
function standsAlone(source: SourceFile, node: Node): boolean {
  return !source.text.slice(source.lineStart(startOf(node)), startOf(node)).trim() && !source.text.slice(endOf(node), source.lineEnd(endOf(node))).trim()
}

/** Children that show something: not blank text, not comments. */
function shown(holder: Holder): Node[] {
  return holder.children.filter((child) => !(child.type === "JSXText" && !child.value.trim()) && !(child.type === "JSXExpressionContainer" && child.expression.type === "JSXEmptyExpression"))
}

/** Where a node starts, counting a comment on the line above that is only about it. */
function commentedStart(source: SourceFile, node: Node, holder: Holder): number {
  const index = holder.children.indexOf(node as t.JSXElement)
  const gap = holder.children[index - 1]
  const comment = holder.children[index - 2]
  if (gap?.type !== "JSXText" || gap.value.trim() || (gap.value.match(/\n/g) ?? []).length !== 1) return startOf(node)
  if (comment?.type !== "JSXExpressionContainer" || comment.expression.type !== "JSXEmptyExpression" || !standsAlone(source, comment)) return startOf(node)
  // Followed directly by more siblings, the comment may be about all of them
  const after = holder.children[index + 1]
  const next = holder.children[index + 2]
  const last = !next || (after?.type === "JSXText" && (after.value.match(/\n/g) ?? []).length > 1) || (next.type === "JSXExpressionContainer" && next.expression.type === "JSXEmptyExpression")
  return last ? startOf(comment) : startOf(node)
}

/** Takes a child out of its parent, with its lines, its own comment, and a blank line that would be left doubled. */
function cut(source: SourceFile, unit: Node, holder: Holder, patch: TextPatch, keep?: Node, instead = ""): void {
  const { text } = source
  const others = shown(holder).filter((child) => child !== unit)
  const open = holder.type === "JSXElement" ? endOf(holder.openingElement) : endOf(holder.openingFragment)
  const close = holder.type === "JSXElement" && holder.closingElement ? startOf(holder.closingElement) : holder.type === "JSXFragment" ? startOf(holder.closingFragment) : open
  const comments = holder.children.some((child) => child.type === "JSXExpressionContainer" && child.expression.type === "JSXEmptyExpression")
  if (!others.length && !comments && holder !== keep) {
    // Nothing left: <View></View>
    patch.replace(open, close, instead)
    return
  }
  if (!standsAlone(source, unit)) {
    // Within a line, leave one space where there were two
    const spaced = text[startOf(unit) - 1] === " " && text[endOf(unit)] === " "
    // At the end of its line, the space before it would be left hanging
    let from = startOf(unit)
    if (/^[ \t]*\r?$/.test(text.slice(endOf(unit), source.lineEnd(endOf(unit))).replace(/\n$/, ""))) while (/[ \t]/.test(text[from - 1] ?? "")) from--
    patch.remove(from, endOf(unit) + (spaced ? 1 : 0))
    return
  }
  let from = source.lineStart(commentedStart(source, unit, holder))
  const to = source.lineEnd(endOf(unit))
  const above = from > 0 ? source.lineStart(from - 1) : from
  const blankAbove = from > 0 && !text.slice(above, from).trim()
  const next = text.slice(to, source.lineEnd(to))
  if (blankAbove && (!next.trim() || /^\s*<\//.test(next))) from = above
  // The first child leaves no gap under the opening tag either
  const gap = !blankAbove && others.length > 0 && startOf(others[0] as Node) > startOf(unit) && to < text.length && !next.trim()
  // The comment that went with it was the only other thing there
  if (!others.length && holder !== keep && !(text.slice(open, from) + text.slice(to, close)).trim()) patch.replace(open, close, instead)
  else patch.remove(from, gap ? source.lineEnd(to) : to)
}

/**
 * Puts code among the children of an element: before `before`, or last. Follows the layout that is there,
 * on lines of its own or within the line. `leaving` is a child that is being moved away in the same step.
 */
function place(source: SourceFile, parent: t.JSXElement, before: t.JSXElement | undefined, code: string, patch: TextPatch, leaving: Node | null): { start: number } {
  const { eol, indent } = source.conventions()
  const opening = parent.openingElement
  const outer = source.indentAt(startOf(parent))
  const block = (inside: string): string => reindent(code, "", inside, new Set()).replace(/\r?\n/g, eol)
  const gap = airy(source, parent) ? eol : ""

  // <View /> opens up
  if (opening.selfClosing) {
    const slash = source.text.lastIndexOf("/", endOf(opening) - 1)
    let from = slash
    while (/[ \t]/.test(source.text[from - 1] ?? "")) from--
    const closing = source.indentAt(endOf(opening))
    patch.replace(from, endOf(opening), ">")
    const mark = patch.track(endOf(opening), `${eol}${closing}${indent}${block(`${closing}${indent}`)}`)
    patch.insert(endOf(opening), `${eol}${closing}</${source.raw(opening.name)}>`)
    return mark
  }
  const children = shown(parent).filter((child) => child !== leaving)

  if (before) {
    const position = positionOf(source, before)
    const unit = position.kind === "child" ? position.node : before
    const holder = position.kind === "child" ? position.holder : parent
    if (standsAlone(source, unit) || !source.text.slice(source.lineStart(startOf(unit)), startOf(unit)).trim()) {
      const at = source.lineStart(commentedStart(source, unit, holder))
      const inside = source.indentAt(startOf(unit))
      return patch.track(at, `${inside}${block(inside)}${eol}${gap}`)
    }
    return patch.track(startOf(unit), code.includes("\n") ? block(source.indentAt(startOf(unit))) : code)
  }

  // Last, after whatever is there
  const last = children.at(-1)
  const close = startOf(parent.closingElement as Node)
  if (!last) {
    const open = endOf(opening)
    const inside = `${outer}${indent}`
    // With a comment inside, or a child leaving, only the end is touched
    if (source.text.slice(open, close).trim()) {
      const lineBreak = !source.text.slice(source.lineStart(close), close).trim()
      return lineBreak ? patch.track(source.lineStart(close), `${inside}${block(inside)}${eol}`) : patch.track(close, `${eol}${inside}${block(inside)}${eol}${outer}`)
    }
    patch.remove(open, close)
    return patch.track(close, `${eol}${inside}${block(inside)}${eol}${outer}`)
  }
  const end = last.type === "JSXText" ? startOf(last) + (source.text.slice(startOf(last), endOf(last)).trimEnd().length) : endOf(last)
  const startsLine = last.type === "JSXText" ? source.text.slice(startOf(last), endOf(last)).trimStart() !== source.text.slice(startOf(last), endOf(last)) && /^\s*\n/.test(source.text.slice(startOf(last), endOf(last))) : !source.text.slice(source.lineStart(startOf(last)), startOf(last)).trim()
  if (!startsLine) return patch.track(end, code.includes("\n") ? block(source.indentAt(startOf(last))) : code)
  const inside = last.type === "JSXText" ? `${outer}${indent}` : source.indentAt(startOf(last))
  // A note behind the last child stays on its line
  const lineEnd = source.text.slice(end, source.lineEnd(end)).trim().startsWith("{/*") ? source.lineEnd(end) - eol.length : end
  return patch.track(lineEnd, `${eol}${gap}${inside}${block(inside)}`)
}

/** Whether someone keeps an empty line between all the children of an element. */
function airy(source: SourceFile, parent: t.JSXElement): boolean {
  const children = shown(parent)
  return children.length > 1 && children.slice(1).every((child, index) => /\n[ \t]*\r?\n/.test(source.text.slice(endOf(children[index] as Node), startOf(child))))
}

/** A child's code with the comment that belongs to it, its own indentation taken off so it can be put anywhere. */
function unitText(source: SourceFile, unit: Node, holder: Holder): string {
  const from = standsAlone(source, unit) ? commentedStart(source, unit, holder) : startOf(unit)
  const above = source.position(startOf(unit)).line - source.position(from).line
  const fixed = new Set([...templateLines(source, unit)].map((line) => line + above))
  return reindent(source.text.slice(from, endOf(unit)), source.indentAt(startOf(unit)), "", fixed).replace(/\r\n/g, "\n")
}

/** Changes the indentation of every line but the first. Lines inside template strings are content, so they stay. */
function reindent(code: string, from: string, to: string, fixed: Set<number>): string {
  return code.split("\n").map((line, index) => (index === 0 || fixed.has(index) || !line.trim() ? line : line.startsWith(from) ? to + line.slice(from.length) : to + line.trimStart())).join("\n")
}

/** Line numbers, counted from a node's first line, that begin inside a template string. */
function templateLines(source: SourceFile, node: Node): Set<number> {
  const fixed = new Set<number>()
  const first = source.position(startOf(node)).line
  walk(node, (inner) => {
    if (inner.type !== "TemplateElement") return
    for (let line = source.position(startOf(inner)).line + 1; line <= source.position(endOf(inner)).line; line++) fixed.add(line - first)
  })
  return fixed
}

/** Indents every line of a node but the first. */
function shiftLines(source: SourceFile, node: Node, by: string, patch: TextPatch): void {
  const fixed = templateLines(source, node)
  let line = 0
  for (let at = source.lineEnd(startOf(node)); at < endOf(node); at = source.lineEnd(at)) {
    line++
    if (!fixed.has(line) && source.text.slice(at, source.lineEnd(at)).trim()) patch.insert(at, by)
  }
}

/** True for `return <View />` and `=> <View />` without parentheses, which need them once they span lines. */
function inlineReturn(source: SourceFile, node: t.JSXElement): boolean {
  const above = source.parent(node)
  const bare = !(node.extra as { parenthesized?: boolean } | undefined)?.parenthesized
  return bare && (above?.type === "ReturnStatement" || above?.type === "ArrowFunctionExpression" || above?.type === "ConditionalExpression" || above?.type === "LogicalExpression" || above?.type === "VariableDeclarator")
}

/** Code without its spacing, for comparing. */
function squash(code: string): string {
  return code.replace(/[\s,;]+/g, "")
}

/** The props a component can't do without, from its TypeScript type. Null when they can't be told. */
function requiredProps(source: SourceFile, fn: Node): string[] | null {
  if (!isFunction(fn)) return null
  const param = fn.params[0]
  const annotation = param && "typeAnnotation" in param && param.typeAnnotation?.type === "TSTypeAnnotation" ? param.typeAnnotation.typeAnnotation : null
  const read = (type: Node | null | undefined): string[] | null => {
    if (!type) return null
    if (type.type === "TSTypeLiteral") return required(type.members)
    if (type.type === "TSTypeReference" && type.typeName.type === "Identifier") {
      const bound = source.topLevel().get(type.typeName.name)
      if (bound?.kind !== "other") return null
      if (bound.node.type === "TSInterfaceDeclaration") return required(bound.node.body.body)
      return bound.node.type === "TSTypeAliasDeclaration" ? read(bound.node.typeAnnotation) : null
    }
    if (type.type === "TSIntersectionType") return type.types.flatMap((part) => read(part) ?? [])
    return null
  }
  const required = (members: Node[]): string[] => members.flatMap((member) => (member.type === "TSPropertySignature" && !member.optional && member.key.type === "Identifier" ? [member.key.name] : []))
  return read(annotation)
}
