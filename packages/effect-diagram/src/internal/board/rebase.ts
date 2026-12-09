/**
 * A change's next model or look, and a patch made against an older version moved past the changes landed since: a
 * position shifts past the adds and removes before it, a path that names a part by its id stays as written.
 */
import * as Array from "effect/Array"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Look from "../../Look.ts"
import * as Patch from "../../Patch.ts"
import type * as Problem from "../../Problem.ts"
import * as Keys from "../model/keys.ts"
import * as Plain from "../model/patch.ts"
import type { State } from "./boardTypes.ts"
import { invalid, issue, type Live, type Moved } from "./live.ts"

/** The patch that puts a look back: each top-level field as it was. */
const lookBack = (before: Keys.Rec, after: Keys.Rec): Patch.Patch =>
  Array.flatMap([...new Set([...Record.keys(before), ...Record.keys(after)])], (k): Patch.Patch => {
    const path = `/${Keys.escape(k)}`
    if (Keys.same(before[k], after[k])) return []
    if (before[k] === undefined) return [{ op: "remove", path }]
    return [{ op: after[k] === undefined ? "add" : "replace", path, value: Keys.toJson(before[k]) }]
  })

type Applied<M> =
  | {
    readonly model: M
    readonly look: Look.Look
    readonly undo: Patch.Patch
  }
  | { readonly problems: ReadonlyArray<Problem.Problem>; readonly error: Problem.DiagramError }

/** The next model or look and its inverse, or the problems that refuse it. */
export const apply = <M, E>(
  live: Live<M, E>,
  s: State<M>,
  target: "model" | "look",
  patch: Patch.Patch
): Applied<M> => {
  if (target === "model") {
    const applied = Patch.apply(live.diagram)(s.model, patch)
    if (Result.isFailure(applied)) {
      const reason = applied.failure.reason
      return { problems: reason._tag === "TooLarge" ? [] : reason.problems, error: applied.failure }
    }
    const undo = Result.getOrElse(Patch.invert(live.diagram)(s.model, patch), () => [])
    return { model: applied.success, look: s.look, undo }
  }
  const r = Plain.apply([], s.look, patch)
  const look = "doc" in r && isLook(r.doc) ? r.doc : undefined
  if (look === undefined || !Keys.isRec(look) || !Keys.isRec(s.look)) {
    const msg = "the look patch does not apply"
    return { problems: [issue(msg)], error: invalid(msg) }
  }
  return { model: s.model, look, undo: lookBack(s.look, look) }
}
const isLook = /*#__PURE__*/ Schema.is(Look.schema)

const isIndex = (token: string | undefined): boolean => token !== undefined && /^\d+$/.test(token)

const shiftIndex = (add: boolean, j: number, n: number, insert: boolean, after: boolean): number =>
  add ? j + (j > n || (j === n && (!insert || after)) ? 1 : 0) : j === n && !insert ? -1 : j - (j > n ? 1 : 0)

/**
 * `a` moved past `b`, both made against one document: a position on the array `b` adds to or removes from shifts
 * (an insert at `b`'s own position goes after it when `after`); undefined when `b` removed or replaced an ancestor
 * of what `a` reaches.
 */
const past = (a: Moved, b: Moved, after: boolean): Moved | undefined => {
  const d = b.path.length - 1
  const k = b.path[d]
  const t = a.path[d]
  if (k === undefined || t === undefined || Array.some(b.path, (x, i) => i < d && x !== a.path[i])) {
    return a
  }
  if (b.op === "replace") return b.path.length < a.path.length && t === k ? undefined : a
  const insert = a.op === "add" && a.path.length === b.path.length
  if (!isIndex(k) || !isIndex(t)) return b.op === "remove" && t === k && !insert ? undefined : a
  const j = Number(t)
  const to = shiftIndex(b.op === "add", j, Number(k), insert, after)
  return to < 0 ? undefined : to === j ? a : { op: a.op, path: Array.map(a.path, (x, i) => (i === d ? String(to) : x)) }
}

/** What a patch on the target is written against: the encoded model and its collections, or the look. */
export const docOf = <M, E>(live: Live<M, E>, s: State<M>, target: "model" | "look") =>
  target === "look" ? { colls: [], doc: s.look } : {
    colls: live.diagram.collections,
    doc: Result.getOrElse(Schema.encodeUnknownResult(live.diagram)(s.model), () => s.model)
  }

/**
 * A patch made against version `base`, moved past the changes landed since. A path naming a part by its id is kept
 * as written (an id names the part wherever it moved); a position shifts past the adds and removes before it.
 */
export const since = <M, E>(
  live: Live<M, E>,
  s: State<M>,
  target: "model" | "look",
  patch: Patch.Patch,
  base = s.version
): Patch.Patch | { readonly at: string; readonly message: string } => {
  if (!Number.isInteger(base) || base < 0) return { at: "", message: `invalid base version ${base}` }
  if (base === s.version) return patch
  if (base > s.version) return { at: "", message: `made against version ${base}, past the board's ${s.version}` }
  const later = Array.filter(live.landed, (l) => l.version > base)
  if (later.length < s.version - base) return { at: "", message: `made against version ${base}, older than kept` }
  const { colls, doc } = docOf(live, s, target)
  const byId = ([head = "", token]: ReadonlyArray<string>) =>
    token !== undefined && Array.some(colls, (c) => c.key === head) &&
    (!isIndex(token) || Keys.indexOf(colls, doc, head, token) >= 0)
  const made = Array.map(patch, (op): Moved => ({ op: op.op, path: Keys.tokens(op.path) }))
  const ops = [...made]
  const theirs = Array.filter(later, (l) => l.target === target)
  for (const landed of Array.flatMap(theirs, (l) => l.ops)) {
    let b: Moved | undefined = landed
    for (let i = 0; i < ops.length && b !== undefined; i++) {
      const a = ops[i]
      if (a === undefined || byId(a.path)) continue
      const moved = past(a, b, true)
      if (moved === undefined) return { at: patch[i]?.path ?? "", message: "removed by a change since its version" }
      b = past(b, a, false)
      ops[i] = moved
    }
  }
  return Array.map(patch, (op, i) => {
    const moved = ops[i]
    return moved === undefined || moved === made[i] ? op : { ...op, path: Keys.pointer(moved.path) }
  })
}

/** A patch's paths as positions, each against the document as its operation finds it (resolving trailing `/-`). */
export const positions = (colls: ReadonlyArray<Keys.Coll>, doc: unknown, patch: Patch.Patch): Array<Moved> => {
  let at = doc
  return Array.map(patch, (op) => {
    const path = Keys.resolvePath(colls, at, op.path) ?? op.path
    const toks = Keys.tokens(path)
    if (op.op === "add" && toks[toks.length - 1] === "-") {
      const parent = Keys.valueAt(at, toks.slice(0, -1))
      if (Array.isArray(parent)) toks[toks.length - 1] = String(parent.length)
    }
    const r = Plain.apply([], at, [{ ...op, path }])
    if ("doc" in r) at = r.doc
    return { op: op.op, path: toks }
  })
}
