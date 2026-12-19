/**
 * Whether a drag in hand survives changes that land under it (spec 04 §3.2): a pure decision over what the changes
 * write (φ(E)), what the shown choice writes and reads (φ ∪ ρ), and what the spec read to list its choices (σ).
 * `Abort` when the held part is gone or the changes touch the shown choice; `Regenerate` when they touch what the spec
 * read (the choices are listed again at the pointer, the session kept); otherwise `Rebase`, keeping the choices the
 * changes leave alone.
 *
 * A pointer is a list of tokens, and a collection's member is named by its key wherever it stands: `@b` for node b, so
 * `/nodes/1/label` written while b stood second is `/nodes/@b/label`. A change of a collection's members (one added or
 * taken, or one known by another key since) also writes its membership, `#`, and the keys that came or went. Two
 * pointers overlap when, token by token, one is the other's head: equal tokens meet, and a membership meets a membership
 * or a position (an array that is no collection keeps its positions), never a member named by its key.
 *
 * What the changes write is read from the board's landed operations (`Landed`: positions, each as its operation found
 * the document), walked from the model the drag's actions apply to; a choice's patch names parts by id against that
 * model and is resolved the way `Patch.apply` resolves it. A collection whose members are known by their places alone
 * (keys `#0`, `#1`) has no member a change leaves where it was once its membership changes: the whole of it is written.
 *
 * ρ, what a choice reads beyond its writes: the held part, and its collection's membership when the choice places it
 * among its siblings (`order`). Patch has no test operations, so a choice reads nothing more. σ, what the spec read to
 * list its choices: every collection's membership, and the held part.
 *
 * Salvaged from `v2/p4-board`, which never exported it, its pointers named by ids: internal, the board's `decide` for
 * `Session.rebase` (`decider`).
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as Observe from "@effect-diagram/doc/Observe"
import * as Part from "@effect-diagram/doc/Part"
import * as Patch from "@effect-diagram/doc/Patch"
import type * as Drag from "@effect-diagram/drag/Drag"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import { applyPlain, encoded, modelPositions } from "./positions.ts"

/** A pointer as its tokens. */
export type Pointer = ReadonlyArray<string>

/** What a choice touches: the pointers it writes, and those it reads beyond its writes (ρ). */
export interface Footprint {
  readonly writes: ReadonlyArray<Pointer>
  readonly reads: ReadonlyArray<Pointer>
}

/** What the decision sees when changes land under a drag in hand, every pointer named by ids. */
export interface Seen {
  /** What the changes write (φ(E)). */
  readonly written: ReadonlyArray<Pointer>
  /** Whether they took the held part away. */
  readonly deleted: boolean
  /** The choice shown, if any: what a drop would land now. */
  readonly shown: Option.Option<Footprint>
  /** What the spec read to list its choices (σ). */
  readonly support: ReadonlyArray<Pointer>
  /** Every choice the spec listed, in its order: what `Rebase.keep` indexes. */
  readonly choices: ReadonlyArray<Footprint>
}

/** The decision: end the drag, list its choices again, or keep it with the choices the changes leave alone. */
export type Decision =
  | { readonly _tag: "Abort"; readonly reason: "deleted" | "conflict" }
  | { readonly _tag: "Regenerate" }
  | { readonly _tag: "Rebase"; readonly keep: ReadonlyArray<number> }

const { $is: isDecision, $match: matchDecision } = /*#__PURE__*/ Data.taggedEnum<Decision>()
const isAbort = /*#__PURE__*/ isDecision("Abort")

/** What a decision's wide event says of it beside its name: why it ended the drag, or how many choices it kept. */
const saidOf = /*#__PURE__*/ matchDecision({
  Abort: (abort) => ({ reason: abort.reason }),
  Regenerate: () => ({}),
  Rebase: (rebase) => ({ kept: rebase.keep.length })
})

/** A decision from what it sees: the board's is `decide`, and a test plants another. */
export type Rule = (seen: Seen) => Decision

const MEMBERSHIP = "#"
const NAMED = "@"

const isPosition = (token: string): boolean => token === "-" || /^\d+$/.test(token)

