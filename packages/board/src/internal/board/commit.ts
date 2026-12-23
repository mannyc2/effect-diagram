/**
 * A change to the board, made and committed (contract C4's commit core, spec 04 §3.3). What it lands is worked out
 * outside any transaction: the patch moved onto the document as it stands (`since`), the bindings' reactions landed in
 * it, the page's `accept`, the drawing. Then one `Effect.tx` compares the document's version with the one the change
 * was made on, replaces the document and its history, and tells the change on the bus. No lock is held across
 * `accept`, so two changes can contend: a loser made against a `base` is refused, one made against the document now is
 * made again on the new one. Whatever the transaction's exit, the state is published from what it left
 * (`committing`), so an interrupt anywhere leaves the state and the document agreeing and the board taking changes.
 *
 * Why no lock: `v2/p4-board` ran every commit under a `Semaphore(1)` with `accept` inside it, so its compare-and-set
 * could never contend, and a commit interrupted between its `TxRef` and its state left every later edit refused.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Patch from "@effect-diagram/doc/Patch"
import type * as Problem from "@effect-diagram/doc/Problem"
import type * as Transition from "@effect-diagram/morph/Transition"
import * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Context from "effect/Context"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Ref from "effect/Ref"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as TxPubSub from "effect/TxPubSub"
import * as TxQueue from "effect/TxQueue"
import * as TxRef from "effect/TxRef"
import { heldOf } from "../stage/hand.ts"
import type { ByTag } from "../stage/stageTypes.ts"
import { statusOf } from "./actor.ts"
import {
  type Author,
  type BatchOptions,
  type Binding,
  type BoardDoc,
  type Change,
  type Event,
  type History,
  isAcceptResult
} from "./boardTypes.ts"
import * as Histories from "./history.ts"
import * as Hlc from "./hlc.ts"
import {
  type Base,
  baseOf,
  type Commit,
  committing,
  docOf,
  draw,
  type Drawn,
  drawnScene,
  emit,
  invalid,
  issue,
  type Live,
  logged,
  type Outcome,
  type Prepared,
  tell
} from "./live.ts"
import * as Observed from "./observed.ts"
import { spanNow } from "./persistence.ts"
import { play } from "./play.ts"
import { encoded, type On, positions } from "./positions.ts"
import { type Applied, apply, type Refusal, since } from "./rebase.ts"

/**
 * How a landed change plays from the scene on screen: a transition's options (`play`), or a play of its own, given
 * the drawing and the model it lands on (a character's drop, `move.ts`).
 */
export type Landing<M> = Transition.TransitionOptions | ((scene: Scene.Scene, model: M) => Effect.Effect<void>)

/** The look a model is drawn in, as the pipeline paints it: the model's own `look` field over the look, and its type's. */
export const drawnIn = (look: Look.Look, model: unknown, type: string): Look.Look => {
  const own: unknown = Predicate.isObject(model) ? model["look"] : undefined
  return Look.forType(Predicate.isObject(own) ? Look.merge(look, own) : look, type)
}

/**
 * What a change asks for: a patch (an edit, an update, a restyle, a drop), the newest undo or redo step, or the newest
 * step since a mark undone for good (a bail).
 */
export type Request<M> =
  | {
    readonly _tag: "Do"
    readonly target: "model" | "look"
    /** The patch, made from the document as the change reads it; none when nothing changes. */
    readonly patch: (doc: BoardDoc<M>) => Option.Option<Patch.Patch>
    /** The version the patch was made against; none for the document as the change reads it. */
    readonly base: number | undefined
    readonly by: Author
    readonly motion?: Landing<M> | undefined
  }
  | { readonly _tag: "Undo" | "Redo" }
  | { readonly _tag: "Bail"; readonly name: string }
  | {
    /** Where other replicas' edits leave the document (`EventLog.sync`): a patch from it at `base`. */
    readonly _tag: "Pull"
    readonly target: "model" | "look"
    readonly patch: Patch.Patch
    readonly base: number
    readonly by: Author
  }

/** `Request` over any model, each tag its own variant (`Undo`, `Redo`), for its matchers. */
interface RequestOf extends Data.TaggedEnum.WithGenerics<1> {
  readonly taggedEnum: ByTag<Request<this["A"]>>
}

