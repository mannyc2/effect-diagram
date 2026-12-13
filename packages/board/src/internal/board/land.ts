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
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Predicate from "effect/Predicate"
import * as Scope from "effect/Scope"
import * as SubscriptionRef from "effect/SubscriptionRef"
import type { Author, Change, Interaction } from "./boardTypes.ts"
import {
  draw,
  historyCap,
  IDLE,
  invalid,
  issue,
  type Live,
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

/** Lands a change while `live.lock` is already held; pops `popFrom` and mutates history only AFTER `draw()` succeeds. */
export const landLocked = <M, E>(
  live: Live<M, E>,
  target: "model" | "look",
  made: Patch.Patch,
  by: Author,
  record: "do" | "undo" | "redo",
  motion?: Landing<M>,
  base?: number,
  popFrom?: Array<Step>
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
    const accept = live.options.accept
    if (accept !== undefined) {
      const change: Change<M> = target === "model"
        ? { target: "model", patch, by, next: next.model }
        : { target: "look", patch, by, next: next.look }
      if (!(yield* accept(change))) {
        return yield* refuse(patch, [], invalid("the page refused the change"))
      }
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
    const cap = historyCap(live.options)
    const ops = positions(live, s, target, patch)
    const present = presentParts(drawn.scene)
    const selection = Array.filter(s.selection, (id) => present.has(id))
    const hoverGone = s.interaction._tag === "Hover" && !present.has(s.interaction.part)
    const interaction: Interaction = s.interaction._tag === "Hover" && !hoverGone ? s.interaction : IDLE
    const version = s.version + 1
    const problems = drawn.problems
    yield* abortDrag(live)
    yield* Effect.uninterruptible(Effect.gen(function*() {
      if (target === "model" || (impact !== "none" && impact !== "paint")) live.sceneProblems = drawn.problems
      if (popFrom !== undefined) popFrom.pop()
      if (cap > 0) {
        live.landed.push({ version, target, ops })
        while (live.landed.length > cap) live.landed.shift()
      }
      if (record === "do") live.undone.length = 0
      const dest = record === "undo" ? live.undone : live.done
      if (cap > 0) {
        dest.push({ undo: next.undo, target })
        while (dest.length > cap) dest.shift()
      }
      yield* set(live, {
        model: next.model,
        look: next.look,
        version,
        scene: drawn.scene,
        problems,
        selection,
        interaction,
        canUndo: live.done.length > 0,
        canRedo: live.undone.length > 0
      })
    }))
    yield* Predicate.isFunction(motion) ? motion(drawn.scene, next.model) : play(live, () => drawn.scene, motion)
    if (hoverGone) yield* tell(live, { _tag: "Hovered", part: undefined })
    yield* tell(live, { _tag: target === "model" ? "Edited" : "Restyled", version, patch, by })
    yield* tell(live, { _tag: "Drawn", version, provisional: false })
    return version
  })

/** Lands a change to the model or the look, after the veto; `record` keeps it for undo. */
export const land = <M, E>(
  live: Live<M, E>,
  target: "model" | "look",
  made: Patch.Patch,
  by: Author,
  record: "do" | "undo" | "redo",
  motion?: Landing<M>,
  base?: number
) => withLock(live, landLocked(live, target, made, by, record, motion, base))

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
