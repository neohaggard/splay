import type { Edit, ElementRef } from "@splay/protocol"
import { EngineError, refuse } from "../errors.ts"
import { propWords } from "../read/props.ts"
import { short } from "../read/evaluator.ts"
import type { Model } from "../read/model.ts"
import { endOf, startOf } from "../source/ast.ts"
import { ContentWriter } from "./content-writer.ts"
import { FitReader } from "./fit.ts"
import { Scribe } from "./scribe.ts"
import { StructureWriter } from "./structure-writer.ts"
import { StyleWriter, type StyleOutcome } from "./style-writer.ts"
import { TokenWriter } from "./token-writer.ts"

/** What an edit did, before it is saved. */
export interface EditResult {
  /** The element to select afterwards. */
  ref?: ElementRef
  /** Words for the history. `from` is kept so a drag's many edits read as one. */
  say: { subject: string; from: string | null; to: string | null; verb?: string; more?: number; on?: number }
  offers: { prop: string; token: string }[]
}

/** Carries out one edit of any kind inside a draft. */
export class Editor {
  private readonly scribe: Scribe
  private readonly styles: StyleWriter
  private readonly content: ContentWriter
  private readonly structure: StructureWriter
  private readonly tokens: TokenWriter

  /** Edits through the model's workspace. */
  constructor(model: Model) {
    this.scribe = new Scribe(model)
    this.styles = new StyleWriter(this.scribe)
    this.content = new ContentWriter(this.scribe)
    this.structure = new StructureWriter(this.scribe)
    this.tokens = new TokenWriter(this.scribe)
  }

  /** Runs an edit. Element references must already be checked and current. */
  run(edit: Edit): EditResult {
    switch (edit.type) {
      case "style": {
        const name = this.nameOf(edit.ref)
        const { outcomes, offers } = this.styles.apply(edit.ref, edit.changes, edit.scope, edit.when, edit.through)
        return { ref: this.now(edit.ref), say: sayStyles(name, outcomes), offers }
      }
      case "text": {
        const before = this.content.setText(edit.ref, edit.value, edit.through)
        return { ref: this.now(edit.ref), say: { subject: "Text", from: `“${short(before, 24)}”`, to: `“${short(edit.value, 24)}”` }, offers: [] }
      }
      case "prop": {
        const name = this.nameOf(edit.ref)
        const before = this.content.setProp(edit.ref, edit.name, edit.value)
        return { ref: this.now(edit.ref), say: { subject: `${name} ${edit.name}`, from: before === null ? null : short(before, 24), to: edit.value === null ? null : short(String(edit.value), 24) }, offers: [] }
      }
      case "move": {
        const name = this.nameOf(edit.ref)
        const target = this.nameOf(edit.parent)
        if (!Number.isInteger(edit.at) || edit.at < 0) refuse("That isn't a place an element can go.")
        const ref = this.structure.move(edit.ref, edit.parent, edit.at)
        return { ref, say: { subject: `Moved ${name} into ${target}`, from: null, to: null, verb: "" }, offers: [] }
      }
      case "duplicate": {
        const name = this.nameOf(edit.ref)
        return { ref: this.structure.duplicate(edit.ref), say: { subject: `Duplicated ${name}`, from: null, to: null, verb: "" }, offers: [] }
      }
      case "remove": {
        const name = this.nameOf(edit.ref)
        this.structure.remove(edit.ref)
        return { say: { subject: `Removed ${name}`, from: null, to: null, verb: "" }, offers: [] }
      }
      case "wrap": {
        const name = this.nameOf(edit.ref)
        const ref = this.wrap(edit.ref, edit.direction)
        return { ref: this.now(ref), say: { subject: `Wrapped ${name} in a ${edit.direction}`, from: null, to: null, verb: "" }, offers: [] }
      }
      case "insert": {
        if (!Number.isInteger(edit.at) || edit.at < 0) refuse("That isn't a place an element can go.")
        const target = this.nameOf(edit.parent)
        const ref = this.structure.insert(edit.parent, edit.at, edit.what)
        return { ref, say: { subject: `Added ${edit.what === "image" ? "an image" : edit.what === "text" ? "text" : `a ${edit.what}`} to ${target}`, from: null, to: null, verb: "" }, offers: [] }
      }
      case "token": {
        const token = this.scribe.model.tokens.named(edit.name)
        if (!token) throw new EngineError("missing", `There is no token called \`${edit.name}\`.`, "It may have been renamed. Reopen the token list.")
        if (edit.value === null) return refuse(`\`${edit.name}\` can't be removed while the app uses it.`, "Give it a different value instead.")
        const mode = edit.mode ?? "light"
        const before = mode === "dark" ? token.dark : token.value
        this.tokens.change(token, edit.value, mode)
        return { say: { subject: `${edit.name}${mode === "dark" ? " (dark)" : ""}`, from: String(before), to: String(edit.value) }, offers: [] }
      }
      default:
        return refuse(`Splay doesn't know how to “${(edit as { type: string }).type}”.`)
    }
  }