const { $is: isRequest, $match: matchRequest } = /*#__PURE__*/ Data.taggedEnum<RequestOf>()
const isDo = /*#__PURE__*/ isRequest("Do")

/** `Outcome` over any model, for its guards. */
interface OutcomeOf extends Data.TaggedEnum.WithGenerics<1> {
  readonly taggedEnum: Outcome<this["A"]>
}

const { $is: isOutcome } = /*#__PURE__*/ Data.taggedEnum<OutcomeOf>()
const isLanded = /*#__PURE__*/ isOutcome("Landed")
const isMoved = /*#__PURE__*/ isOutcome("Moved")

/** Whether the page took a change. */
const isAccepted = /*#__PURE__*/ isAcceptResult("Accept")

/** The boards whose `accept` the fiber runs: an edit of one made inside its own `accept` fails at once. */
class Accepting extends /*#__PURE__*/ Context.Reference<ReadonlyArray<object>>(
  "~effect-diagram/board/Accepting",
  { defaultValue: () => [] }
) {}

/** A batch running on a fiber (`Board.batch`): its board, how it keeps the history, the step a squash merges into. */
interface Batch {
  readonly live: object
  readonly history: BatchOptions["history"]
  into: number | undefined
}

/**
 * The batches the fiber is inside, innermost last: what a change reads to know how its history is kept. The fiber's
 * own, so a batch never groups another fiber's edits.
 */
class Batching extends /*#__PURE__*/ Context.Reference<ReadonlyArray<Batch>>(
  "~effect-diagram/board/Batching",
  { defaultValue: () => [] }
) {}

const refuse = <M, E>(
  live: Live<M, E>,
  patch: Patch.Patch,
  problems: ReadonlyArray<Problem.Problem>,
  error: Problem.DiagramError,
  by: Author
): Effect.Effect<never, Problem.DiagramError> =>
  Effect.andThen(tell(live, { _tag: "Refused", patch, problems, by }), Effect.fail(error))

const refuseFor = <M, E>(live: Live<M, E>, patch: Patch.Patch, message: string, at: string, by: Author) =>
  refuse(live, patch, [issue(message, at)], invalid(message, at), by)

/** A change made ready, and how it plays once landed; or nothing to change, at the version the document stands at. */
type Ready<M> =
  | { readonly _tag: "Ready"; readonly prepared: Prepared<M>; readonly motion: Landing<M> | undefined }
  | { readonly _tag: "Nothing"; readonly version: number }

const nothing = <M>(version: number): Ready<M> => ({ _tag: "Nothing", version })

/** `Ready` over any model, for its guards. */
interface ReadyOf extends Data.TaggedEnum.WithGenerics<1> {
  readonly taggedEnum: Ready<this["A"]>
}

const { $is: isReady } = /*#__PURE__*/ Data.taggedEnum<ReadyOf>()
const isMade = /*#__PURE__*/ isReady("Ready")
const isNothing = /*#__PURE__*/ isReady("Nothing")

/** The most rounds bindings react in after one edit: a rule set that never settles stops there. */
export const ROUNDS = 8

/** What the bindings change so they hold again on `model` (`Binding.react`): none when they all hold. */
const reactions = <M>(bindings: ReadonlyArray<Binding<M>>, model: M): Option.Option<Patch.Patch> => {
  const seen = new Set<string>()
  const ops: Array<Patch.Patch[number]> = []
  for (const b of bindings) {
    for (const fix of [b.react(model, b.from), b.react(model, b.to)]) {
      for (const op of Option.getOrElse(fix, (): Patch.Patch => [])) {
        const key = `${op.op} ${op.path}`
        if (!seen.has(key)) ops.push(op)
        seen.add(key)
      }
    }
  }
  return ops.length === 0 ? Option.none() : Option.some(ops)
}

type Reacted<M> = Applied<M> & { readonly patch: Patch.Patch }

/**
 * A model patch the check refuses only for references it leaves naming nothing (`dangling-ref`), which a binding may
 * mend (a node's delete, its edges kept attached): the patch applied unchecked and read loosely, the bindings'
 * reactions to what it leaves, and the two applied, checked, as one patch. The refusal stands where no binding reacts,
 * or the two together are refused too.
 */
