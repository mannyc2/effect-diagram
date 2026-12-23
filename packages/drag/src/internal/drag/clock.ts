/**
 * The drag engine's pieces run on a clock instead of under a pointer (DESIGN-3 §8, §11, §17): a `vary`'s numbers
 * solved to the end so its point lands on a target; where a press lands in a state a drag reaches, read off the state
 * drawn, as the engine reads every state's target and holds a floating part; every action a part's drags reach; and a
 * drag replayed along a path from its press, each frame read once every render behind it has landed. Their failure is
 * the drag's own `Unreachable`: the drag imports nothing of motion (spec 03 §1.6, PAT-19).
 */
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import type { Choice, Grab, Preview, Spec, StartOptions, Target } from "./dragTypes.ts"
import { start } from "./engine.ts"
import { CENTER_GRAB, grabIn, grabOf, hyp, varyOf } from "./memory.ts"
import * as Nodes from "./nodes.ts"
import { levenbergMarquardt, VarySolver } from "./services.ts"
import * as Solve from "./solve.ts"
import { isChaining, isDuring, isFloating, isOnDrop, isTransition, isVary } from "./tags.ts"

type Point = Scene.Point

/** How far a solve may land from its target, in px. */
const TOLERANCE = 0.5
/** Solves a solve runs at most, each from where the last left it. */
const ROUNDS = 64

/** The vary a spec is, under the modifiers that keep its states: floating, a drop's map, what it shows, a transition. */
const varyIn = <M, A, L>(node: Nodes.Node<M, A, L>): Option.Option<Nodes.VaryNode<L>> => {
  if (isVary(node)) return Option.some(node)
  const keeps = isFloating(node) || isOnDrop(node) || isDuring(node) || isChaining(node) || isTransition(node)
  return keeps ? varyIn(node.node) : Option.none()
}

/**
 * What `Drag.solve` and `Drag.targetOf` fail with: a point no numbers of the vary reach, a spec that is no vary, an
 * action its target refuses, or a state that draws no such part. `reason` says which, for a reader. Its tag and shape
 * are those of motion's `Script.Unreachable`, so a script's seam that solves a drag fails as it did; the class is the
 * drag's own.
 *
 * @stability unstable
 */
export class Unreachable extends /*#__PURE__*/ Schema.TaggedError<
  Unreachable,
  { readonly "~effect-diagram/drag/Unreachable": unique symbol }
>()("Unreachable", {
  /** Why, in words: how near the solve came, or what the target refused. */
  reason: Schema.String
}) {
  override get message(): string {
    return this.reason
  }
}

const unreachable = (reason: string) => new Unreachable({ reason })
const px = (n: number): string => `${Number.round(n, 1)}`

/**
 * `Drag.solve`: the vary's numbers that put its guessed point on `at`, by the solver in context (`Drag.VarySolver`,
 * Levenberg-Marquardt where none is), run again from where it stopped till the point comes no nearer.
 */
export const solve = <M, A>(
  spec: Spec<M, A>,
  at: Point,
  options?: { readonly tolerance?: number | undefined }
): Effect.Effect<ReadonlyArray<number>, Unreachable> =>
  Effect.gen(function*() {
    const found = varyIn(Nodes.nodeOf(spec))
    if (Option.isNone(found)) {
      return yield* unreachable("Only a vary's numbers are solved, and this spec is none.")
    }
    const written = found.value
    if (written.guess === undefined) {
      return yield* unreachable("The vary has no guess: where its point sits is known only by drawing it.")
    }
    if (!Nodes.fitsConstraint(written, written.params)) {
      return yield* unreachable("The vary's numbers start outside its constraint.")
    }
    const solver = Option.getOrElse(yield* Effect.serviceOption(VarySolver), () => levenbergMarquardt)
    const node: Nodes.VaryNode<Choice<A>> = {
      ...written,
      state: (q) => ({ key: "solve", label: "", action: written.state(q).action })
    }
    const v = varyOf(node, undefined)
    const missAt = (q: ReadonlyArray<number>): number =>
      Option.match(Option.fromUndefinedOr(Solve.predict(v, q)), { onNone: () => Infinity, onSome: (p) => hyp(p, at) })
    let miss = missAt(v.params)
    for (let round = 0; round < ROUNDS && miss > 1e-9; round++) {
      const q = Solve.solve(v, at, solver)
      const m = missAt(q)
      if (m >= miss - 1e-9) break
      v.params = q
      miss = m
    }
    if (miss <= (options?.tolerance ?? TOLERANCE)) return v.params
    return yield* unreachable(
      `Its point comes no nearer than ${px(miss)} px to (${px(at.x)}, ${px(at.y)}) within its constraint.`
    )
  })

