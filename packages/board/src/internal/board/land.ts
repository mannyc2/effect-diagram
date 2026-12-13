/**
 * Landing a change on the live board: rebased onto the version on screen, vetoed by the page, drawn, kept for undo,
 * then played from the scene on screen. A drag the change overtakes is cancelled.
 */
import type * as Patch from "@effect-diagram/doc/Patch"
import type * as Problem from "@effect-diagram/doc/Problem"
import type * as Transition from "@effect-diagram/morph/Transition"
import * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Scope from "effect/Scope"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as TxPubSub from "effect/TxPubSub"
import * as TxRef from "effect/TxRef"
import * as Hlc from "../../Hlc.ts"
import type { Author, Change, Interaction } from "./boardTypes.ts"
import {
  Batching,
  type Commit,
  draw,
  historyCap,
  IDLE,
  invalid,
  issue,
  type Live,
  mergeFrom,
  presentParts,
  set,
  type Step,
  tell,
  withLock
} from "./live.ts"
import { play } from "./play.ts"
import { apply, positions, since } from "./rebase.ts"

/** The look a model is drawn in, as the pipeline paints it: the model's own `look` field over the look, and its type's. */
const drawnIn = (look: Look.Look, model: unknown, type: string): Look.Look => {
  const own: unknown = Predicate.isObject(model) ? model["look"] : undefined
  return Look.forType(Predicate.isObject(own) ? Look.merge(look, own) : look, type)
}

/**
 * How a landed change plays from the scene on screen: a transition's options (`play`), or a play of its own, given
 * the drawing and the model it lands on (a character's drop, `move.ts`).
 */
export type Landing<M> = Transition.TransitionOptions | ((scene: Scene.Scene, model: M) => Effect.Effect<void>)

/** Cancels and cleans up any active drag without playing a transition (caller emits the new scene). */
export const abortDrag = <M, E>(live: Live<M, E>): Effect.Effect<void> =>
  Effect.suspend(() => {
    const h = live.held
    if (h === undefined) return Effect.void
    live.held = undefined
    if (h.phase._tag !== "Dragging") return Effect.void
    const { scope, session } = h.phase
    return Effect.ensuring(Effect.ignore(session.cancel), Scope.close(scope, Exit.void))
  })

/**
 * How a landed change is kept: `do` (a new step, the redo history cleared), `undo` and `redo` (moved between the two
 * histories), `bail` (undone and dropped, `Board.bailToMark`), `sync` (another replica's, kept by neither history).
 */
export type Kept = "do" | "undo" | "redo" | "bail" | "sync"

/**
 * The version and clock time of a commit: the document's, if it is still at `base` (compare and set), moved on by one
 * edit, in one transaction that also publishes the commit. None when another commit got there first.
 */
const commit = <M, E>(
  live: Live<M, E>,
  base: number,
  made: Omit<Commit, "version" | "hlc">,
  nowMs: number,
  heard: Option.Option<Hlc.Hlc>
): Effect.Effect<Option.Option<Commit>> =>
  Effect.tx(Effect.gen(function*() {
    const doc = yield* TxRef.get(live.doc)
    if (doc.version !== base) return Option.none()
    const hlc = Option.match(heard, {
      onNone: () => Hlc.tick(doc.hlc, nowMs),
      onSome: (remote) => Hlc.receive(doc.hlc, remote, nowMs)
    })
    const done: Commit = { ...made, version: base + 1, hlc }
    yield* TxRef.set(live.doc, { version: done.version, hlc })
    yield* TxPubSub.publish(live.commits, done)
    return Option.some(done)
  }))

/** The page's veto of a change (`Options.accept`): the reason it gives, none when it lets the change land. */
const veto = <M, E>(live: Live<M, E>, change: Change<M>): Effect.Effect<Option.Option<string>> => {
  const accept = live.options.accept
  return accept === undefined
    ? Effect.succeedNone
    : Effect.map(accept(change), (verdict) => verdict._tag === "Reject" ? Option.some(verdict.reason) : Option.none())
}

/**
 * Keeps a landed step: its positions, for a later rebase, and its undo in the history `record` names (`popFrom` gives
 * one back). `kept` is false inside a batch that ignores history.
 */