const mended = <M, E>(live: Live<M, E>, s: On<M>, patch: Patch.Patch, refused: Refusal): Reacted<M> | Refusal => {
  const dangling = refused.problems.length > 0 && Array.every(refused.problems, (p) => p.code === "dangling-ref")
  if (!dangling || live.bindings.length === 0) return refused
  const raw = Patch.applyUnchecked(live.diagram)(encoded(live.diagram, s.model), patch)
  const loose = Result.isSuccess(raw) ? Schema.decodeUnknownResult(live.diagram.schema)(raw.success) : undefined
  if (loose === undefined || Result.isFailure(loose)) return refused
  const fix = reactions(live.bindings, loose.success)
  if (Option.isNone(fix)) return refused
  const whole = [...patch, ...fix.value]
  const next = apply(live.diagram, s, "model", whole)
  return "error" in next ? refused : { ...next, patch: whole }
}

/**
 * An edit with the bindings' reactions landed in it, round by round up to `ROUNDS`: one patch and one inverse, so the
 * edit and what it made the bindings do land in one commit and one undo step. (`v2/p4-board` landed each round as a
 * commit of its own and merged it into the edit's step only while the history was below its cap.) Each round the
 * bindings react in, a mend's too, is counted on the change's tally, where it keeps one.
 */
const reacted = <M, E>(
  live: Live<M, E>,
  s: On<M>,
  patch: Patch.Patch,
  first: Applied<M> | Refusal,
  tally: Observed.Tally | undefined
): Reacted<M> | Refusal => {
  const start = "error" in first ? mended(live, s, patch, first) : { ...first, patch }
  if ("error" in start) return start
  if (tally !== undefined && "error" in first) tally.rounds += 1
  let now: Reacted<M> = start
  for (let round = 0; round < live.rounds; round++) {
    const fix = reactions(live.bindings, now.model)
    if (Option.isNone(fix)) return now
    const next = apply(live.diagram, now, "model", fix.value)
    if ("error" in next) return next
    if (tally !== undefined) tally.rounds += 1
    now = { model: next.model, look: next.look, undo: [...next.undo, ...now.undo], patch: [...now.patch, ...fix.value] }
  }
  return now
}

/** The page's answer to a change, asked outside any transaction, the board marked on the fiber as accepting it. */
const vetted = <M, E>(live: Live<M, E>, change: Change<M>): Effect.Effect<void, Problem.DiagramError> =>
  Effect.gen(function*() {
    const accept = live.accept
    if (accept === undefined) return
    yield* Effect.filterOrElse(
      Effect.provideService(accept(change), Accepting, [...(yield* Accepting), live]),
      isAccepted,
      (answer) => refuseFor(live, change.patch, `the page refused the change: ${answer.reason}`, "", change.by)
    )
  })

/** The drawing of what a change lands: a model's from the scene before; a look's as `Look.affects` says. */
const drawnFor = <M, E>(
  live: Live<M, E>,
  base: Base<M>,
  target: "model" | "look",
  next: Applied<M>
): Effect.Effect<Drawn> => {
  const was = base.drawn
  const impact = target === "look" ? Look.affects(base.doc.look, next.look) : "layout"
  if (impact === "none") return Effect.succeed(was)
  if (impact === "paint") {
    return Effect.succeed({
      ...was,
      scene: Scene.repaint(was.scene, drawnIn(next.look, next.model, live.diagram.name))
    })
  }
  return Effect.map(
    draw(live, next.model, next.look, was.width, was.scene, true),
    (d): Drawn => ({ scene: d.scene, problems: d.problems, width: was.width })
  )
}

/** A patch put on the document: applied, asked of the page, drawn; refused where it does not apply or the page says no. */
const landing = <M, E>(
  live: Live<M, E>,
  base: Base<M>,
  target: "model" | "look",
  by: Author,
  [patch, applied]: readonly [Patch.Patch, Applied<M> | Refusal]
) =>
  Effect.gen(function*() {
    if ("error" in applied) return yield* refuse(live, patch, applied.problems, applied.error, by)
    const change: Change<M> = target === "model"
      ? { target, patch, by, next: applied.model }
      : { target, patch, by, next: applied.look }
    yield* vetted(live, change)
    return { ...applied, drawn: yield* drawnFor(live, base, target, applied) }
  })

