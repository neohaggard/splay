import type * as t from "@babel/types"
import type { Edit, ElementRef, StyleValue, Through, Token } from "@splay/protocol"
import { EngineError, refuse } from "../errors.ts"
import { sameColor } from "../read/color.ts"
import { plainValue } from "../read/elements.ts"
import { attributeOf } from "../read/origins.ts"
import { longhandsOf, propWords, tokenGroupFor } from "../read/props.ts"
import { classWords, type ElementStyle, type Layer, type StyleDecl } from "../read/styles.ts"
import type { TokenDef } from "../read/tokens.ts"
import type { Source } from "../read/tracer.ts"
import { short } from "../read/evaluator.ts"
import { attribute, attributeValue, calleeName, endOf, isFunction, keyName, memberName, startOf, unwrap, walk, type Node } from "../source/ast.ts"
import type { SourceFile } from "../source/source-file.ts"
import type { Found, Scribe } from "./scribe.ts"
import { SyntaxWriter, wrappedEnd, wrappedStart } from "./syntax.ts"
import { TokenWriter } from "./token-writer.ts"

/** What a property should become: a value, a token, or null to remove it. */
type Wanted = { value: string | number; token?: TokenDef } | null

/** One finished style change, for the summary. */
export interface StyleOutcome { prop: string; from: string | null; to: string | null; sheet?: string; everywhere: number }

/** A request to change one element's styles. */
export type StyleEdit = Extract<Edit, { type: "style" }>

/** The result of a style edit. */
export interface StyleResult { outcomes: StyleOutcome[]; offers: { prop: string; token: string }[] }

/** Changes styles where they are written, or beside it for one element, in the way each file already works. */
export class StyleWriter {
  private readonly scribe: Scribe
  private readonly tokenWriter: TokenWriter
  /** The edits being made as one, while there are several. */
  private together: StyleEdit[] = []
  /** The entry the current edit added to a style sheet. */
  private fresh: string | null = null

  /** Makes its edits through `scribe`. */
  constructor(scribe: Scribe) {
    this.scribe = scribe
    this.tokenWriter = new TokenWriter(scribe)
  }

  /**
   * Applies changes to several elements that were edited together, one after another. Where everything that shares a style
   * is among them and gets the same value, the shared style itself changes instead of each being overridden.
   */
  applyAll(edits: StyleEdit[]): { results: StyleResult[]; changed: number } {
    const already = edits.map((edit) => this.stands(edit))
    this.together = edits
    try {
      const results = edits.map((edit) => {
        try {
          return this.apply(edit.ref, edit.changes, edit.scope, edit.when, edit.through)
        } catch (error) {
          throw this.naming(edit.ref, error)
        }
      })
      // Two elements can lead to one place, such as a row's data. The later value may not undo the earlier
      for (const edit of edits) if (!this.stands(edit)) throw this.naming(edit.ref, new EngineError("refused", "it is styled in the same place in the code as another element you picked, so the two can't have different values.", "Give them the same value, or change them one at a time."))
      return { results, changed: already.filter((held) => !held).length }
    } finally {
      this.together = []
    }
  }

  /** Whether an element already looks the way an edit asks for. */
  private stands({ ref, changes, when, through }: StyleEdit): boolean {
    return Object.entries(changes).every(([prop, change]) => {
      const wanted = this.wanted(prop, change)
      if (wanted) return this.shows(ref, prop, wanted, when, through)
      return !this.read(ref, through).decls.some((decl) => decl.prop === prop && decl.when === when)
    })
  }

  /** Puts the element's name and place in front of what went wrong with it. */
  private naming(ref: ElementRef, error: unknown): unknown {
    if (!(error instanceof EngineError)) return error
    const { source, node, tag } = this.scribe.element(ref.file, ref.index)
    return new EngineError(error.code, `\`${tag}\` on line ${source.position(startOf(node)).line + 1} of ${ref.file}: ${error.message}`, error.hint)
  }

  /** Whether every element sharing a style is being given the same value for it right now. */
  private allTogether(decl: StyleDecl, change: StyleValue | { token: string }): boolean {
    const users = this.scribe.model.usage.ofDeclaration(decl.key)
    if (!this.together.length || users.length < 2 || decl.source || decl.site.kind === "fixed" || this.inTheme(decl.layer)) return false
    return users.every((user) => this.together.some((edit) => edit.ref.file === user.ref.file && edit.ref.index === user.ref.index && edit.when === decl.when && JSON.stringify(edit.changes[decl.prop]) === JSON.stringify(change)))
  }

  /** Applies a set of changes to one element. Each is checked by reading the result back. */
  apply(ref: ElementRef, changes: Record<string, StyleValue | { token: string }>, asked: "one" | "shared", when?: string, through?: Through): StyleResult {
    const result: StyleResult = { outcomes: [], offers: [] }
    this.fresh = null
    for (const [prop, change] of Object.entries(changes)) {
      const wanted = this.wanted(prop, change)
      const before = this.pick(this.read(ref, through), prop, when)
      const scope = before && this.allTogether(before, change) ? "shared" : asked
      if (before?.owner) {
        // Passed in as a whole style: it belongs to the element that draws this component
        const { ref: above, through: chain } = before.owner
        const { outcomes, offers } = this.apply({ file: above.file, index: above.index }, { [prop]: change }, scope, before.when, chain)
        result.outcomes.push(...outcomes)
        result.offers.push(...offers)
        continue
      }
      const everywhere = before && scope === "shared" ? (before.from?.uses ?? this.scribe.model.usage.ofDeclaration(before.key).length) : 1
      if (wanted === null) {
        // Clearing what isn't there is part of many edits: "fit what's inside" clears a width, set or not
        if (!before) continue
        this.remove(ref, before, scope)
      } else {
        if (before && this.holds(before, wanted)) continue
        if (before) this.change(ref, before, wanted, scope)
        else this.add(ref, prop, wanted, scope, when)
        this.confirm(ref, prop, wanted, when, through)
      }
      result.outcomes.push({ prop, from: before ? describe(before) : null, to: wanted ? (wanted.token?.name ?? String(wanted.value)) : null, everywhere, ...(before?.layer.sheet ?? before?.via ? { sheet: (before?.layer.sheet ?? before?.via) as string } : {}) })

      // The number that was typed is a token's value: say so, without deciding for them
      const after = wanted && !wanted.token ? this.pick(this.read(ref, through), prop, when) : undefined
      if (wanted && after && !after.token && after.origin !== "class") for (const token of this.tokensWorth(prop, wanted.value)) result.offers.push({ prop, token: token.name })
    }
    // Only now is the new entry complete, and can it turn out to be one the file already had
    if (this.fresh) this.reuse(ref, this.fresh)
    return result
  }