/** Whether two tokens at one depth meet: equal, or a membership against a position or a membership. */
const meets = (a: string, b: string): boolean =>
  a === b || (a === MEMBERSHIP && (isPosition(b) || b === MEMBERSHIP)) || (b === MEMBERSHIP && isPosition(a))

/** Whether two pointers overlap: token by token they meet as far as the shorter goes (one is the other's head). */
export const overlaps = (p: Pointer, q: Pointer): boolean => {
  const n = Math.min(p.length, q.length)
  for (let i = 0; i < n; i++) {
    const [a, b] = [p[i], q[i]]
    if (a === undefined || b === undefined || !meets(a, b)) return false
  }
  return true
}

const anyOverlap = (as: ReadonlyArray<Pointer>, bs: ReadonlyArray<Pointer>): boolean =>
  Array.some(as, (a) => Array.some(bs, (b) => overlaps(a, b)))

/** Whether what the changes write touches what a choice writes or reads. */
const touches = (written: ReadonlyArray<Pointer>, choice: Footprint): boolean =>
  anyOverlap(written, choice.writes) || anyOverlap(written, choice.reads)

/** Spec 04 §3.2's rule: the board's. */
export const decide: Rule = (seen) => {
  if (seen.deleted) return { _tag: "Abort", reason: "deleted" }
  if (Option.exists(seen.shown, (shown) => touches(seen.written, shown))) return { _tag: "Abort", reason: "conflict" }
  if (anyOverlap(seen.written, seen.support)) return { _tag: "Regenerate" }
  const keep = Array.filterMap(seen.choices, (c, i) => (touches(seen.written, c) ? Result.failVoid : Result.succeed(i)))
  return { _tag: "Rebase", keep }
}

type Keyings = ReadonlyArray<Part.Keying>

/** A pointer's tokens, a trailing `-` as the length of the array it appends to in `doc`. */
const tokensIn = (doc: unknown, path: string): Array<string> => {
  const tokens = Option.getOrElse(Part.tokens(path), (): Array<string> => [])
  const last = tokens.length - 1
  const parent = Part.valueAt(doc, tokens.slice(0, -1))
  if (tokens[last] === "-" && Array.isArray(parent)) tokens[last] = String(parent.length)
  return tokens
}

/** Whether a member is known by its place alone: it has no id and no ends. */
const byPlace = (key: string): boolean => /^#\d+$/.test(key)

/** One operation's pointers as it found `before` and left `after`, each member named by its key. */
const pointersOf = (colls: Keyings, before: unknown, after: unknown, op: Patch.Operation): ReadonlyArray<Pointer> => {
  const tokens = tokensIn(before, op.path)
  const joins = op.op !== "replace" && Array.isArray(Part.valueAt(before, tokens.slice(0, -1)))
  const [head = "", slot, ...rest] = tokens
  const coll = Array.findFirst(colls, (c) => c.key === head)
  const at: Pointer = Option.isSome(coll) && slot !== undefined
    ? [head, NAMED + named(coll.value, before, after, op, slot, rest.length === 0), ...rest]
    : tokens
  const own = joins ? [at, [...at.slice(0, -1), MEMBERSHIP]] : [at]
  if (Option.isNone(coll) || slot === undefined) return own
  const [was, now] = [
    Part.keysOf(Part.elementsOf(before, head), coll.value),
    Part.keysOf(Part.elementsOf(after, head), coll.value)
  ]
  const came = [...Array.difference(was, now), ...Array.difference(now, was)]
  if (came.length === 0) return own
  if (Array.some([...was, ...now], byPlace)) return [[head]]
  return [...own, [head, MEMBERSHIP], ...Array.map(came, (key): Pointer => [head, NAMED + key])]
}

/** The key of the member an operation's slot names: an added member's after it, any other's before. */
const named = (
  coll: Part.Keying,
  before: unknown,
  after: unknown,
  op: Patch.Operation,
  slot: string,
  whole: boolean
): string => {
  if (!/^\d+$/.test(slot)) return slot
  const doc = op.op === "add" && whole ? after : before
  return Part.keysOf(Part.elementsOf(doc, coll.key), coll)[Number(slot)] ?? slot
}

