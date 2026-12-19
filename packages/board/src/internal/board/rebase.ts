/**
 * A change's next model or look, and a patch made against an older version moved past the changes landed since: a
 * position shifts past the adds and removes before it, a path that names a part by its id stays as written. Plain: each
 * reads the document a change was made on, as the change read it before its commit.
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as Part from "@effect-diagram/doc/Part"
import * as Patch from "@effect-diagram/doc/Patch"
import type * as Problem from "@effect-diagram/doc/Problem"
import * as Look from "@effect-diagram/scene/Look"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import type { BoardDoc } from "./boardTypes.ts"
import { invalid, issue, type Landed } from "./live.ts"
import { applyPlain, encoded, type On } from "./positions.ts"

type Rec = { readonly [key: string]: unknown }

/** The patch that puts a look back: each top-level field as it was (an undo; a pull's look, `EventLog.sync`). */
export const lookBack = (before: Rec, after: Rec): Patch.Patch =>
  Array.flatMap(Array.dedupe([...Record.keys(before), ...Record.keys(after)]), (k): Patch.Patch => {
    const path = Part.pointer([k])
    if (Patch.same(before[k], after[k])) return []
    if (before[k] === undefined) return [{ op: "remove", path }]
    return [{ op: after[k] === undefined ? "add" : "replace", path, value: Patch.toJson(before[k]) }]
  })

/** A patch applied: the next model and look, and the patch that puts them back. */
export interface Applied<M> {
  readonly model: M
  readonly look: Look.Look
  readonly undo: Patch.Patch
}

/** Why a patch is refused: its problems, and the error the change fails with. */
export interface Refusal {
  readonly problems: ReadonlyArray<Problem.Problem>
  readonly error: Problem.DiagramError
}

/** Whether a change was refused for going past a limit, with no problem of its own to say. */
const isTooLarge = /*#__PURE__*/ Data.taggedEnum<Problem.DiagramError["reason"]>().$is("TooLarge")

/** The next model or look and its inverse, or the problems that refuse it. */
export const apply = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  s: On<M>,
  target: "model" | "look",
  patch: Patch.Patch
): Applied<M> | Refusal => {
  if (target === "model") {
    const applied = Patch.apply(diagram)(s.model, patch)
    if (Result.isFailure(applied)) {
      const reason = applied.failure.reason
      return { problems: isTooLarge(reason) ? [] : reason.problems, error: applied.failure }
    }
    const undo = Result.getOrElse(Patch.invert(diagram)(s.model, patch), () => [])
    return { model: applied.success, look: s.look, undo }
  }
  const r = applyPlain(s.look, patch)
  const look = Result.isSuccess(r) && isLook(r.success) ? r.success : undefined
  if (look === undefined || !Predicate.isObject(look) || !Predicate.isObject(s.look)) {
    const msg = "the look patch does not apply"
    return { problems: [issue(msg)], error: invalid(msg) }
  }
  return { model: s.model, look, undo: lookBack(s.look, look) }
}
const isLook = /*#__PURE__*/ Schema.is(Look.Schema)

const isIndex = (token: string | undefined): boolean => token !== undefined && /^\d+$/.test(token)

/** What a patch on the target is written against: the encoded model and its collections, or the look. */
export const docOf = <M, E>(diagram: Diagram.Diagram<M, E>, s: On<M>, target: "model" | "look") =>
  target === "look" ? { colls: [], doc: s.look } : { colls: diagram.collections, doc: encoded(diagram, s.model) }

/**
 * Why a patch made against an older version cannot be moved onto the document: where, and why; `conflict` where a
 * change since removed what it names (the two changes conflict), not where its version is out of reach.
 */
export interface Unmoved {
  readonly at: string
  readonly message: string
  readonly conflict?: true | undefined
}

/**
 * A patch made against version `base`, moved past the changes landed since. A path naming a part by its id is kept
 * as written (an id names the part wherever it moved); a position shifts past the adds and removes before it.
 */
export const since = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  s: Pick<BoardDoc<M>, "model" | "look" | "version">,
  landed: ReadonlyArray<Landed>,
  target: "model" | "look",
  patch: Patch.Patch,
  base = s.version
): Patch.Patch | Unmoved => {
  if (!Number.isInteger(base) || base < 0) return { at: "", message: `invalid base version ${base}` }
  if (base === s.version) return patch
  if (base > s.version) return { at: "", message: `made against version ${base}, past the board's ${s.version}` }
  const later = Array.filter(landed, (l) => l.version > base)
  if (later.length < s.version - base) return { at: "", message: `made against version ${base}, older than kept` }
  const { colls, doc } = docOf(diagram, s, target)
  const byId = ([head = "", token]: ReadonlyArray<string>) =>
    token !== undefined && Array.some(colls, (c) => c.key === head) &&
    (!isIndex(token) || Part.indexOf(colls, doc, head, token) >= 0)
  const theirs = Array.filter(later, (l) => l.target === target)
  const over: Patch.Patch = Array.flatMap(theirs, (l) => l.ops)
  const options: Patch.RebaseOptions = { fixed: byId }
  const moved = Patch.rebase(patch, over, options)
  if (Option.isSome(moved)) return moved.value
  // The operation a change since removed: the shortest head of the patch that no longer rebases ends at it.
  const n = Array.findFirst(
    Array.range(1, Math.max(1, patch.length)),
    (k) => Option.isNone(Patch.rebase(Array.take(patch, k), over, options))
  )
  const at = Option.getOrElse(Option.flatMap(n, (k) => Option.map(Array.get(patch, k - 1), (op) => op.path)), () => "")
  return { at, message: "removed by a change since its version", conflict: true }
}
