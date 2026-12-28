/**
 * A change to the board, made and committed (contract C4's commit core, spec 04 §3.3). What it lands is worked out
 * outside any transaction: the patch moved onto the document as it stands (`since`), the bindings' reactions landed in
 * it, the page's `accept`, the drawing. Then one `Effect.tx` compares the document's version with the one the change
 * was made on, replaces the document and its history, and tells the change on the bus. No lock is held across
 * `accept`, so two changes can contend: a loser made against a `base` is refused, one made against the document now is
 * made again on the new one. Whatever the transaction's exit, the state is published from what it left
 * (`committing`), so an interrupt anywhere leaves the state and the document agreeing and the board taking changes.
 *
 * Why no lock: with every commit under a `Semaphore(1)` and `accept` inside it, the compare-and-set could never
 * contend, and a commit interrupted between the `TxRef` and the state would leave every later edit refused.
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
  type HistoryEntry,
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
  isWithin,
  type Live,
  logged,
  type Outcome,
  type Prepared,
  tell,
  within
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
    readonly base?: number | undefined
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

/** What a change lands, worked out from the document as it reads it: every kind of request comes to one of these. */
interface Plan<M> {
  readonly target: "model" | "look"
  readonly patch: Patch.Patch
  /** The model and look it lands, or why it may not. */
  readonly next: Applied<M> | Refusal
  readonly by: Author
  /** The history it leaves, given the patch that puts it back. */
  readonly history: (undo: Patch.Patch) => Prepared<M>["history"]
  readonly motion?: Landing<M> | undefined
  /** A pull's: neither asked of the page, nor told on the bus where it is refused. */
  readonly pulled?: boolean | undefined
}

/** A refusal in the board's own words. */
const refusal = (message: string, at = ""): Refusal => ({ error: invalid(message, at) })

/** Tells a change refused, and fails with why. */
const refuse = <M, E>(
  live: Live<M, E>,
  { by, patch }: Pick<Plan<M>, "patch" | "by">,
  { error }: Refusal
): Effect.Effect<never, Problem.DiagramError> =>
  Effect.andThen(tell(live, { _tag: "Refused", patch, problems: error.problems, by }), Effect.fail(error))

/** The most rounds bindings react in after one edit: a rule set that never settles stops there. */
export const ROUNDS = 8

/**
 * What the bindings change so they hold again on `model`: none when they all hold. A binding's patch lands whole, an op
 * it repeats too (a second line of one key taken away, a second part appended); what an earlier binding has changed is
 * left out of a later one's, which is asked again next round.
 */
const reactions = <M>(bindings: ReadonlyArray<Binding<M>>, model: M): Option.Option<Patch.Patch> => {
  const seen = new Set<string>()
  const ops: Array<Patch.Patch[number]> = []
  for (const rule of bindings) {
    const own = Array.filter(Option.getOrElse(rule(model), (): Patch.Patch => []), (op) => !seen.has(placeOf(op)))
    ops.push(...own)
    for (const op of own) seen.add(placeOf(op))
  }
  return ops.length === 0 ? Option.none() : Option.some(ops)
}
const placeOf = ({ op, path }: Patch.Patch[number]) => `${op} ${path}`

type Reacted<M> = Applied<M> & { readonly patch: Patch.Patch }

/**
 * A model patch the check refuses only for references it leaves naming nothing (`dangling-ref`), which a binding may
 * mend (a node's delete, its edges kept attached): the patch applied unchecked and read loosely, the bindings'
 * reactions to what it leaves, and the two applied, checked, as one patch. The refusal stands where no binding reacts,
 * or the two together are refused too.
 */