/** A change ready to commit: what `landing` made of `patch`, and the history it leaves. */
const ready = <M, E>(
  live: Live<M, E>,
  base: Base<M>,
  [target, by, patch]: readonly ["model" | "look", Author, Patch.Patch],
  landed: Applied<M> & { readonly drawn: Drawn },
  history: Prepared<M>["history"],
  motion?: Landing<M>
): Ready<M> => ({
  _tag: "Ready",
  prepared: {
    base,
    target,
    patch,
    by,
    model: landed.model,
    look: landed.look,
    drawn: landed.drawn,
    ops: positions(live.diagram, base.doc, target, patch),
    history
  },
  motion
})

/** The history a change leaves: its step recorded, merged into its squash batch's own, or (ignored) as it was. */
const kept = <M, E>(live: Live<M, E>, step: Histories.Step, batch: Batch | undefined) => (h: History) =>
  Option.some(
    batch === undefined || batch.history === "record"
      ? Histories.record(h, step, live.cap)
      : batch.history === "squash"
      ? Histories.squash(h, batch.into, step, live.cap)
      : h
  )

/**
 * A patch made ready: moved onto the document from its base, the bindings' reactions landed in it. On the change's
 * tally, where it keeps one: moved past changes since its base, or refused for one of them.
 */
const doing = <M, E>(
  live: Live<M, E>,
  request: Extract<Request<M>, { readonly _tag: "Do" }>,
  base: Base<M>,
  batch: Batch | undefined,
  tally: Observed.Tally | undefined
) =>
  Effect.gen(function*() {
    const made = request.patch(base.doc)
    if (Option.isNone(made)) return nothing<M>(base.doc.version)
    const { target, by } = request
    const patch = since(live.diagram, base.doc, base.landed, target, made.value, request.base)
    if ("message" in patch) {
      if (tally !== undefined && patch.conflict === true) Observed.conflicted(tally)
      return yield* refuseFor(live, made.value, patch.message, patch.at, by)
    }
    if (tally !== undefined && patch !== made.value) tally.rebased = true
    const first = apply(live.diagram, base.doc, target, patch)
    const next: Reacted<M> | Refusal = target === "model"
      ? reacted(live, base.doc, patch, first, tally)
      : "error" in first
      ? first
      : { ...first, patch }
    const all = "error" in next ? patch : next.patch
    const landed = yield* landing(live, base, target, by, [all, next])
    const step: Histories.Step = { target, patch: all, inverse: landed.undo, by }
    return ready(live, base, [target, by, all], landed, kept(live, step, batch), request.motion)
  })

/** The newest undo step put back, or the newest redo step done again: its patch landed, the step moved across. */
const stepping = <M, E>(live: Live<M, E>, way: "Undo" | "Redo", base: Base<M>) =>
  Effect.gen(function*() {
    const h = base.doc.history
    const top = Array.last(way === "Undo" ? h.done : h.undone)
    if (Option.isNone(top)) return nothing<M>(base.doc.version)
    const entry = top.value
    const patch = way === "Undo" ? entry.inverse : entry.patch
    const landed = yield* landing(live, base, entry.target, "undo", [
      patch,
      apply(live.diagram, base.doc, entry.target, patch)
    ])
    const { target, by } = entry
    const history = way === "Undo"
      ? (now: History) => Histories.undone(now, entry, { target, patch: landed.undo, inverse: patch, by }, live.cap)
      : (now: History) => Histories.redone(now, entry, { target, patch, inverse: landed.undo, by }, live.cap)
    return ready(live, base, [target, "undo", patch], landed, history)
  })

/** The newest kept step since the mark `name` undone, and forgotten: a step of `bailToMark`. */
const bailing = <M, E>(live: Live<M, E>, name: string, base: Base<M>) =>
  Effect.gen(function*() {
    const top = Option.flatMap(live.marks.since(base.doc.history, name), Array.last)
    if (Option.isNone(top)) return nothing<M>(base.doc.version)
    const entry = top.value
    const landed = yield* landing(live, base, entry.target, "undo", [
      entry.inverse,
      apply(live.diagram, base.doc, entry.target, entry.inverse)
    ])
    return ready(live, base, [entry.target, "undo", entry.inverse], landed, (now) => Histories.dropped(now, entry))
  })

