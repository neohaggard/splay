import type * as t from "@babel/types"
import { endOf, startOf, walk, type Node } from "../source/ast.ts"
import { TextPatch } from "../source/patch.ts"
import type { SourceFile } from "../source/source-file.ts"

/** A name to import: `{ View } from "react-native"`, a default import when `imported` is `default`, or everything when it is `*`. */
export interface ImportRequest { source: string; imported: string; local?: string }

/** Adds and removes imports as text, in the style of the ones already there. Each method returns the new source. */
export const ImportWriter = {
  /** Makes a name available, reusing an existing import of the same module. The caller checks that the name is free. */
  add(file: SourceFile, request: ImportRequest): string {
    const { quote, eol, semicolons } = file.conventions()
    const local = request.local ?? (request.imported === "default" ? "Imported" : request.imported)
    const specifier = local === request.imported ? local : `${request.imported} as ${local}`
    const patch = new TextPatch(file.text)
    const same = file.imports().find((node) => node.source.value === request.source && node.importKind !== "type" && !node.specifiers.some((item) => item.type === "ImportNamespaceSpecifier"))

    if (same && request.imported !== "default" && request.imported !== "*") {
      const named = same.specifiers.filter((item): item is t.ImportSpecifier => item.type === "ImportSpecifier")
      const last = named.at(-1)
      if (last) {
        // Keep an alphabetical list alphabetical, which a single name is; otherwise add at the end
        const names = named.map((item) => file.raw(item))
        const sorted = names.every((name, index) => index === 0 || compare(names[index - 1] as string, name) <= 0)
        const before = sorted ? named.find((item) => compare(file.raw(item), specifier) > 0) : undefined
        const ownLine = !file.text.slice(file.lineStart(startOf(last)), startOf(last)).trim()
        if (before) patch.insert(startOf(before), ownLine ? `${specifier},${eol}${file.indentAt(startOf(before))}` : `${specifier}, `)
        else patch.insert(endOf(last), ownLine ? `,${eol}${file.indentAt(startOf(last))}${specifier}` : `, ${specifier}`)
        return patch.apply()
      }
      const only = same.specifiers[0]
      if (only) return patch.insert(endOf(only), `, { ${specifier} }`).apply()
    }

    // A new line after the last import of its kind: packages before the project's own files
    const statement = `import ${request.imported === "*" ? `* as ${local}` : request.imported === "default" ? local : `{ ${specifier} }`} from ${quote}${request.source}${quote}${semicolons ? ";" : ""}`
    const imports = file.imports()
    const last = imports.at(-1)
    if (last) {
      const own = (source: string): boolean => /^[.~]|^@\/|^#/.test(source)
      const kin = imports.findLast((node) => own(node.source.value) === own(request.source) && node.specifiers.length > 0) ?? (own(request.source) ? last : undefined)
      if (kin) return patch.insert(endOf(kin), `${eol}${statement}`).apply()
      const first = imports.find((node) => node.specifiers.length > 0) ?? last
      return patch.insert(startOf(first), `${statement}${eol}`).apply()
    }
    const directive = file.ast.program.directives.at(-1)
    const at = directive ? endOf(directive) : (file.ast.program.interpreter ? endOf(file.ast.program.interpreter) : 0)
    return patch.insert(at, at ? `${eol}${eol}${statement}` : `${statement}${eol}${eol}`).apply()
  },

  /** Removes the named imports, if nothing in the file uses them any more. */
  prune(file: SourceFile, names: Iterable<string>): string {
    const wanted = new Set(names)
    const patch = new TextPatch(file.text)
    for (const node of file.imports()) {
      const gone = node.specifiers.filter((item) => wanted.has(item.local.name) && file.references(item.local.name).length === 0)
      if (!gone.length) continue
      const kept = node.specifiers.filter((item) => !gone.includes(item))
      if (!kept.length) {
        // The whole statement, with its line
        const from = file.lineStart(startOf(node))
        const alone = !file.text.slice(from, startOf(node)).trim() && !file.text.slice(endOf(node), file.lineEnd(endOf(node))).trim()
        patch.remove(alone ? from : startOf(node), alone ? file.lineEnd(endOf(node)) : endOf(node))
        continue
      }
      this.removeSpecifiers(file, node, gone, kept, patch)
    }
    return patch.apply()
  },

  /** Takes some names out of an import that keeps others. */
  removeSpecifiers(file: SourceFile, node: t.ImportDeclaration, gone: Node[], kept: Node[], patch: TextPatch): void {
    const named = node.specifiers.filter((item) => item.type === "ImportSpecifier")
    const keptNamed = named.filter((item) => kept.includes(item))
    const main = node.specifiers.find((item) => item.type !== "ImportSpecifier")
    if (named.length && !keptNamed.length && main) {
      // import React, { useState } → import React
      const close = file.text.indexOf("}", endOf(named.at(-1) as Node)) + 1
      patch.remove(endOf(main), close)
      return
    }
    if (main && gone.includes(main)) patch.remove(startOf(main), file.text.indexOf("{", endOf(main)))
    for (let at = 0; at < named.length; at++) {
      const item = named[at] as Node
      if (!gone.includes(item)) continue
      // One per line: take the line
      const comma = file.text.slice(endOf(item)).match(/^\s*,/)?.[0].length ?? 0
      const end = endOf(item) + comma
      if (!file.text.slice(file.lineStart(startOf(item)), startOf(item)).trim() && !file.text.slice(end, file.lineEnd(end)).trim()) {
        patch.remove(file.lineStart(startOf(item)), file.lineEnd(end))
        const previous = named[at - 1]
        if (at === named.length - 1 && comma === 0 && previous && !gone.includes(previous)) patch.remove(endOf(previous), file.text.indexOf(",", endOf(previous)) + 1)
        continue
      }
      // On one line: take neighbours that go too in one cut
      const first = at
      while (named[at + 1] && gone.includes(named[at + 1] as Node)) at++
      const next = named[at + 1]
      if (next) patch.remove(startOf(item), startOf(next))
      else if (first > 0) patch.remove(endOf(named[first - 1] as Node), endOf(named[at] as Node))
    }
  },
}

/** Names a piece of code reads, with where each is read. */
export function namesUsed(file: SourceFile, node: Node): Map<string, Node> {
  const names = new Map<string, Node>()
  walk(node, (inner) => {
    if ((inner.type === "Identifier" || inner.type === "JSXIdentifier") && file.isReference(inner) && !names.has(inner.name)) names.set(inner.name, inner)
  })
  return names
}

/** The order import lists are usually sorted in: ignoring case, and ignoring `type`. */
function compare(a: string, b: string): number {
  const bare = (name: string): string => name.replace(/^type\s+/, "").toLowerCase()
  return bare(a) < bare(b) ? -1 : bare(a) > bare(b) ? 1 : 0
}