const keep = <M, E>(
  live: Live<M, E>,
  record: Kept,
  kept: boolean,
  step: {
    readonly version: number
    readonly target: "model" | "look"
    readonly ops: Patch.Patch
    readonly undo: Patch.Patch
  },
  popFrom: Array<Step> | undefined
) => {
  const cap = historyCap(live.options)
  if (popFrom !== undefined) popFrom.pop()
  if (cap > 0) {
    live.landed.push({ version: step.version, target: step.target, ops: step.ops })
    while (live.landed.length > cap) live.landed.shift()
  }
  if (record === "do" && kept) live.undone.length = 0
  const dest = record === "undo" ? live.undone : record === "bail" || record === "sync" || !kept ? undefined : live.done
  if (cap > 0 && dest !== undefined) {
    dest.push({ undo: step.undo, target: step.target })
    while (dest.length > cap) dest.shift()
  }
}

/** Lands a change while `live.lock` is already held; pops `popFrom` and mutates history only AFTER `draw()` succeeds. */
export const landLocked = <M, E>(
  live: Live<M, E>,
  target: "model" | "look",
  made: Patch.Patch,
  by: Author,
  record: Kept,
  motion?: Landing<M>,
  base?: number,
  popFrom?: Array<Step>,
  heard: Option.Option<Hlc.Hlc> = Option.none()
) =>
  Effect.gen(function*() {
    const refuse = (patch: Patch.Patch, problems: ReadonlyArray<Problem.Problem>, error: Problem.DiagramError) =>
      Effect.andThen(tell(live, { _tag: "Refused", patch, problems, by }), Effect.fail(error))
    const s = yield* SubscriptionRef.get(live.ref)
    const patch = since(live, s, target, made, base)
    if ("message" in patch) {
      return yield* refuse(made, [issue(patch.message, patch.at)], invalid(patch.message, patch.at))
    }
    const next = apply(live, s, target, patch)
    if ("error" in next) return yield* refuse(patch, next.problems, next.error)
    // The page's veto runs outside the commit's transaction: it may read services and wait.
    const reason = yield* veto(
      live,
      target === "model"
        ? { target: "model", patch, by, next: next.model }
        : { target: "look", patch, by, next: next.look }
    )
    if (Option.isSome(reason)) {
      return yield* refuse(patch, [issue(reason.value)], invalid(`the page refused the change: ${reason.value}`))
    }
    const impact: string = target === "look" ? Look.affects(s.look, next.look) : "layout"
    const drawn = target === "look" && impact === "none"
      ? { scene: s.scene, problems: live.sceneProblems }
      : target === "look" && impact === "paint"
      ? {
        scene: Scene.repaint(s.scene, drawnIn(next.look, next.model, live.diagram.name)),
        problems: live.sceneProblems
      }
      : yield* draw(live, next.model, next.look, s.width, s.scene, true)
    const ops = positions(live, s, target, patch)
    const present = presentParts(drawn.scene)
    const selection = Array.filter(s.selection, (id) => present.has(id))
    const hoverGone = s.interaction._tag === "Hover" && !present.has(s.interaction.part)
    const interaction: Interaction = s.interaction._tag === "Hover" && !hoverGone ? s.interaction : IDLE
    const problems = drawn.problems
    const batches = yield* Batching
    const history = Array.findLast(batches, (b) => b.live === live).pipe(Option.map((b) => b.history))
    const kept = record !== "do" || !Option.contains(history, "ignore")
    const nowMs = yield* Clock.currentTimeMillis
    const committed = yield* commit(live, s.version, { target, patch, by }, nowMs, heard)
    if (Option.isNone(committed)) {
      return yield* refuse(patch, [], invalid("another edit landed first; make the change again"))
    }
    const { version, hlc } = committed.value
    yield* abortDrag(live)
    yield* Effect.uninterruptible(Effect.gen(function*() {
      if (target === "model" || (impact !== "none" && impact !== "paint")) live.sceneProblems = drawn.problems
      keep(live, record, kept, { version, target, ops, undo: next.undo }, popFrom)
      yield* set(live, {
        model: next.model,
        look: next.look,
        version,
        scene: drawn.scene,
        problems,
        selection,
        interaction,
        hlc,
        canUndo: live.done.length > 0,
        canRedo: live.undone.length > 0
      })
    }))
    if (Option.isSome(live.persistence) && record !== "sync") {
      yield* live.persistence.value.append({ hlc, patch, target })
    }
    yield* Predicate.isFunction(motion) ? motion(drawn.scene, next.model) : play(live, () => drawn.scene, motion)
    if (hoverGone) yield* tell(live, { _tag: "Hovered", part: Option.none() })
    yield* tell(live, { _tag: target === "model" ? "Edited" : "Restyled", version, hlc, patch, by })
    yield* tell(live, { _tag: "Drawn", version, provisional: false })
    return version
  })