/**
 * A pull made ready: where the event log's entries leave the document, made against `base` and refused without a word
 * where the document moved since (the sync makes it again). No `accept` and no bindings, for the replay asked the page
 * of each entry it lands; no undo step, for undo takes back this replica's own edits; and no entry for the store, whose
 * event log has them all.
 */
const pulling = <M, E>(
  live: Live<M, E>,
  request: Extract<Request<M>, { readonly _tag: "Pull" }>,
  base: Base<M>,
  tally: Observed.Tally | undefined
) =>
  Effect.gen(function*() {
    if (base.doc.version !== request.base) {
      if (tally !== undefined) Observed.conflicted(tally)
      return yield* invalid(`pulled against version ${request.base}; the board is at ${base.doc.version}`)
    }
    const { target, by, patch } = request
    const applied = apply(live.diagram, base.doc, target, patch)
    if ("error" in applied) return yield* applied.error
    const landed = { ...applied, drawn: yield* drawnFor(live, base, target, applied) }
    const made = ready(live, base, [target, by, patch], landed, Option.some)
    return isMade(made) ? { ...made, prepared: { ...made.prepared, pulled: true } } : made
  })

const prepare = <M, E>(
  live: Live<M, E>,
  request: Request<M>,
  base: Base<M>,
  batch: Batch | undefined,
  tally: Observed.Tally | undefined
) =>
  matchRequest(request, {
    Do: (change) => doing(live, change, base, batch, tally),
    Undo: () => stepping(live, "Undo", base),
    Redo: () => stepping(live, "Redo", base),
    Bail: (bail) => bailing(live, bail.name, base),
    Pull: (pull) => pulling(live, pull, base, tally)
  })

const RETRY: Outcome<never> = { _tag: "Retry" }

/**
 * A commit's transaction: compare and set on the version, then the document (its version and clock moved on, its
 * history as the change leaves it), its drawing and the change's positions replaced, and its entry offered to the
 * host's store. Made again when the document's look, its drawing or its history moved under the change. Each run of
 * it past its transaction's first is a retry on the change's tally, where it keeps one.
 */
export const written = <M, E>(live: Live<M, E>, p: Prepared<M>): Effect.Effect<Outcome<M>> =>
  Effect.gen(function*() {
    if (p.tally !== undefined) yield* Observed.ran(p.tally)
    const { doc, drawn, landed } = yield* baseOf(live)
    if (doc.version !== p.base.doc.version) return { _tag: "Moved", version: doc.version } as const
    if (doc.look !== p.base.doc.look || drawn !== p.base.drawn) return RETRY
    const history = p.history(doc.history)
    if (Option.isNone(history)) return RETRY
    const next: BoardDoc<M> = {
      model: p.model,
      look: p.look,
      version: doc.version + 1,
      hlc: Hlc.tick(doc.hlc, yield* Clock.currentTimeMillis),
      history: history.value
    }
    yield* TxRef.set(live.committed, {
      doc: next,
      drawn: p.drawn,
      landed: Array.takeRight([...landed, { version: next.version, target: p.target, ops: p.ops }], live.cap)
    })
    if (live.outbox !== undefined && p.pulled !== true) {
      const entry = { hlc: next.hlc, patch: p.patch, target: p.target, by: p.by }
      yield* TxQueue.offer(live.outbox, { entry, origin: yield* spanNow })
    }
    return { _tag: "Landed", doc: next, hoverGone: false } as const
  })

/** A landed commit's event, told on the bus and logged in its transaction: the bus tells commits in version order. */
export const announced = <M, E>(live: Live<M, E>, p: Prepared<M>, outcome: Outcome<M>): Effect.Effect<void> => {
  if (!isLanded(outcome)) return Effect.void
  const { version, hlc } = outcome.doc
  const event: Event = { _tag: p.target === "model" ? "Edited" : "Restyled", version, hlc, patch: p.patch, by: p.by }
  return Effect.andThen(TxPubSub.publish(live.bus, event), logged(live, event))
}