  /** Whether an element does something with a `style` or `className`. */
  takesStyle(ref: ElementRef): boolean {
    const found = this.scribe.element(ref.file, ref.index)
    return this.scribe.model.elements.styleable(found.source, found.node, found.tag) && (this.accepts(found, "style") || this.accepts(found, "className"))
  }

  /** Takes a style away from one element, or sets a value that does nothing where other elements need the style. */
  clear(ref: ElementRef, prop: string, neutral: StyleValue): void {
    const decl = this.pick(this.read(ref), prop, undefined)
    const canGo = decl && (decl.site.kind === "class" || (decl.site.kind === "property" && decl.site.property)) && !decl.source && (!decl.layer.sheet || this.scribe.model.usage.ofDeclaration(decl.key).length <= 1)
    this.apply(ref, { [prop]: canGo ? null : neutral }, "one")
  }

  // ---------- Understanding the request ---------- //

  /** Checks a requested value and finds the token it names. */
  private wanted(prop: string, change: StyleValue | { token: string }): Wanted {
    if (change === null) return null
    if (typeof change === "object") {
      const token = this.scribe.model.tokens.named(change.token)
      if (!token || token.value === null) throw new EngineError("missing", `There is no token called \`${change.token}\`.`, "It may have been renamed. Reopen the token list.")
      return { value: token.value, token }
    }
    if (typeof change === "number" && !Number.isFinite(change)) refuse(`${propWords(prop)} needs a real number.`)
    if (!/^[A-Za-z][A-Za-z0-9]*$/.test(prop)) refuse(`\`${prop}\` isn't a style property.`)
    return { value: change }
  }

  /** How an element is styled right now. */
  private read(ref: ElementRef, through?: Through): ElementStyle {
    const { source, node } = this.scribe.element(ref.file, ref.index)
    return this.scribe.model.origins.styles(this.scribe.model.styles, source, node, through)
  }