/**
 * The grab of a press at `at`: a line's end where the target grabs the part by its ends (its body past both ends' zones
 * where it has one, `hasBody`), else a point in its box.
 */
const grabAt = <S, A, R, E>(
  target: Target<S, A, R, E>,
  state: S,
  scene: Scene.Scene,
  part: string,
  at: Point
): Grab => grabOf(scene, part, at, target.hasEnds?.(part, state) ?? false, target.hasBody?.(part, state) ?? false)

/**
 * `Drag.targetOf`: the state an action makes, drawn from the scene the drag starts on, and the press read in it: the
 * grabbed point there, and the press as far from it as it was from the grabbed point in the scene pressed, the offset a
 * floating part keeps (`Memory.offset`). A state that gives back the start is the start, read in the scene the drag
 * started on, as the engine reads it (match.ts `checked`): not drawn afresh.
 */
export const targetOf = <S, A, R, E>(
  target: Target<S, A, R, E>,
  state: S,
  scene: Scene.Scene,
  part: string,
  at: Point,
  action: A
): Effect.Effect<Point, Unreachable | E, R> =>
  Effect.gen(function*() {
    const grab = grabAt(target, state, scene, part, at)
    const label = target.labelOf?.(action) ?? target.keyOf?.(action) ?? "the action"
    const drawn = yield* Option.match(target.apply(state, action), {
      onNone: () => Effect.fail(unreachable(`The state refuses ${label}.`)),
      onSome: (next) => Equal.equals(next, state) ? Effect.succeed(scene) : target.render(next, scene)
    })
    const held = target.heldAfter?.(part, action, grab, state) ?? part
    const there = yield* Effect.fromOption(
      Option.fromUndefinedOr(grabIn(drawn, held, grab)),
      () => unreachable(`${label} draws no ${held}.`)
    )
    const pressed = grabIn(scene, part, grab)
    return pressed === undefined ? there : { x: there.x + at.x - pressed.x, y: there.y + at.y - pressed.y }
  })

const ENDS: ReadonlyArray<Grab> = [{ _tag: "End", end: "from" }, { _tag: "End", end: "to" }]

/**
 * `Drag.actionsOf`: every action a part's drags reach, wherever a board grabs it: a line pressed at each end, any
 * other part at its centre; each key once, in the keyboard's order, each as a drop there lands it (`onDrop`'s maps).
 */
export const actionsOf = <S, A, R, E>(
  target: Target<S, A, R, E>,
  state: S,
  scene: Scene.Scene,
  part: string
): ReadonlyArray<A> => {
  const out = new Map<string, A>()
  for (const press of (target.hasEnds?.(part, state) ?? false) ? ENDS : [CENTER_GRAB]) {
    const at = grabIn(scene, part, press) ?? { x: 0, y: 0 }
    const root = Nodes.resolve(Nodes.nodeOf(target.specAt(state, scene, part, at)), target)
    for (const c of Nodes.reach(root, target, { state })) if (!out.has(c.key)) out.set(c.key, c.action)
  }
  return Array.fromIterable(out.values())
}

/**
 * `Drag.play`: a session pressed at the path's first point (screen px through `camera`, the scene's own without one),
 * moved to each next one, each preview read once every render behind it has landed.
 */
export const play = <S, A, R, E>(
  target: Target<S, A, R, E>,
  state: S,
  scene: Scene.Scene,
  part: string,
  path: Iterable<Point>,
  options?: Pick<StartOptions<S, A>, "keep" | "spec" | "camera">
): Stream.Stream<Preview<A>, never, R> =>
  Stream.unwrap(Effect.gen(function*() {
    const points = Array.fromIterable(path)
    const first = Array.head(points)
    if (Option.isNone(first)) return Stream.empty
    const session = yield* start(target, { ...options, state, scene, part, pointer: { at: first.value, t: 0, seq: 0 } })
    const landed = Effect.andThen(session.awaitSettled, session.latest)
    return Stream.mapEffect(
      Stream.fromIterable(points),
      (p, i) => (i === 0 ? landed : Effect.andThen(session.move({ at: p, t: i * 16, seq: i }), landed))
    )
  }))