/** A prepared change committed in one transaction, the state published from what it left (`committing`). */
export const commit: Commit = (live, p) =>
  Effect.map(
    committing(live, Effect.tap(written(live, p), (outcome) => announced(live, p, outcome))),
    ({ hoverGone, value }) => (isLanded(value) ? { ...value, hoverGone } : value)
  )

/**
 * After a change lands: it plays from the scene on screen, unless a drag is in hand, which owns the screen and shows
 * the change through its rebase (spec 04 law 14: the held part stays at the pointer, the rest reflows); a part that
 * went with the scene, and the drawing, told.
 */
const after = <M, E>(
  live: Live<M, E>,
  ready: Extract<Ready<M>, { readonly _tag: "Ready" }>,
  landed: Extract<Outcome<M>, { readonly _tag: "Landed" }>
) =>
  Effect.gen(function*() {
    const { motion, prepared } = ready
    if ((yield* heldOf(live))?.drag === undefined) {
      yield* Predicate.isFunction(motion)
        ? motion(prepared.drawn.scene, prepared.model)
        : play(live, drawnScene(live), motion)
    }
    if (landed.hoverGone) yield* tell(live, { _tag: "Hovered", part: Option.none() })
    yield* tell(live, { _tag: "Drawn", version: landed.doc.version, provisional: false })
    return landed.doc.version
  })

/**
 * One attempt at a change: prepared, committed, and played once landed; refused where the document moved past its
 * `base`; else made again. Its tally, where it keeps one, counts the attempt and what the commit answered.
 */
const attempt = <M, E>(
  live: Live<M, E>,
  request: Request<M>,
  batch: Batch | undefined,
  tally: Observed.Tally | undefined
): Effect.Effect<number, Problem.DiagramError> =>
  Effect.gen(function*() {
    if (tally !== undefined) Observed.begun(tally)
    const made = yield* prepare(live, request, yield* baseOf(live), batch, tally)
    if (isNothing(made)) return made.version
    const p = made.prepared
    if (tally !== undefined) Observed.prepared(tally, p.patch.length, p.target, p.by)
    const outcome = yield* live.commit(live, tally === undefined ? p : { ...p, tally })
    if (tally !== undefined) Observed.answered(tally, isLanded(outcome) ? outcome.doc.version : undefined)
    if (isLanded(outcome)) {
      if (batch?.history === "squash") batch.into = Histories.newest(outcome.doc.history)
      return yield* after(live, made, outcome)
    }
    if (isMoved(outcome) && isDo(request) && request.base !== undefined) {
      if (tally !== undefined) tally.conflicted = true
      const message = `made against version ${request.base}; version ${outcome.version} landed while it was checked`
      return yield* refuseFor(live, p.patch, message, "", request.by)
    }
    return yield* attempt(live, request, batch, tally)
  })

/**
 * A change interrupted anywhere, after its commit too, before it plays: the screen shows the committed drawing at once,
 * unless a drag in hand or a change playing shows it. (A re-form and a new look need none: only a newer re-form, which
 * plays, or the board's close interrupts them.)
 */
const showingCommitted = <M, E, A, Err>(live: Live<M, E>, step: Effect.Effect<A, Err>): Effect.Effect<A, Err> =>
  Effect.onInterrupt(step, () =>
    Effect.gen(function*() {
      const scene = yield* drawnScene(live)
      const { onScreen } = yield* Ref.get(live.actor)
      const { play } = yield* statusOf(live)
      if ((yield* heldOf(live)) === undefined && play === undefined && onScreen !== scene) yield* emit(live, scene)
    }))

/**
 * A change, made and committed: made again while the document moves under it, unless it was made against a `base`,
 * which is then refused. The version it landed at, or the one the document stands at when there is nothing to change.
 * The sink in effect is read once, here: one that takes a change's events (`Observed.SAYS`) is told of it once it
 * ends (a `BoardCommit` and a wide event, `observed.ts`), its tally kept as it goes; with none, nothing is kept. A
 * change made inside the board's own `accept` is refused before any attempt, and told so too.
 */
