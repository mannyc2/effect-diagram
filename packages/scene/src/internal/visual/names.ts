/**
 * Names: which laid-out node a ref names, as seen from somewhere in the tree. A name bound under `qualify(p)` is
 * `p.name`; from inside the same prefix it is found by its short name too (the innermost prefix first). A `localize`d
 * subtree's names are seen only from inside it.
 */
import * as Array from "effect/Array"
import * as String from "effect/String"
import { fail, nameOf } from "./arrange.ts"
import { holds, type Laid, qualified } from "./laid.ts"

/** The nodes of a subtree by name, as seen from `from`: sealed subtrees that do not hold it are closed. */
export type Index = ReadonlyMap<string, ReadonlyArray<Laid>>

/**
 * Indexes a subtree's names (its root's own left out when `withRoot` is false), as seen from `from` (from outside the
 * subtree when none). A sealed node shows its own names and closes over the rest unless it holds `from`: the subtree's
 * root too, so a localized visual prepared on its own shows nothing inside it.
 */
export const index = (root: Laid, from: Laid | undefined, withRoot: boolean): Index => {
  const out = new Map<string, Array<Laid>>()
  const add = (key: string, l: Laid) => {
    const list = out.get(key)
    if (list === undefined) out.set(key, [l])
    else if (!list.includes(l)) list.push(l)
  }
  const visit = (l: Laid, top: boolean) => {
    if (!top || withRoot) {
      for (const n of l.names) add(n, l)
      if (l.ownId !== undefined && !l.names.includes(l.ownId)) add(`#${l.ownId}`, l)
    }
    if (l.sealed && (from === undefined || !holds(l, from))) return
    for (const c of l.children) visit(c, false)
  }
  visit(root, true)
  return out
}

/** The names a short name may be from inside a prefix: the innermost first. */
export const candidates = (prefix: string, name: string): ReadonlyArray<string> => {
  const parts = prefix === "" ? [] : String.split(prefix, ".")
  return [
    ...Array.makeBy(parts.length, (i) => qualified(Array.join(Array.take(parts, parts.length - i), "."), name)),
    name
  ]
}

/** The node a name names from inside a prefix, if exactly one. */
export const find = (idx: Index, prefix: string, name: string): Laid | "ambiguous" | undefined => {
  for (const key of candidates(prefix, name)) {
    const found = idx.get(key)
    if (found !== undefined && found.length > 0) return found.length === 1 ? found[0] : "ambiguous"
  }
  return undefined
}

/** The node a ref names, or `Unresolved`. */
export const resolve = (idx: Index, prefix: string, name: string, owner: string): Laid => {
  const found = find(idx, prefix, name)
  if (found === "ambiguous") return fail("Unresolved", name, [], [owner], `"${name}" names more than one node`)
  if (found === undefined) return fail("Unresolved", name, [], [owner], `no node is bound to "${name}" here`)
  return found
}

/** What to call a node in a diagnostic. */
export const call = nameOf
