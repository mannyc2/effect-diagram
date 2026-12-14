/**
 * Whether a drag in hand survives an edit that lands under it (spec 04 §3.2): a pure decision over the pointers the
 * edit writes, the pointers the drag's shown state writes and reads, and the pointers its spec read to list its
 * choices. `Abort` when the edit deletes the held part or writes what the shown state touches; `Regenerate` when it
 * writes what the spec read (the choices are listed again at the pointer, the session kept); otherwise `Rebase`,
 * keeping the choices the edit leaves alone.
 *
 * A pointer is a list of RFC 6901 tokens. A change of a collection's members (`add`, `remove`) also writes
 * the collection's membership, `#` in place of the member: it overlaps every position in that collection, and no
 * member named by id (a keyed record, or an `OrderKey`-ordered list that writes one field to reorder).
 *
 * @since 1.0.0
 */
import * as Part from "@effect-diagram/doc/Part"
import type * as Patch from "@effect-diagram/doc/Patch"
import * as Array from "effect/Array"
import * as Option from "effect/Option"

/** A pointer as its tokens. */
export type Pointer = ReadonlyArray<string>

/** What a drag in hand gives the decision. */
export interface Held {
  /** The pointer of the held part in the model, as it stood when the drag began. */
  readonly part: Pointer
  /** The patch of the state on screen: what a drop would land now. */
  readonly shown: Patch.Patch
  /** The pointers the shown state depends on beyond its own writes and the held part's subtree. */
  readonly reads?: ReadonlyArray<Pointer> | undefined
  /** The pointers the spec read to list its choices (a Kanban's columns, say). */
  readonly support?: ReadonlyArray<Pointer> | undefined
  /** The choices the spec listed, each as the patch it lands. */
  readonly choices?: ReadonlyArray<Patch.Patch> | undefined
}

/** The decision: end the drag, list its choices again, or keep it with the choices the edit leaves alone. */
export type Decision =
  | { readonly _tag: "Abort"; readonly reason: "deleted" | "conflict" }
  | { readonly _tag: "Regenerate" }
  | { readonly _tag: "Rebase"; readonly keep: ReadonlyArray<number> }

const MEMBERSHIP = "#"

const isPosition = (token: string): boolean => token === "-" || /^\d+$/.test(token)

const tokensOf = (pointer: string): Pointer => Option.getOrElse(Part.tokens(pointer), (): Pointer => [])

/** Whether two tokens at one depth meet: equal, or a membership against a position or a membership. */
const meets = (a: string, b: string): boolean =>
  a === b || (a === MEMBERSHIP && (isPosition(b) || b === MEMBERSHIP)) || (b === MEMBERSHIP && isPosition(a))

/** Whether two pointers overlap: token by token they meet as far as the shorter goes (one is the other's prefix). */
export const overlaps = (p: Pointer, q: Pointer): boolean => {
  const n = Math.min(p.length, q.length)
  for (let i = 0; i < n; i++) {
    const [a, b] = [p[i], q[i]]
    if (a === undefined || b === undefined || !meets(a, b)) return false
  }
  return true
}

const membership = (path: Pointer): Pointer => [...path.slice(0, -1), MEMBERSHIP]

/** The pointers a patch writes: each operation's path, and the membership of a collection it adds to or takes from. */
export const writes = (patch: Patch.Patch): ReadonlyArray<Pointer> =>
  Array.flatMap(patch, (op): ReadonlyArray<Pointer> => {
    const path = tokensOf(op.path)
    return op.op === "replace" ? [path] : [path, membership(path)]
  })

/**
 * The pointers a patch reads beyond its writes: where an operation reaches through a position (`/nodes/3/label`), the
 * membership of that collection, since a member added or taken before it moves what the position names.
 */
export const reads = (patch: Patch.Patch): ReadonlyArray<Pointer> =>
  Array.flatMap(patch, (op): ReadonlyArray<Pointer> => {
    const path = tokensOf(op.path)
    return Array.flatMap(path, (token, i): ReadonlyArray<Pointer> =>
      i < path.length - 1 && isPosition(token) ? [[...path.slice(0, i), MEMBERSHIP]] : [])
  })

const anyOverlap = (as: ReadonlyArray<Pointer>, bs: ReadonlyArray<Pointer>): boolean =>
  Array.some(as, (a) => Array.some(bs, (b) => overlaps(a, b)))

/** Whether the edit removes the held part, or removes or replaces what holds it. */
const deletes = (edit: Patch.Patch, part: Pointer): boolean =>
  Array.some(edit, (op) => {
    const path = tokensOf(op.path)
    return path.length <= part.length && overlaps(path, part) &&
      (op.op === "remove" || (op.op === "replace" && path.length < part.length))
  })

/** The decision for a drag in hand when `edit` lands under it. */
export const decide = (edit: Patch.Patch, held: Held): Decision => {
  const written = writes(edit)
  if (deletes(edit, held.part)) return { _tag: "Abort", reason: "deleted" }
  const touched = [held.part, ...writes(held.shown), ...reads(held.shown), ...(held.reads ?? [])]
  if (anyOverlap(written, touched)) return { _tag: "Abort", reason: "conflict" }
  if (anyOverlap(written, held.support ?? [])) return { _tag: "Regenerate" }
  const keep: Array<number> = []
  Array.forEach(held.choices ?? [], (choice, i) => {
    if (!anyOverlap(written, [...writes(choice), ...reads(choice)])) keep.push(i)
  })
  return { _tag: "Rebase", keep }
}