export const change = <M, E>(live: Live<M, E>, request: Request<M>): Effect.Effect<number, Problem.DiagramError> =>
  Effect.gen(function*() {
    const sink = yield* Observe.bound(Observed.SAYS)
    if (Array.some(yield* Accepting, (l) => l === live)) {
      const reentrant = Effect.fail(invalid("cannot edit or restyle re-entrantly inside accept"))
      return yield* sink === undefined ? reentrant : Observed.observed(sink, request._tag, () => reentrant)
    }
    const batch = Option.getOrUndefined(Array.findLast(yield* Batching, (b) => b.live === live))
    if (sink === undefined) return yield* showingCommitted(live, attempt(live, request, batch, undefined))
    return yield* Observed.observed(
      sink,
      request._tag,
      (tally) => showingCommitted(live, attempt(live, request, batch, tally))
    )
  })

/** Some fields of the document replaced, with no version: its model and its look are as they were. */
const redocumented = <M, E>(live: Live<M, E>, f: (doc: BoardDoc<M>) => Partial<BoardDoc<M>>): Effect.Effect<void> =>
  TxRef.update(live.committed, (b) => ({ ...b, doc: { ...b.doc, ...f(b.doc) } }))

/**
 * The board's clock once it hears of `heard`, another replica's time (`Hlc.receive`): later than both, so every commit
 * after it sorts after what was heard. The clock alone: no version, no event.
 */
export const hear = <M, E>(live: Live<M, E>, heard: Hlc.Hlc): Effect.Effect<void> =>
  Effect.flatMap(
    Clock.currentTimeMillis,
    (now) => Effect.tx(redocumented(live, (doc) => ({ hlc: Hlc.receive(doc.hlc, heard, now) })))
  )

/** Whether the fiber runs this board's `accept`: a resize there is skipped, as an edit there fails. */
export const accepting = <M, E>(live: Live<M, E>): Effect.Effect<boolean> =>
  Effect.map(Accepting, (all) => Array.some(all, (l) => l === live))

/** Lands a patch on the model or the look against `base` (a drop's press), played as `motion` says. */
export const land = <M, E>(
  live: Live<M, E>,
  target: "model" | "look",
  patch: Patch.Patch,
  by: Author,
  motion?: Landing<M>,
  base?: number
) => change(live, { _tag: "Do", target, patch: () => Option.some(patch), base, by, motion })

/** A change to the history alone, in one transaction, with no version: the model and the look are as they were. */
const rewritten = <M, E>(live: Live<M, E>, f: (h: History) => History): Effect.Effect<void> =>
  Effect.asVoid(committing(live, redocumented(live, (doc) => ({ history: f(doc.history) }))))

/** Names the history as it stands (`Board.mark`). */
export const mark = <M, E>(live: Live<M, E>, name: string) => rewritten(live, (h) => live.marks.mark(h, name))

/** Every kept step since the mark as one step for each run of one target (`Board.squashToMark`). */
export const squashToMark = <M, E>(live: Live<M, E>, name: string) =>
  rewritten(live, (h) => Histories.squashToMark(h, name, live.marks))

/**
 * Every kept step since the mark undone, newest first, each a change through the page's `accept`, then the mark and
 * the redo steps made since it forgotten (`Board.bailToMark`). A refused step stops the bail and keeps the mark.
 */
export const bailToMark = <M, E>(live: Live<M, E>, name: string): Effect.Effect<void> =>
  Effect.flatMap(docOf(live), (doc) =>
    Option.match(live.marks.since(doc.history, name), {
      onNone: () => Effect.void,
      onSome: (steps) =>
        steps.length === 0
          ? rewritten(live, (h) => Histories.forget(h, name))
          : Effect.flatMap(
            Effect.exit(change(live, { _tag: "Bail", name })),
            (exit) => (Exit.isSuccess(exit) ? bailToMark(live, name) : Effect.void)
          )
    }))

/** Runs `effect` as a batch of the board's (`Board.batch`): its fiber's changes keep their history as `options` says. */
export const batch = <M, E, A, Err, R>(
  live: Live<M, E>,
  effect: Effect.Effect<A, Err, R>,
  options: BatchOptions
): Effect.Effect<A, Err, R> =>
  Effect.gen(function*() {
    if (options.mark !== undefined) yield* mark(live, options.mark)
    const outer = yield* Batching
    return yield* Effect.provideService(effect, Batching, [...outer, {
      live,
      history: options.history,
      into: undefined
    }])
  })