const mended = <M, E>(live: Live<M, E>, s: On<M>, patch: Patch.Patch, refused: Refusal): Reacted<M> | Refusal => {
  const dangling = Array.every(refused.error.problems, (p) => p.code === "dangling-ref")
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
 * edit and what it made the bindings do land in one commit and one undo step. (A commit for each round, merged into the
 * edit's step, would stay apart once the history is at its cap.) Each round the bindings react in, a mend's too, is
 * counted on the change's tally.
 */
const reacted = <M, E>(
  live: Live<M, E>,
  s: On<M>,
  patch: Patch.Patch,
  tally: Observed.Tally
): Reacted<M> | Refusal => {
  const first = apply(live.diagram, s, "model", patch)
  const start = "error" in first ? mended(live, s, patch, first) : { ...first, patch }
  if ("error" in start) return start
  if ("error" in first) tally.rounds += 1
  let now: Reacted<M> = start
  for (let round = 0; round < live.rounds; round++) {
    const fix = reactions(live.bindings, now.model)
    if (Option.isNone(fix)) return now
    const next = apply(live.diagram, now, "model", fix.value)
    if ("error" in next) return next
    tally.rounds += 1
    now = { model: next.model, look: next.look, undo: [...next.undo, ...now.undo], patch: [...now.patch, ...fix.value] }
  }
  return now
}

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
 * A patch moved onto the document from its base, the bindings' reactions landed in it. On the change's tally: moved past
 * changes since its base, or refused for one of them.
 */
const doing = <M, E>(
  live: Live<M, E>,
  { base, by, motion, target }: Extract<Request<M>, { readonly _tag: "Do" }>,
  { doc, landed }: Base<M>,
  made: Patch.Patch,
  batch: Batch | undefined,
  tally: Observed.Tally
): Plan<M> => {
  const history = (patch: Patch.Patch) => (inverse: Patch.Patch) => kept(live, { target, patch, inverse, by }, batch)
  const patch = since(live.diagram, doc, landed, target, made, base)
  if ("message" in patch) {
    if (patch.conflict === true) Observed.conflicted(tally)
    return { target, by, patch: made, next: refusal(patch.message, patch.at), history: history(made) }
  }
  if (patch !== made) tally.rebased = true
  const next = target === "model"
    ? reacted(live, doc, patch, tally)
    : { patch, ...apply(live.diagram, doc, target, patch) }
  const all = "error" in next ? patch : next.patch
  return { target, by, patch: all, next, history: history(all), motion }
}

/**
 * A pull: where the event log's entries leave the document, made against `base` and refused without a word where the
 * document moved since (the sync makes it again). No `accept` and no bindings, for the replay asked the page of each
 * entry it lands; no undo step, for undo takes back this replica's own edits; and no entry for the store, whose event
 * log has them all.
 */
const pulling = <M, E>(
  live: Live<M, E>,
  { base, by, patch, target }: Extract<Request<M>, { readonly _tag: "Pull" }>,
  doc: BoardDoc<M>,
  tally: Observed.Tally
): Plan<M> => {
  if (doc.version !== base) Observed.conflicted(tally)
  const next = doc.version === base
    ? apply(live.diagram, doc, target, patch)
    : refusal(`pulled against version ${base}; the board is at ${doc.version}`)
  return { target, by, patch, next, history: () => Option.some, pulled: true }
}

/** What a request changes on the document as committed; none where there is nothing to change. */
const planned = <M, E>(
  live: Live<M, E>,
  request: Request<M>,
  base: Base<M>,
  batch: Batch | undefined,
  tally: Observed.Tally
): Option.Option<Plan<M>> => {
  const { doc } = base
  /** A step of the history put back, or done again: its own patch or its inverse landed, the step moved as `history` says. */
  const stepped = (
    { target }: HistoryEntry,
    patch: Patch.Patch,
    history: Plan<M>["history"]
  ): Plan<M> => ({ target, patch, by: "undo", next: apply(live.diagram, doc, target, patch), history })
  return matchRequest(request, {
    Do: (change) => Option.map(change.patch(doc), (made) => doing(live, change, base, made, batch, tally)),
    Undo: () =>
      Option.map(
        Array.last(doc.history.done),
        (entry) =>
          stepped(entry, entry.inverse, (patch) => (h) => Histories.undone(h, entry, { ...entry, patch }, live.cap))
      ),
    Redo: () =>
      Option.map(
        Array.last(doc.history.undone),
        (entry) =>
          stepped(entry, entry.patch, (inverse) => (h) => Histories.redone(h, entry, { ...entry, inverse }, live.cap))
      ),
    Bail: ({ name }) =>
      Option.map(
        Option.flatMap(live.marks.since(doc.history, name), Array.last),
        (entry) => stepped(entry, entry.inverse, () => (h) => Histories.dropped(h, entry))
      ),
    Pull: (pull) => Option.some(pulling(live, pull, doc, tally))
  })
}

/** The page's answer to a change, asked outside any transaction, the board marked on the fiber as accepting it. */
const vetted = <M, E>(live: Live<M, E>, change: Change<M>): Effect.Effect<void, Problem.DiagramError> =>
  Effect.gen(function*() {
    const accept = live.accept
    if (accept === undefined) return
    yield* Effect.filterOrElse(
      within(live, "accept", accept(change)),
      isAccepted,
      (answer) => refuse(live, change, refusal(`the page refused the change: ${answer.reason}`))
    )
  })

/** The drawing of what a change lands: a model's from the scene before; a look's as `Look.affects` says. */
export const drawnFor = <M, E>(
  live: Live<M, E>,
  { doc, drawn: was }: Base<M>,
  target: "model" | "look",
  { look, model }: On<M>
): Effect.Effect<Drawn> => {
  const impact = target === "look" ? Look.affects(doc.look, look) : "layout"
  if (impact === "none") return Effect.succeed(was)
  return impact === "paint"
    ? Effect.succeed({ ...was, scene: Scene.repaint(was.scene, drawnIn(look, model, live.diagram.name)) })
    : draw(live, model, look, was.width, was.scene, true)
}

/** A plan made ready to commit: asked of the page, and drawn; refused where it does not apply or the page says no. */
const prepare = <M, E>(live: Live<M, E>, base: Base<M>, plan: Plan<M>, tally: Observed.Tally) =>
  Effect.gen(function*() {
    const { by, next, patch, pulled, target } = plan
    if ("error" in next) return yield* pulled === true ? Effect.fail(next.error) : refuse(live, plan, next)
    const { look, model, undo } = next
    if (pulled !== true) {
      yield* vetted(live, target === "model" ? { target, patch, by, next: model } : { target, patch, by, next: look })
    }
    const drawn = yield* drawnFor(live, base, target, next)
    const ops = positions(live.diagram, base.doc, target, patch)
    const history = plan.history(undo)
    return { base, target, patch, by, model, look, drawn, ops, history, pulled, tally } satisfies Prepared<M>
  })

const RETRY: Outcome<never> = { _tag: "Retry" }

/**
 * A commit's transaction: compare and set on the version, then the document (its version and clock moved on, its
 * history as the change leaves it), its drawing and the change's positions replaced, and its entry offered to the
 * host's store. Made again when the document's look, its drawing or its history moved under the change. Each run of
 * it past its transaction's first is a retry on the change's tally.
 */
export const written = <M, E>(live: Live<M, E>, p: Prepared<M>): Effect.Effect<Outcome<M>> =>
  Effect.gen(function*() {
    yield* Observed.ran(p.tally)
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
  { drawn, model }: Prepared<M>,
  motion: Landing<M> | undefined,
  landed: Extract<Outcome<M>, { readonly _tag: "Landed" }>
) =>
  Effect.gen(function*() {
    if ((yield* heldOf(live))?.drag === undefined) {
      yield* Predicate.isFunction(motion)
        ? motion(drawn.scene, model)
        : play(live, drawnScene(live), motion)
    }
    if (landed.hoverGone) yield* tell(live, { _tag: "Hovered", part: Option.none() })
    yield* tell(live, { _tag: "Drawn", version: landed.doc.version, provisional: false })
    return landed.doc.version
  })

/**
 * One attempt at a change: prepared, committed, and played once landed; refused where the document moved past its
 * `base`; else made again. Its tally counts the attempt and what the commit answered.
 */
const attempt = <M, E>(
  live: Live<M, E>,
  request: Request<M>,
  batch: Batch | undefined,
  tally: Observed.Tally
): Effect.Effect<number, Problem.DiagramError> =>
  Effect.gen(function*() {
    Observed.begun(tally)
    const base = yield* baseOf(live)
    const plan = planned(live, request, base, batch, tally)
    if (Option.isNone(plan)) return base.doc.version
    const p = yield* prepare(live, base, plan.value, tally)
    Observed.prepared(tally, p.patch.length, p.target, p.by)
    const outcome = yield* live.commit(live, p)
    Observed.answered(tally, isLanded(outcome) ? outcome.doc.version : undefined)
    if (isLanded(outcome)) {
      if (batch?.history === "squash") batch.into = Histories.newest(outcome.doc.history)
      return yield* after(live, p, plan.value.motion, outcome)
    }
    if (isMoved(outcome) && isDo(request) && request.base !== undefined) {
      tally.conflicted = true
      const message = `made against version ${request.base}; version ${outcome.version} landed while it was checked`
      return yield* refuse(live, p, refusal(message))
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
 * ends (a `BoardCommit` and a wide event, `observed.ts`). A change made inside the board's own `accept` is refused
 * before any attempt, and told so too.
 */
export const change = <M, E>(live: Live<M, E>, request: Request<M>): Effect.Effect<number, Problem.DiagramError> =>
  Effect.gen(function*() {
    const sink = yield* Observe.bound(Observed.SAYS)
    const inside = yield* isWithin(live, "accept")
    const batch = Option.getOrUndefined(Array.findLast(yield* Batching, (b) => b.live === live))
    return yield* Observed.observed(sink, request._tag, (tally) =>
      inside
        ? Effect.fail(invalid("cannot edit or restyle re-entrantly inside accept"))
        : showingCommitted(live, attempt(live, request, batch, tally)))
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
    const inner: Batch = { live, history: options.history, into: undefined }
    return yield* Effect.provideService(effect, Batching, [...outer, inner])
  })