  /** The declaration an edit means: the one for a condition, or the one that always applies. */
  private pick(style: ElementStyle, prop: string, when: string | undefined): StyleDecl | undefined {
    const candidates = style.decls.filter((decl) => decl.prop === prop)
    if (when !== undefined) {
      const found = candidates.find((decl) => decl.when === when)
      if (!found) throw new EngineError("stale", `${sentence(propWords(prop))} isn't set for \`${short(when)}\` any more.`, "The file changed. Select the element again.")
      return found
    }
    const always = candidates.find((decl) => !decl.when)
    if (always || candidates.length === 0) return always
    // Variants such as `dark:` leave the plain value free to be set
    if (candidates.every((decl) => decl.site.kind === "class" && decl.when === decl.site.parsed.variants)) return undefined
    if (candidates.length === 1) return candidates[0]
    return refuse(`${sentence(propWords(prop))} depends on a condition here: ${candidates.slice(0, 3).map((decl) => `\`${short(decl.when ?? "", 32)}\``).join(", ")}${candidates.length > 3 ? " and more" : ""}.`, "Choose which one to change.")
  }

  /** Tokens worth exactly a value, best match for the property first. */
  tokensWorth(prop: string, value: string | number): TokenDef[] {
    const group = tokenGroupFor(prop)
    const fits: Record<Token["group"], boolean> = { color: group === "color", space: group === "space", radius: group === "radius", type: group === "type", shadow: group === "shadow", other: false }
    return this.scribe.model.tokens.tokens.filter((token) => {
      if (!fits[token.group] || !(token.value === value || sameColor(token.value, value))) return false
      // A 16pt line height isn't a text size, though both are "type"
      return group !== "type" || new RegExp(`${prop}$`, "i").test(token.name.replace(/-/g, "")) || (prop === "fontSize" && !/line|spacing|weight|family/i.test(token.name))
    })
  }

  /** Whether a declaration already says this. */
  private holds(decl: StyleDecl, wanted: NonNullable<Wanted>): boolean {
    if (wanted.token) return decl.token === wanted.token
    return !decl.token && equal(decl.value, wanted.value)
  }

  /** Reads the element again and makes sure it now has the value that was asked for. */
  private confirm(ref: ElementRef, prop: string, wanted: NonNullable<Wanted>, when: string | undefined, through: Through | undefined): void {
    if (!this.shows(ref, prop, wanted, when, through)) refuse(`Splay couldn't set ${propWords(prop)} here in a way that is sure to work.`, "Something else in this element's styles gets in the way. Change it in code.")
  }

  /** Whether an element has a value for a style. */
  private shows(ref: ElementRef, prop: string, wanted: NonNullable<Wanted>, when: string | undefined, through: Through | undefined): boolean {
    const decls = this.read(ref, through).decls.filter((decl) => decl.prop === prop || (prop === "inset" && decl.prop === "top"))
    const now = decls.find((decl) => decl.when === when) ?? (when === undefined && decls.length === 1 ? decls[0] : undefined)
    return Boolean(now && ((wanted.token && now.token?.name === wanted.token.name) || equal(now.value, wanted.value)))
  }

  // ---------- Changing ---------- //

  /** Changes a value that is already set. */
  private change(ref: ElementRef, decl: StyleDecl, wanted: NonNullable<Wanted>, scope: "one" | "shared"): void {
    if (decl.source) return this.changeSource(ref, decl, decl.source, wanted, scope)
    const shared = Boolean(decl.layer.sheet) && (decl.site.kind === "fixed" || this.scribe.model.usage.ofDeclaration(decl.key).length > 1 || this.inTheme(decl.layer))
    if (scope === "one" && shared) return this.override(ref, decl, wanted)
    if (scope === "one" && decl.via && this.scribe.model.usage.ofDeclaration(decl.key).length > 1) refuse(`${sentence(propWords(decl.prop))} comes from \`${decl.via}\`, which is used in ${this.scribe.model.usage.ofDeclaration(decl.key).length} places.`, "Change it for all of them, or edit the code.")
    if (!decl.editable) refuse(`${sentence(propWords(decl.prop))} can't be changed here. ${decl.reason}.`, "Open the code to change how it is worked out.")
    switch (decl.site.kind) {
      case "fixed":
        return this.override(ref, decl, wanted)
      case "class":
        return this.changeClass(ref, decl, wanted)
      case "spread": {
        // Overrides what the spread brings, in the same object
        const { place, object } = decl.site
        const at = startOf(object)
        const value = this.text(place.file.file, decl, wanted, (source) => nodeAt(source, at, "ObjectExpression"), ref)
        if (value === null) return
        this.scribe.edit(place.file.file, (write, _, source) => write.addProperties(nodeAt(source, at, "ObjectExpression") as t.ObjectExpression, [[decl.prop, value]]))
        return
      }
      case "property": {
        const { place, value: old } = decl.site
        const at = startOf(old)
        const value = this.text(place.file.file, decl, wanted, (source) => nodeAt(source, at, old.type), ref)
        if (value === null) return
        const moved = this.offset(place.file, at)
        this.scribe.edit(place.file.file, (write, patch, source) => {
          const target = nodeAt(source, moved, old.type)
          const holder = source.parent(target)
          if (holder?.type === "ObjectProperty" && holder.shorthand) patch.replace(startOf(holder), endOf(holder), `${keyName(holder)}: ${value}`)
          else patch.replace(startOf(target), endOf(target), value)
          if (!decl.via) this.dropLonghands(source, target, decl, write)
        })
      }
    }
  }

  /** Changes a value that reaches the element through props, a default or a constant, where it is written. */
  private changeSource(ref: ElementRef, decl: StyleDecl, source: Source, wanted: NonNullable<Wanted>, scope: "one" | "shared"): void {
    const { via } = source
    const name = sentence(propWords(decl.prop))
    if (!decl.editable) refuse(`${name} can't be changed here. ${decl.reason}.`, "Open the code to change how it is worked out.")
    if (scope === "one" && decl.from?.shared && via?.kind === "constant") refuse(`${name} comes from \`${via.name}\`, which other places use too.`, "Change it for all of them, or edit the code.")
    if (!this.scribe.model.origins.allows(source, wanted.value)) refuse(`${name} is ${lower(decl.from?.label ?? "set by a prop")}, and that prop doesn't take ${JSON.stringify(wanted.value)}.`, "Pick one of the values it takes, or edit the code.")

    // A default changes for everyone; one element gets the prop it left out
    if (scope === "one" && via?.kind === "default" && via.element && via.scope) {
      const { file } = via.scope.file
      const index = via.scope.file.indexOf(via.element)
      const find = (now: SourceFile): Node => (now.elements[index] as { node: t.JSXElement }).node
      const value = this.text(file, null, wanted, find, ref) as string
      return this.scribe.edit(file, (write, _, now) => write.addAttribute(find(now) as t.JSXElement, asAttribute(via.name, value)))
    }
    const { file } = source.scope.file
    const at = startOf(source.node)
    let offset = at
    const value = this.text(file, null, wanted, (now) => nodeAt(now, (offset = this.offset(source.scope.file, at)), source.node.type), ref) as string
    offset = this.offset(source.scope.file, at)
    this.scribe.edit(file, (_, patch, now) => {
      const target = nodeAt(now, offset, source.node.type)
      const holder = attributeOf(now, target) ?? now.parent(target)
      if (holder?.type === "JSXAttribute") patch.replace(startOf(holder), endOf(holder), asAttribute(String(holder.name.name), value))
      else if (holder?.type === "ObjectProperty" && holder.shorthand) patch.replace(startOf(holder), endOf(holder), `${keyName(holder)}: ${value}`)
      else patch.replace(startOf(target), endOf(target), value)
    })
  }

  /** Removes narrower properties that would still win over the one just set: `padding` replaces `paddingLeft`. */
  private dropLonghands(source: SourceFile, value: Node, decl: StyleDecl, write: SyntaxWriter): void {
    const covered = longhandsOf(decl.prop)
    if (!covered.length || decl.when) return
    for (const above of source.ancestors(value)) if (above.type === "ObjectExpression") {
      for (const property of above.properties) if (covered.includes(keyName(property) ?? "")) write.removeItem(above, above.properties, property)
      return
    }
  }

  /**
   * The text for a value at a place: the token's expression, a sibling token when a token is there now and one has
   * exactly this value, or a literal. Null when the change had to be made another way and is already done.
   */
  private text(file: string, decl: StyleDecl | null, wanted: NonNullable<Wanted>, find: (source: SourceFile) => Node, ref: ElementRef): string | null {
    const source = this.scribe.model.workspace.require(file)
    const sibling = !wanted.token && decl?.token ? this.scribe.model.tokens.tokens.find((token) => token !== decl.token && token.file === decl.token?.file && token.group === decl.token?.group && family(token) === family(decl.token as TokenDef) && equal(token.value, wanted.value)) : undefined
    const token = wanted.token ?? sibling
    if (token) {
      if (!token.access.length) {
        if (wanted.token) refuse(`\`${token.name}\` is a CSS value, and this style is written in JavaScript.`, "Pick it for an element styled with class names.")
        return SyntaxWriter.literal(source, wanted.value)
      }
      const expression = this.tokenWriter.expression(file, token, find)
      if (expression) return expression
      if (!wanted.token) return SyntaxWriter.literal(source, wanted.value)

      // A light-and-dark token can't be read at the top of a file, so the style moves onto the element
      if (decl) {
        if (this.scribe.model.usage.ofDeclaration(decl.key).length > 1 && !decl.layer.use) refuse("Shared styles at the top of a file can't follow light and dark.")
        this.themeInline(ref, decl, token)
        return null
      }
      return this.tokenWriter.hooked(file, token, find)
    }
    return SyntaxWriter.literal(source, wanted.value)
  }

  /** Moves one property from a style sheet onto the element, so it can follow the theme. */
  private themeInline(ref: ElementRef, decl: StyleDecl, token: TokenDef): void {
    const users = this.scribe.model.usage.ofDeclaration(decl.key).length
    const inSheet = Boolean(decl.layer.sheet)
    if (inSheet && users > 1) refuse(`\`${decl.layer.sheet}\` is shared by ${users} elements and sits outside the component, so it can't follow light and dark.`, "Change it for this element only.")
    if (!inSheet) {
      // Already on the element: the component just needs the theme
      const { file } = this.scribe.element(ref.file, ref.index).source
      const site = decl.site
      if (site.kind !== "property") return refuse("Splay can't use this token here.")
      const property = decl.prop
      const locate = (source: SourceFile): Node => {
        const now = this.pick(this.scribe.model.styles.read(source, (source.elements[ref.index] as { node: t.JSXElement }).node), property, decl.when)
        return now?.site.kind === "property" ? now.site.value : (source.elements[ref.index] as { node: t.JSXElement }).node
      }
      const expression = this.tokenWriter.hooked(file, token, locate)
      this.scribe.edit(file, (_, patch, source) => {
        const target = locate(source)
        patch.replace(startOf(target), endOf(target), expression)
      })
      return
    }
    this.removeProperty(decl)
    this.addInline(ref, decl.prop, { value: token.value as string | number, token })
  }

  // ---------- Overriding for one element ---------- //

  /** Leaves a shared style alone and sets the value beside it, on this element only. */
  private override(ref: ElementRef, decl: StyleDecl, wanted: NonNullable<Wanted>): void {
    const { layer } = decl
    const inner = decl.when !== undefined && decl.when !== layer.useWhen && !(decl.site.kind === "class" && decl.when === [layer.useWhen, decl.site.parsed.variants].filter(Boolean).join(" && "))
    if (inner) refuse(`${sentence(propWords(decl.prop))} depends on \`${short(decl.when ?? "")}\` inside \`${layer.sheet}\`, which other elements share.`, "Change it for all of them, or edit the code.")

    if (layer.attribute === "className") {
      const variants = decl.site.kind === "class" ? decl.site.parsed.variants : ""
      const name = this.className(decl.prop, wanted)
      if (name && this.addClassBeside(ref, layer, variants + name)) return
      if (variants) refuse(`This element's classes can't be overridden for \`${variants}\`.`, "Change it for every element that shares them.")
      // Without a helper that merges classes the order is up to the stylesheet, so use `style`, which always wins
      return this.addInline(ref, decl.prop, wanted)
    }

    // style={styles.card} → style={[styles.card, { padding: 20 }]}
    const find = (source: SourceFile): Node => this.sameUse(source, ref, layer)
    const value = this.inlineText(ref, wanted, find)
    this.scribe.edit(ref.file, (write, patch, source) => {
      const use = find(source)
      const list = source.parent(use)
      const entry: [string, string][] = [[decl.prop, value]]
      if (list?.type === "ArrayExpression") {
        const next = list.elements[list.elements.indexOf(use as t.Expression) + 1]
        if (next?.type === "ObjectExpression") write.addProperties(next, entry)
        else this.insertAfter(source, use, objectText(source, entry), patch)
      } else patch.insert(wrappedStart(use), "[").insert(wrappedEnd(source, use), `, ${objectText(source, entry)}]`)
    })
  }

  /** Adds a class next to a shared one, when the project has a helper that lets the later class win. */
  private addClassBeside(ref: ElementRef, layer: Layer, name: string): boolean {
    const { source } = this.scribe.element(ref.file, ref.index)
    const use = this.sameUse(source, ref, layer)
    let list = source.parent(use)
    let argument = use
    // cn(a, active && b): the new class goes after the whole argument, unless it must follow the condition
    while (list && !layer.useWhen && list.type === "LogicalExpression") [argument, list] = [list, source.parent(list)]
    const joined = list?.type === "CallExpression" && this.scribe.model.styles.joinsClasses(list, source) && this.scribe.model.styles.mergesClasses(calleeName(list) ?? "", source)
    if (joined) {
      this.scribe.edit(ref.file, (_, patch) => this.insertAfter(source, argument, SyntaxWriter.literal(source, name), patch))
      return true
    }
    const helper = this.mergeHelper(ref.file)
    if (!helper || (list && list.type !== "JSXExpressionContainer" && !layer.useWhen)) return false
    const local = this.helperName(ref.file, helper)
    this.scribe.edit(ref.file, (_, patch, now) => {
      const target = this.sameUse(now, ref, layer)
      patch.insert(wrappedStart(target), `${local}(`).insert(wrappedEnd(now, target), `, ${SyntaxWriter.literal(now, name)})`)
    })
    return true
  }

  /** The project's own `cn`, if it merges conflicting classes. */
  private mergeHelper(file: string): { local: string; source?: string } | null {
    const { workspace, styles, evaluator } = this.scribe.model
    const source = workspace.require(file)
    for (const bound of source.topLevel().values()) if (/^(cn|cx|tw|twMerge|cnMerge)$/.test(bound.name) && styles.mergesClasses(bound.name, source)) return { local: bound.name }
    for (const other of workspace.scripts()) {
      const candidate = workspace.source(other)
      for (const name of ["cn", "cx", "tw"]) if (candidate?.exports().get(name)?.kind === "local" && evaluator.exportPlace(other, name) && styles.mergesClasses(name, candidate)) return { local: name, source: workspace.resolver.specifier(file, other) }
    }
    return null
  }

  /** What the helper is called in a file, importing it first: once the code uses the name, it would look taken. */
  private helperName(file: string, helper: { local: string; source?: string }): string {
    return helper.source ? this.scribe.import(file, { source: helper.source, imported: helper.local }) : helper.local
  }

  // ---------- Classes ---------- //

  /** The class for a value or token, or null when Tailwind has no way to say it. */
  private className(prop: string, wanted: NonNullable<Wanted>): string | null {
    const { classes } = this.scribe.model
    if (!classes) return null
    return wanted.token ? classes.classForToken(prop, wanted.token) : classes.classFor(prop, wanted.value)
  }

  /** Swaps a class for the one that says the new value, along with any it replaces. */
  private changeClass(ref: ElementRef, decl: StyleDecl, wanted: NonNullable<Wanted>): void {
    if (decl.site.kind !== "class") return
    const name = this.className(decl.prop, wanted)
    if (name === null) {
      // No class for it: take the old one out and use `style`
      this.swapClasses(ref, decl, null)
      return this.addInline(ref, decl.prop, wanted)
    }
    this.swapClasses(ref, decl, name)
  }

  /**
   * Puts `name` where the class being replaced was, and drops every class in the same text it makes pointless.
   * Whatever else a dropped class did is kept: `size-4` with a new width becomes `w-6 h-4`.
   */
  private swapClasses(ref: ElementRef, decl: StyleDecl, name: string | null): void {
    const { classes } = this.scribe.model
    if (decl.site.kind !== "class" || !classes) return
    const { place, parsed, start } = decl.site
    const covered = new Set([decl.prop, ...longhandsOf(decl.prop)])
    const added = name ? new Set(classes.parse(name).decls.map((made) => made.prop)) : new Set<string>()
    const style = this.read(ref)

    // Everything in this text the new class takes over
    const words = classWords(place).filter((word) => {
      const other = classes.parse(word.text)
      return other.variants === parsed.variants && other.decls.some((made) => covered.has(made.prop))
    })
    const important = parsed.important ? "!" : ""
    const replacement: string[] = name ? [parsed.variants + important + name] : []
    for (const word of words) for (const made of classes.parse(word.text).decls) {
      if (covered.has(made.prop) || added.has(made.prop) || made.value === null) continue
      // Keep it only if it was really in effect
      const live = style.decls.some((other) => other.prop === made.prop && other.site.kind === "class" && other.site.start === word.start && other.site.place.node === place.node)
      const kept = live ? classes.classFor(made.prop, made.value) : null
      if (kept) replacement.push(parsed.variants + important + kept)
    }
    this.scribe.edit(place.file.file, (_, patch, source) => {
      for (const word of words) {
        if (word.start === start && replacement.length) patch.replace(word.start, word.end, replacement.join(" "))
        else this.cutWord(source, word, patch)
      }
    })
  }

  /** Removes a class and one of the spaces around it. */
  private cutWord(source: SourceFile, word: { start: number; end: number }, patch: { remove(start: number, end: number): unknown }): void {
    const { text } = source
    let { start, end } = word
    if (/\s/.test(text[start - 1] ?? "")) while (/[ \t]/.test(text[start - 1] ?? "")) start--
    else while (/[ \t]/.test(text[end] ?? "")) end++
    // Between two words, one space stays
    if (start < word.start && /[^\s"'`]/.test(text[end] ?? "")) start = word.start - 1
    patch.remove(start, end)
  }

  // ---------- Adding ---------- //

  /** Sets a property the element doesn't have yet, in the way the element or its file is styled. */
  private add(ref: ElementRef, prop: string, wanted: NonNullable<Wanted>, scope: "one" | "shared", when: string | undefined): void {
    if (when !== undefined) refuse(`There is no ${propWords(prop)} for \`${short(when)}\` to change.`)
    const found = this.scribe.element(ref.file, ref.index)
    if (!this.scribe.model.elements.styleable(found.source, found.node, found.tag)) refuse(`\`${found.tag}\` has no look of its own to style.`, "Select the element around it, or one inside it.")
    const style = this.read(ref)
    const usesClasses = attribute(found.node, "className") !== undefined || (style.styling === "none" && this.fileIdiom(found.source) === "class")
    const name = usesClasses ? this.className(prop, wanted) : null
    if (name && this.addClass(ref, found, style, prop, name, scope)) return
    if (style.styling === "none" && this.fileIdiom(found.source) === "sheet" && !this.takesComponentStyle(found)) return this.addToSheet(ref, found, prop, wanted)
    this.addInline(ref, prop, wanted, scope)
  }

  /** Adds a class to the element's own class text. False when that isn't possible and `style` should be used. */
  private addClass(ref: ElementRef, found: Found, style: ElementStyle, prop: string, name: string, scope: "one" | "shared"): boolean {
    const { source, node } = found
    const attr = attribute(node, "className")
    if (!attr) {
      if (!this.accepts(found, "className")) return false
      this.scribe.edit(ref.file, (write) => write.addAttribute(node, SyntaxWriter.attribute(source, "className", name)))
      return true
    }

    // Narrower classes already there would win over a new shorthand, so they go
    const covered = longhandsOf(prop)
    const narrower = covered.length ? style.decls.find((decl) => covered.includes(decl.prop) && decl.site.kind === "class" && !decl.when && !decl.layer.sheet) : undefined
    if (narrower) {
      this.swapClasses(ref, { ...narrower, prop }, name)
      return true
    }

    const own = style.layers.findLast((layer) => layer.kind === "classes" && !layer.when && (!layer.sheet || scope === "shared"))
    if (own) {
      const last = classWords(own.place).at(-1)
      if (last) {
        this.scribe.edit(own.place.file.file, (_, patch) => void patch.insert(last.end, ` ${name}`))
        return true
      }
    }
    const value = attributeValue(attr)
    if (!value || (value.type === "StringLiteral" && !value.value.trim())) {
      this.scribe.edit(ref.file, (_, patch) => void patch.replace(startOf(attr), endOf(attr), SyntaxWriter.attribute(source, "className", name)))
      return true
    }
    const call = unwrap(value)
    if (call.type === "CallExpression" && this.scribe.model.styles.joinsClasses(call, source)) {
      const last = call.arguments.at(-1)
      // Before a passed-in className, so whoever uses the component still wins
      const passed = style.layers.some((layer) => layer.passedIn && layer.use === last)
      const literal = SyntaxWriter.literal(source, name)
      this.scribe.edit(ref.file, (_, patch) => {
        if (last && passed) patch.insert(startOf(last), `${literal}, `)
        else if (last) this.insertAfter(source, last, literal, patch)
        else patch.insert(endOf(call) - 1, literal)
      })
      return true
    }
    if (call.type === "TemplateLiteral") {
      this.scribe.edit(ref.file, (_, patch) => void patch.insert(endOf(call) - 1, `${/\s$/.test(source.text.slice(0, endOf(call) - 1)) ? "" : " "}${name}`))
      return true
    }
    const passed = style.layers.some((layer) => layer.passedIn && layer.use === call)
    const helper = this.mergeHelper(ref.file)
    if (helper) {
      const local = this.helperName(ref.file, helper)
      this.scribe.edit(ref.file, (_, patch, now) => {
        const target = attributeValue(attribute((now.elements[ref.index] as { node: t.JSXElement }).node, "className") as t.JSXAttribute) as Node
        const literal = SyntaxWriter.literal(now, name)
        patch.replace(startOf(target), endOf(target), passed ? `${local}(${literal}, ${now.raw(target)})` : `${local}(${now.raw(target)}, ${literal})`)
      })
      return true
    }
    // className={className} → className={`p-4 ${className}`} would print "undefined"; `style` is safer
    return false
  }

  /** Adds a property to the element's `style`, creating it when needed. */
  private addInline(ref: ElementRef, prop: string, wanted: NonNullable<Wanted>, scope: "one" | "shared" = "one"): void {
    const found = this.scribe.element(ref.file, ref.index)
    const attr = attribute(found.node, "style")
    const value = attr && attributeValue(attr)
    if (!this.accepts(found, "style")) refuse(`\`${found.tag}\` doesn't take a ${this.scribe.model.classes ? "className or style" : "style"}, so it can't be restyled from here.`, `Edit inside \`${found.tag}\` instead.`)
    if (!value) {
      const text = this.inlineText(ref, wanted, (source) => (source.elements[ref.index] as { node: t.JSXElement }).node)
      this.scribe.edit(ref.file, (write, patch, source) => {
        const { node } = source.elements[ref.index] as { node: t.JSXElement }
        const written = `style={${objectText(source, [[prop, text]])}}`
        const empty = attribute(node, "style")
        if (empty) patch.replace(startOf(empty), endOf(empty), written)
        else write.addAttribute(node, written)
      })
      return
    }

    // Into the last object that always applies and belongs to this element, or that may be changed for everyone
    const style = this.read(ref)
    const layers = style.layers.filter((layer) => layer.kind === "object" && layer.attribute === "style" && !layer.when && !layer.animated && layer.place.node.type === "ObjectExpression")
    const own = layers.findLast((layer) => !layer.sheet) ?? layers.findLast((layer) => scope === "shared" || this.sharedCount(layer, style) <= 1)
    if (own && !this.inTheme(own) && (!own.sheet || own.place.env.size === 0)) {
      const file = own.place.file.file
      const at = startOf(own.place.node)
      const atOf = (source: SourceFile): Node => nodeAt(source, this.offset(own.place.file, at, source), "ObjectExpression")
      const token = wanted.token
      const plain = token && own.sheet ? this.tokenWriter.expression(file, token, atOf) : null
      if (!token || plain || !own.sheet) {
        const text = plain ?? this.inlineText({ ...ref, file }, wanted, atOf)
        this.scribe.edit(file, (write, _, source) => {
          const object = atOf(source) as t.ObjectExpression
          for (const property of object.properties) if (longhandsOf(prop).includes(keyName(property) ?? "") && object.properties.length > 1) write.removeItem(object, object.properties, property)
          write.addProperties(object, [[prop, text]])
        })
        return
      }
    }

    // Beside what is there: [styles.card, { padding: 20 }]
    const locate = (source: SourceFile): Node => attributeValue(attribute((source.elements[ref.index] as { node: t.JSXElement }).node, "style") as t.JSXAttribute) as Node
    const text = this.inlineText(ref, wanted, locate)
    this.scribe.edit(ref.file, (write, patch, source) => {
      const target = locate(source)
      const written = objectText(source, [[prop, text]])
      const list = unwrap(target)
      const { layers: now } = this.scribe.model.styles.read(source, (source.elements[ref.index] as { node: t.JSXElement }).node)
      const passed = (node: Node | null | undefined): boolean => now.some((layer) => layer.passedIn && layer.use === node)
      if (isFunction(list)) refuse("This style is a function, so there is no single place to add a value.", "Add it inside the function in code.")
      if (list.type === "ArrayExpression") {
        const last = list.elements.at(-1)
        if (last && passed(last)) patch.insert(startOf(last), `${written}, `)
        else write.addItems(list, list.elements.filter((element): element is t.Expression => element !== null), [written])
      } else if (passed(list)) patch.insert(startOf(target), `[${written}, `).insert(endOf(target), "]")
      else patch.insert(startOf(target), "[").insert(endOf(target), `, ${written}]`)
    })
  }

  /** Gives an unstyled element its own entry in the file's style sheet. */
  private addToSheet(ref: ElementRef, found: Found, prop: string, wanted: NonNullable<Wanted>): void {
    const sheet = sheetOf(found.source)
    if (!sheet) return this.addInline(ref, prop, wanted)
    const name = this.freshStyleName(found, sheet.object, prop === "flexDirection" && wanted.value === "row")
    const at = startOf(sheet.object)
    const locate = (source: SourceFile): Node => sheetOf(source)?.object ?? nodeAt(source, at, "ObjectExpression")
    const text = wanted.token ? this.tokenWriter.expression(ref.file, wanted.token, locate) : SyntaxWriter.literal(found.source, wanted.value)
    if (text === null) return this.addInline(ref, prop, wanted)
    this.scribe.edit(ref.file, (write, _, source) => {
      const { object } = sheetOf(source) as { object: t.ObjectExpression }
      const { eol, indent } = source.conventions()
      const inside = object.properties.length ? source.indentAt(startOf(object.properties.at(-1) as Node)) : `${source.indentAt(startOf(object))}${indent}`
      write.addProperties(object, [[name, `{${eol}${inside}${indent}${prop}: ${text},${eol}${inside}}`]])
      write.addAttribute((source.elements[ref.index] as { node: t.JSXElement }).node, `style={${sheet.name}.${name}}`)
    })
    this.fresh = name
  }

  /** Drops an entry that was just made when the sheet already had the same one, and uses that. */
  private reuse(ref: ElementRef, name: string): void {
    this.fresh = null
    const { source, node } = this.scribe.element(ref.file, ref.index)
    const sheet = sheetOf(source)
    const made = sheet && SyntaxWriter.property(sheet.object, name)
    const use = attribute(node, "style")
    const value = use && attributeValue(use)
    if (!sheet || !made || value?.type !== "MemberExpression") return
    const earlier = sameEntry(source, sheet.object, contentsOf(source, made.value), made)
    if (!earlier) return
    this.scribe.edit(ref.file, (write, patch) => {
      write.removeItem(sheet.object, sheet.object.properties, made)
      patch.replace(startOf(value), endOf(value), `${sheet.name}.${earlier}`)
    })
  }

  // ---------- Removing ---------- //

  /** Takes a style away. */
  private remove(ref: ElementRef, decl: StyleDecl, scope: "one" | "shared"): void {
    const users = this.scribe.model.usage.ofDeclaration(decl.key).length
    if (decl.layer.sheet && scope === "one" && users > 1 && this.dropUse(ref, decl)) return
    if (decl.layer.sheet && scope === "one" && users > 1) refuse(`${sentence(propWords(decl.prop))} comes from \`${decl.layer.sheet}\`, which ${users} elements share.`, "Remove it for all of them, or set a different value here.")
    if (decl.site.kind === "class") {
      this.swapClasses(ref, decl, null)
      return this.tidyClasses(ref)
    }
    if (decl.site.kind !== "property") refuse(`${sentence(propWords(decl.prop))} comes with \`${short(decl.raw)}\`, so it can't be removed on its own.`, "Set a different value instead.")
    this.removeProperty(decl)
    this.tidyStyle(ref)
  }

  /** Stops one element using a shared entry that holds nothing but the style to take away. False when there is more to it. */
  private dropUse(ref: ElementRef, decl: StyleDecl): boolean {
    const { layer } = decl
    const holds = unwrap(layer.place.node)
    if (layer.attribute !== "style" || layer.when || holds.type !== "ObjectExpression" || holds.properties.length !== 1) return false
    const attr = attribute(this.scribe.element(ref.file, ref.index).node, "style")
    const value = attr && attributeValue(attr)
    const others = value?.type === "ArrayExpression" ? value.elements.filter((element) => element && element !== layer.use) : []
    if (!attr || (value !== layer.use && (value?.type !== "ArrayExpression" || others.length !== value.elements.length - 1))) return false
    this.scribe.edit(ref.file, (write, patch, source) => {
      const [only] = others
      if (!only) write.removeAttribute(attr)
      else if (others.length === 1) patch.replace(startOf(value as Node), endOf(value as Node), source.raw(only))
      else write.removeItem(value as Node, (value as t.ArrayExpression).elements as Node[], layer.use)
    })
    return true
  }

  /** Deletes a property from its object. */
  private removeProperty(decl: StyleDecl): void {
    if (decl.site.kind !== "property") return
    const { place, object, property } = decl.site
    if (!object || !property) return refuse(`${sentence(propWords(decl.prop))} is ${lower(decl.from?.label ?? "set elsewhere")}, so it can't be removed on its own.`, "Set a different value instead.")
    if (decl.when && unwrap(property.value) !== unwrap(decl.site.value)) refuse(`${sentence(propWords(decl.prop))} is one side of a condition here.`, "Set a different value instead, or edit the code.")
    this.scribe.edit(place.file.file, (write) => write.removeItem(object, object.properties, property))
  }

  /** Clears away an empty `className=""`, or an empty string left in `cn("", active && "…")`. */
  private tidyClasses(ref: ElementRef): void {
    this.scribe.edit(ref.file, (write, _, source) => {
      const attr = attribute((source.elements[ref.index] as { node: t.JSXElement }).node, "className")
      const value = attr && attributeValue(attr)
      const empty = (node: Node | null | undefined): boolean => node?.type === "StringLiteral" && !node.value.trim()
      if (attr && empty(value)) return write.removeAttribute(attr)
      const call = value && unwrap(value)
      if (call?.type !== "CallExpression" || call.arguments.length < 2) return
      const left = call.arguments.find(empty)
      if (left) write.removeItem(call, call.arguments as Node[], left)
    })
  }

  /** Clears away an empty `style={{}}` or a list with nothing left to combine. */
  private tidyStyle(ref: ElementRef): void {
    this.scribe.edit(ref.file, (write, patch, source) => {
      const attr = attribute((source.elements[ref.index] as { node: t.JSXElement }).node, "style")
      const value = attr && attributeValue(attr)
      if (!attr || !value) return
      if (value.type === "ObjectExpression" && !value.properties.length) return write.removeAttribute(attr)
      if (value.type !== "ArrayExpression") return
      const empty = value.elements.find((element) => element?.type === "ObjectExpression" && !element.properties.length)
      const rest = value.elements.filter((element) => element && element !== empty)
      if (empty && rest.length === 1) patch.replace(startOf(value), endOf(value), source.raw(rest[0] as Node))
      else if (empty) write.removeItem(value, value.elements as Node[], empty)
    })
  }

  // ---------- Shared steps ---------- //

  /** A value for the element's own `style`, bringing in the theme hook if a token needs it. */
  private inlineText(ref: ElementRef, wanted: NonNullable<Wanted>, find: (source: SourceFile) => Node): string {
    const source = this.scribe.model.workspace.require(ref.file)
    if (!wanted.token) return SyntaxWriter.literal(source, wanted.value)
    return this.tokenWriter.hooked(ref.file, wanted.token, find)
  }

  /** Inserts an item after another in an argument list or array. */
  private insertAfter(source: SourceFile, item: Node, written: string, patch: { insert(at: number, text: string): unknown }): void {
    const at = wrappedEnd(source, item)
    const ownLine = !source.text.slice(source.lineStart(startOf(item)), startOf(item)).trim()
    patch.insert(at, ownLine ? `,${source.conventions().eol}${source.indentAt(startOf(item))}${written}` : `, ${written}`)
  }

  /** The expression that brought a layer in, in the file as it is now. */
  private sameUse(source: SourceFile, ref: ElementRef, layer: Layer): Node {
    const { layers } = this.scribe.model.styles.read(source, (source.elements[ref.index] as { node: t.JSXElement }).node)
    const same = layers.find((candidate) => candidate.attribute === layer.attribute && candidate.sheet === layer.sheet && candidate.when === layer.when)
    return same?.use ?? refuse("Splay lost track of this style.", "Try again.")
  }

  /** Where an offset of an older version of a file is now, when only imports were added above it. */
  private offset(before: SourceFile, at: number, now = this.scribe.model.workspace.require(before.file)): number {
    return at + (now.text.length - before.text.length) * (now.text.endsWith(before.text.slice(at)) ? 1 : 0)
  }

  /** How many elements use any part of a shared layer. */
  private sharedCount(layer: Layer, style: ElementStyle): number {
    const counts = style.decls.filter((decl) => decl.layer === layer).map((decl) => this.scribe.model.usage.ofDeclaration(decl.key).length)
    // With every property overridden there is nothing to count, so assume it is shared
    return counts.length ? Math.max(...counts) : 2
  }

  /** True for styles that are part of the theme itself, which are never changed for a single element. */
  private inTheme(layer: Layer): boolean {
    const { file, node } = layer.place
    return Boolean(layer.sheet) && this.scribe.model.tokens.tokens.some((token) => token.light.form === "js" && token.file === file.file && token.light.start > startOf(node) && token.light.end <= endOf(node))
  }

  /** Whether an element can be given `style` or `className` at all. */
  private accepts(found: Found, prop: "style" | "className"): boolean {
    const { elements, usage, workspace } = this.scribe.model
    const target = elements.component(found.source, found.node, found.tag)
    if (prop === "className" && target && !target.file && !attribute(found.node, "className") && !/^react-native(-css.*)?(#|$)/.test(target.key)) {
      // Tailwind reaches React Native's own components. Others need setting up, which shows in how they are used elsewhere
      return usage.ofComponent(target.key).some((use) => {
        const other = workspace.source(use.file)?.elements[use.index]
        return other && attribute(other.node, "className")
      })
    }
    return elements.accepts(target, prop)
  }

  /** True for components that would be better styled inline than through a new sheet entry. */
  private takesComponentStyle(found: Found): boolean {
    return !this.accepts(found, "style")
  }

  /** How a file's elements are mostly styled. */
  private fileIdiom(source: SourceFile): "class" | "sheet" | "inline" {
    let classes = 0
    let objects = 0
    for (const { node } of source.elements) {
      if (attribute(node, "className")) classes++
      if (attribute(node, "style")) objects++
    }
    if (this.scribe.model.classes && classes >= objects) return "class"
    return sheetOf(source) ? "sheet" : "inline"
  }

  /** A name for a new style: what the element is, inside what its parent is called. */
  private freshStyleName(found: Found, sheet: t.ObjectExpression, isRow: boolean): string {
    const taken = new Set(sheet.properties.map((property) => keyName(property)))
    // A View that lays its children out in a row is a row to whoever reads the sheet
    const tag = isRow && found.tag === "View" ? "row" : (found.tag.split(".").at(-1) as string).replace(/^[A-Z]+(?=[A-Z][a-z])|^[A-Z]/, (start) => start.toLowerCase())
    const parent = found.source.enclosingElement(found.node)
    const around = parent && attribute(parent, "style")
    const holder = around && attributeValue(around)
    const named = holder && unwrap(holder).type === "MemberExpression" ? memberName(unwrap(holder)) : null
    const base = named ? named + (tag[0] as string).toUpperCase() + tag.slice(1) : tag
    let name = base
    for (let n = 2; taken.has(name); n++) name = `${base}${n}`
    return name
  }
}

// ---------- Helpers ---------- //

/** `{ padding: 20 }` with the file's spacing. */
function objectText(source: SourceFile, entries: [string, string][]): string {
  return `{ ${entries.map(([name, value]) => `${SyntaxWriter.key(source, name)}: ${value}`).join(", ")} }`
}

/** The node of a type that starts at an offset. */
function nodeAt(source: SourceFile, at: number, type: string): Node {
  let found: Node | null = null
  walk(source.ast.program, (node) => {
    if (startOf(node) > at || endOf(node) < at) return false
    if (startOf(node) === at && node.type === type) found ??= node
    return true
  })
  return found ?? refuse("Splay lost track of this style.", "Try again.")
}

/** The file's `const styles = StyleSheet.create({…})`. */
export function sheetOf(source: SourceFile): { name: string; object: t.ObjectExpression } | null {
  let found: { name: string; object: t.ObjectExpression } | null = null
  for (const bound of source.topLevel().values()) {
    if (bound.kind !== "var" || !bound.init) continue
    const call = unwrap(bound.init)
    const object = call.type === "CallExpression" && calleeName(call) === "create" && /^StyleSheet\./.test(source.raw(call)) ? call.arguments[0] : undefined
    if (object?.type === "ObjectExpression" && (!found || bound.name === "styles")) found = { name: bound.name, object }
  }
  return found
}

/** What a sheet entry says, whatever its order and spacing: equal texts in one file mean the same. Null when it isn't plain. */
export function contentsOf(source: SourceFile, entry: Node): string | null {
  const object = unwrap(entry)
  if (object.type !== "ObjectExpression" || !object.properties.length) return null
  const parts: string[] = []
  for (const property of object.properties) {
    const name = property.type === "ObjectProperty" && !property.computed ? keyName(property) : null
    if (property.type !== "ObjectProperty" || !name) return null
    const plain = plainValue(property.value)
    parts.push(`${name}: ${plain ? JSON.stringify(plain.value) : source.raw(property.value).replace(/\s+/g, " ")}`)
  }
  return parts.sort().join("; ")
}

/** The name of an entry in a sheet that says the same as `contents`, other than `except`. */
export function sameEntry(source: SourceFile, sheet: t.ObjectExpression, contents: string | null, except?: Node): string | null {
  if (contents === null) return null
  for (const property of sheet.properties) {
    const name = property.type === "ObjectProperty" && property !== except && !property.computed ? keyName(property) : null
    if (name && /^[A-Za-z_$][\w$]*$/.test(name) && contentsOf(source, (property as t.ObjectProperty).value) === contents) return name
  }
  return null
}

/** Whether two style values are the same to the eye. */
function equal(a: StyleValue, b: StyleValue): boolean {
  return a === b || sameColor(a, b) || (a !== null && b !== null && String(a) === String(b)) || (typeof a === "number" && typeof b === "number" && Math.abs(a - b) < 0.01)
}

/** A declaration's value in a few words. */
function describe(decl: StyleDecl): string {
  return decl.token?.name ?? (decl.value === null ? short(decl.raw, 24) : String(decl.value))
}

/** The object a token belongs to: `spacing.md` → `spacing`. Text sizes only match other sizes of the same kind. */
function family(token: TokenDef): string {
  const parts = token.name.split(".")
  return parts.length > 2 && token.group === "type" ? `${parts[0]}.${parts.at(-1)}` : (parts[0] as string)
}

/** Capitalises the first letter. */
function sentence(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** A sentence's first letter in lower case, for joining it to another. */
function lower(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1)
}

/** An attribute holding a written expression: plain strings go without braces. */
function asAttribute(name: string, expression: string): string {
  return /^"[^"\\]*"$/.test(expression) ? `${name}=${expression}` : `${name}={${expression}}`
}