/** The pointers a patch of positions writes, each member named by its key, walked operation by operation from `doc`. */
const walk = (colls: Keyings, doc: unknown, patch: Patch.Patch): Array<Pointer> => {
  let at = doc
  return Array.flatMap(patch, (op) => {
    const before = at
    const next = applyPlain(before, [op])
    if (Result.isSuccess(next)) at = next.success
    return pointersOf(colls, before, at, op)
  })
}

/** A change landed under a drag in hand: its operations, each path a position as the operation found it. */
export interface Edit {
  readonly ops: Patch.Patch
}

/** A change made on `before` as the board records it once it lands (`Landed`): its operations as positions. */
export const edited = <M, E>(diagram: Diagram.Diagram<M, E>, before: M, patch: Patch.Patch): Edit => ({
  ops: modelPositions(diagram, before, patch)
})

/** What the board knows when changes land under a drag in hand. */
export interface Landing<M, E> {
  /** The board's diagram: its collections, as its parts are keyed. */
  readonly diagram: Diagram.Diagram<M, E>
  /** The held part's key (`nodes/b`). */
  readonly part: string
  /** The model the drag's actions apply to: its press's, or the last rebase's. */
  readonly origin: M
  /** The changes landed since, oldest first. */
  readonly edits: ReadonlyArray<Edit>
  /** The model they left. */
  readonly after: M
}

/** What the decision sees: the changes landed and what the drag held, named by ids against the drag's model. */
export const seen = <M, E>(landing: Landing<M, E>, held: Drag.Held<Diagram.Choice>): Seen => {
  const { diagram, origin } = landing
  const colls = diagram.collections
  const doc = encoded(diagram, origin)
  const ref = Part.fromKey(landing.part)
  const member = Option.filter(ref, (r) => Array.some(colls, (c) => c.key === r.collection))
  const part = Option.match(ref, {
    onNone: (): Pointer => [],
    onSome: (r): Pointer => [r.collection, Option.isSome(member) ? NAMED + r.id : r.id]
  })
  const siblings = Option.toArray(Option.map(member, (r): Pointer => [r.collection, MEMBERSHIP]))
  const footprint = (choice: Diagram.Choice): Footprint => ({
    writes: walk(colls, doc, Result.getOrElse(Patch.resolve(diagram)(origin, choice.patch), () => choice.patch)),
    reads: choice.gesture === "order" ? [part, ...siblings] : [part]
  })
  const after = encoded(diagram, landing.after)
  return {
    written: walk(colls, doc, Array.flatMap(landing.edits, (e) => e.ops)),
    deleted: Option.exists(
      member,
      (r) => Part.indexOf(colls, doc, r.collection, r.id) >= 0 && Part.indexOf(colls, after, r.collection, r.id) < 0
    ),
    shown: Option.map(held.shown, footprint),
    support: [...Array.map(colls, (c): Pointer => [c.key, MEMBERSHIP]), part],
    choices: Array.map(held.choices, footprint)
  }
}

/**
 * A decision as its wide event (`board/conflict`, `Observe.WIDE`) says it: the decision and why, the choices it kept,
 * and the footprints it read (the pointers the changes wrote, the spec read, the shown choice writes and reads).
 */
const decided = <M, E>(landing: Landing<M, E>, s: Seen, decision: Decision): Observe.Event => ({
  _tag: "WideEvent",
  unit: "board/conflict",
  ok: !isAbort(decision),
  fields: {
    decision: decision._tag,
    ...saidOf(decision),
    part: landing.part,
    edits: landing.edits.length,
    written: s.written.length,
    support: s.support.length,
    choices: s.choices.length,
    deleted: s.deleted,
    ...Option.match(s.shown, {
      onNone: () => ({}),
      onSome: (shown) => ({ shownWrites: shown.writes.length, shownReads: shown.reads.length })
    })
  }
})

/**
 * The board's `decide` for `Session.rebase`: what the drag held read against the changes landed under it. Each
 * decision is said to `sink`, where it takes `Observe.WIDE` (`decided`).
 */
export const decider =
  <M, E>(landing: Landing<M, E>, rule: Rule = decide, sink?: Observe.Sink) =>
  (held: Drag.Held<Diagram.Choice>): Decision => {
    const s = seen(landing, held)
    const decision = rule(s)
    if (sink !== undefined && (sink.mask & Observe.WIDE) !== 0) sink.emit(decided(landing, s, decision))
    return decision
  }