/** What the bindings change so they hold again on `model` (`Binding.react`): none when they all hold. */
export const reactions = <M, E>(live: Live<M, E>, model: M): Option.Option<Patch.Patch> => {
  const seen = new Set<string>()
  const ops: Array<Patch.Patch[number]> = []
  for (const b of live.options.bindings ?? []) {
    for (const changed of [b.from, b.to]) {
      const fix = b.react(model, changed)
      if (Option.isNone(fix)) continue
      for (const op of fix.value) {
        const k = `${op.op} ${op.path}`
        if (seen.has(k)) continue
        seen.add(k)
        ops.push(op)
      }
    }
  }
  return ops.length === 0 ? Option.none() : Option.some(ops)
}

/** The most rounds bindings react in after one edit: a rule set that never settles stops there. */
const ROUNDS = 8

/**
 * Lands the bindings' reactions after an edit while the lock is held, each in the edit's own undo step, up to
 * `ROUNDS` rounds; the version the last one landed at.
 */
const settleBindings = <M, E>(live: Live<M, E>, version: number) =>
  Effect.gen(function*() {
    let v = version
    for (let round = 0; round < ROUNDS; round++) {
      const fix = reactions(live, SubscriptionRef.getUnsafe(live.ref).model)
      if (Option.isNone(fix)) return v
      const before = live.done.length
      v = yield* landLocked(live, "model", fix.value, "fix", "do")
      if (live.done.length > before && before > 0) mergeFrom(live, before - 1)
    }
    return v
  })

/** Lands a change to the model or the look, after the veto; `record` keeps it for undo; bindings react after. */
export const land = <M, E>(
  live: Live<M, E>,
  target: "model" | "look",
  made: Patch.Patch,
  by: Author,
  record: Kept,
  motion?: Landing<M>,
  base?: number
) =>
  withLock(
    live,
    target === "model" && record === "do"
      ? Effect.flatMap(landLocked(live, target, made, by, record, motion, base), (v) => settleBindings(live, v))
      : landLocked(live, target, made, by, record, motion, base)
  )

/**
 * A new look from the host's live theme (`Look.ThemeService`), landed as a look change draws (nothing, a repaint, or a
 * draw from the scene on screen) and played from it. It is the host's, not an edit: nothing to undo, no version, no
 * veto. A drag in hand ends first only when the look moves parts (`Look.affects` says `layout` or `redraw`).
 */
export const retheme = <M, E>(live: Live<M, E>, look: Look.Look): Effect.Effect<void> =>
  Effect.ignore(withLock(
    live,
    Effect.gen(function*() {
      const s = yield* SubscriptionRef.get(live.ref)
      if (s.look === look) return
      const impact = Look.affects(s.look, look)
      if (impact === "none") return yield* set(live, { look })
      const drawn = impact === "paint"
        ? { scene: Scene.repaint(s.scene, drawnIn(look, s.model, live.diagram.name)), problems: live.sceneProblems }
        : yield* draw(live, s.model, look, s.width, s.scene, true)
      if (impact !== "paint") {
        yield* abortDrag(live)
        live.sceneProblems = drawn.problems
      }
      yield* set(live, { look, scene: drawn.scene, problems: drawn.problems })
      yield* play(live, () => drawn.scene)
      yield* tell(live, { _tag: "Drawn", version: s.version, provisional: false })
    })
  ))