  /**
   * Runs one kind of edit to several elements as one: style edits, which never move an element, so every reference holds
   * throughout, or removing or duplicating them.
   */
  runAll(edits: Edit[]): EditResult & { refs: ElementRef[] } {
    const remove = edits.every((edit) => edit.type === "remove")
    if (remove || edits.every((edit) => edit.type === "duplicate")) return this.runBackwards(edits as Extract<Edit, { type: "remove" | "duplicate" }>[], remove ? "Removed" : "Duplicated")
    const styles = edits.filter((edit) => edit.type === "style")
    if (styles.length < edits.length) return refuse("Several elements can only be restyled, duplicated or removed together.", "Make the other changes one at a time.")
    const { results, changed } = this.styles.applyAll(styles)
    const outcomes = results.flatMap((result) => result.outcomes)
    const refs = edits.map((edit) => this.now((edit as Extract<Edit, { type: "style" }>).ref))
    const offers = results.flatMap((result) => result.offers).filter((offer, index, all) => all.findIndex((other) => other.prop === offer.prop && other.token === offer.token) === index)

    // "Font weight 700 on 3 elements"
    const [first] = outcomes
    const props = new Set(outcomes.map((outcome) => outcome.prop))
    const single = results.find((result) => result.outcomes.length)
    const say = changed === 1 && single ? sayStyles(this.nameOf(refs[results.indexOf(single)] as ElementRef), single.outcomes) : { subject: first ? propWords(first.prop) : "Styles", from: null, to: first && outcomes.every((outcome) => outcome.prop !== first.prop || outcome.to === first.to) ? first.to : "changed", more: props.size - 1, on: changed }
    return { ...(refs[0] ? { ref: refs[0] } : {}), refs, say, offers }
  }

  /** Puts a View around an element without changing how it looks. */
  private wrap(ref: ElementRef, direction: "row" | "column"): ElementRef {
    const { source, node } = this.scribe.element(ref.file, ref.index)
    const fit = new FitReader(this.scribe.model).read(source, node, direction)
    const outer = this.structure.wrap(ref)
    const at = (index: number): ElementRef => this.scribe.ref(ref.file, index)
    let index = ref.index + 1 + fit.depth

    // A component that takes no style gets a View of its own to fill the new one with, which then stretches it
    const fills = Object.keys(fit.inner).length > 0
    if ((fills || fit.loosen.length) && !this.styles.takesStyle(at(index))) {
      if (fit.loosen.length) refuse("This component decides for itself where it sits on the screen, so a View around it would move it.", "Wrap what is inside it instead.")
      if (fit.inner.flex !== undefined || Object.values(fit.inner).includes("100%")) {
        index = this.structure.wrap(at(index)).index
        if (direction === "column") fit.inner.flexDirection = "row"
      }
      else fit.inner = {}
    }
    const styles = { ...(direction === "row" ? { flexDirection: "row" } : {}), ...fit.outer }
    if (Object.keys(styles).length) this.styles.apply(outer, styles, "one")
    if (fit.letsTouchesThrough) this.content.setProp(at(outer.index), "pointerEvents", "box-none")
    for (const [prop, neutral] of fit.loosen) this.styles.clear(at(index), prop, neutral)
    if (Object.keys(fit.inner).length) this.styles.apply(at(index), fit.inner, "one")
    return outer
  }

  /** From the last element in each file to the first, so what is still to come keeps its place. */
  private runBackwards(edits: Extract<Edit, { type: "remove" | "duplicate" }>[], did: string): EditResult & { refs: ElementRef[] } {
    // The same row picked twice is one element, and what is inside another goes along with it
    const picked = [...new Map(edits.map((edit) => [`${edit.ref.file}#${edit.ref.index}`, { edit, ...this.scribe.element(edit.ref.file, edit.ref.index) }])).values()]
    const outer = picked.filter((one) => !picked.some((other) => other !== one && other.edit.ref.file === one.edit.ref.file && startOf(other.node) <= startOf(one.node) && endOf(other.node) >= endOf(one.node)))
    const [only] = outer
    const subject = outer.length === 1 && only ? `${did} ${this.nameOf(only.edit.ref)}` : `${did} ${outer.length} elements`
    for (const { edit } of outer.sort((a, b) => b.edit.ref.index - a.edit.ref.index)) this.run(edit)
    return { refs: [], say: { subject, from: null, to: null, verb: "" }, offers: [] }
  }

  /** What to call an element in a sentence, as the studio does: its words, its component, or the name its style was given. */
  private nameOf(ref: ElementRef): string {
    const { model } = this.scribe
    const { source, node, tag } = this.scribe.element(ref.file, ref.index)
    const kind = model.elements.kind(source, node, tag)
    // An app's own Text is known by its words too; any other component by its name
    const text = model.elements.text(source, node)
    if (text?.editable && !text.value.includes("{") && text.value.trim()) return `“${short(text.value.trim(), 24)}”`
    if (kind === "component") return tag
    const sheet = model.styles.read(source, node).layers.find((layer) => layer.sheet)?.sheet?.split(".").at(-1)
    return sheet && /^[a-z]\w*$/i.test(sheet) ? sheet.replace(/([A-Z])/g, " $1").replace(/^./, (first) => first.toUpperCase()) : tag
  }

  /** A reference that is current after the edit. */
  private now(ref: ElementRef): ElementRef {
    return this.scribe.ref(ref.file, ref.index)
  }
}

/** A type style is known by its own name: `typography.caption.fontSize` is caption, since the sentence says it is a size. */
const tokenWords = (value: string | null): string | null => value?.replace(/^(?:[\w$]+\.)+([\w$]+)\.(?:fontSize|fontFamily|fontWeight|lineHeight|letterSpacing)$/, "$1") ?? null

/** Words for a set of style changes: the first one, and how many more. */
function sayStyles(name: string, outcomes: StyleOutcome[]): EditResult["say"] {
  const [first] = outcomes
  if (!first) return { subject: name, from: null, to: null }
  // “Badge Text” already says text, so its “text size” is just its size
  const words = /\btext$/i.test(name) ? propWords(first.prop).replace(/^text /, "") : propWords(first.prop)
  const subject = first.sheet && first.everywhere > 1 ? `${first.sheet} (${first.everywhere} places) ${propWords(first.prop)}` : `${name} ${words}`
  return { subject, from: tokenWords(first.from), to: tokenWords(first.to), more: outcomes.length - 1 }
}

/** A finished sentence for the history. */
export function sentenceOf(say: EditResult["say"]): string {
  if (say.verb !== undefined) return say.subject
  const more = say.more ? ` and ${say.more} more` : ""
  if (say.on) {
    const subject = say.subject.charAt(0).toUpperCase() + say.subject.slice(1)
    return say.to === null ? `Removed ${say.subject}${more} from ${say.on} elements` : `${subject} ${say.to}${more} on ${say.on} elements`
  }
  if (say.to === null) return `Removed ${say.subject}${more}`
  return say.from === null ? `${say.subject} ${say.to}${more}` : `${say.subject} ${say.from} → ${say.to}${more}`
}
