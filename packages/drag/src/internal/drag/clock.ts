/**
 * The drag engine's pieces run on a clock instead of under a pointer (DESIGN-3 §8, §11, §17): a `vary`'s numbers
 * solved to the end so its point lands on a target; where a grabbed point sits in a state a drag reaches, read off the
 * state drawn, as the engine reads every state's target; and a drag replayed along a path from its press, each frame
 * read once every render behind it has landed.
 */
import * as Script from "@effect-diagram/motion/Script"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import type { Choice, Preview, Spec, StartOptions, Target } from "./dragTypes.ts"
import * as Engine from "./engine.ts"
import * as Memory from "./memory.ts"
import * as Nodes from "./nodes.ts"
import * as Solve from "./solve.ts"
import { VarySolver } from "./services.ts"

type Point = Scene.Point

/** How far a solve may land from its target, in px. */
const TOLERANCE = 0.5
/** Solves a solve runs at most, each from where the last left it. */
const ROUNDS = 64

/** The vary a spec is, under the modifiers that keep its states: floating, a drop's map, what it shows, a transition. */
const varyIn = <M, A, L>(node: Nodes.Node<M, A, L>): Option.Option<Nodes.VaryNode<L>> => {
  switch (node._tag) {
    case "Vary":
      return Option.some(node)
    case "Floating":
    case "OnDrop":
    case "During":
    case "Chaining":
    case "Transition":
      return varyIn(node.node)
    default:
      return Option.none()
  }
}

const unreachable = (reason: string) => new Script.Unreachable({ reason })
const px = (n: number): string => `${Number.round(n, 1)}`

/**
 * `Drag.solve`: the vary's numbers that put its guessed point on `at`, by the solver in context (`Drag.VarySolver`),
 * run again from where it stopped till the point comes no nearer.
 */
export const solve = <M, A>(
  spec: Spec<M, A>,
  at: Point,
  options?: { readonly tolerance?: number | undefined }
): Effect.Effect<ReadonlyArray<number>, Script.Unreachable> =>
  Effect.gen(function*() {
    const found = varyIn(Nodes.nodeOf(spec))
    if (Option.isNone(found)) {
      return yield* Effect.fail(unreachable("Only a vary's numbers are solved, and this spec is none."))
    }
    const written = found.value
    if (written.guess === undefined) {
      return yield* Effect.fail(
        unreachable("The vary has no guess: where its point sits is known only by drawing it.")
      )
    }
    if (!Nodes.fitsConstraint(written, written.params)) {
      return yield* Effect.fail(unreachable("The vary's numbers start outside its constraint."))
    }
    const solver = yield* VarySolver
    const node: Nodes.VaryNode<Choice<A>> = {
      ...written,
      state: (q) => ({ key: "solve", label: "", action: written.state(q).action, same: false })
    }
    const v = Memory.varyOf(node, "solve", undefined)
    const missAt = (q: ReadonlyArray<number>): number =>
      Option.match(Option.fromNullishOr(Solve.predict(v, q)), {
        onNone: () => Infinity,
        onSome: (p) => Memory.hyp(p, at)
      })
    let miss = missAt(v.params)
    for (let round = 0; round < ROUNDS && miss > 1e-9; round++) {
      const q = Solve.solve(v, at, solver)
      const m = missAt(q)
      if (m >= miss - 1e-9) break
      ;[v.params, miss] = [q, m]
    }
    return miss <= (options?.tolerance ?? TOLERANCE)
      ? v.params
      : yield* Effect.fail(
        unreachable(
          `Its point comes no nearer than ${px(miss)} px to (${px(at.x)}, ${px(at.y)}) within its constraint.`
        )
      )
  })

/** `Drag.targetOf`: the state an action makes, drawn from the scene the drag starts on, and the grab read in it. */
export const targetOf = <S, A, R, E>(
  target: Target<S, A, R, E>,
  state: S,
  scene: Scene.Scene,
  part: string,
  at: Point,
  action: A
): Effect.Effect<Point, Script.Unreachable | E, R> =>
  Effect.gen(function*() {
    const grab = Engine.grabAt(target, scene, part, at)
    const label = target.labelOf?.(action) ?? target.keyOf?.(action) ?? "the action"
    const drawn = target.unchanged?.(action) === true
      ? scene
      : yield* Option.match(target.apply(state, action), {
        onNone: () => Effect.fail(unreachable(`The state refuses ${label}.`)),
        onSome: (next) => target.render(next, scene)
      })
    const held = target.heldAfter?.(part, action, grab) ?? part
    return yield* Effect.fromOption(
      Option.fromNullishOr(Memory.grabIn(drawn, held, grab)),
      () => unreachable(`${label} draws no ${held}.`)
    )
  })

/** `Drag.play`: a session pressed at the path's first point, moved to each next one, read once every render landed. */
export const play = <S, A, R, E>(
  target: Target<S, A, R, E>,
  state: S,
  scene: Scene.Scene,
  part: string,
  path: Iterable<Point>,
  options?: Pick<StartOptions<S, A>, "keep" | "spec" | "zoom">
): Stream.Stream<Preview<A>, never, R> =>
  Stream.unwrap(Effect.gen(function*() {
    const points = Array.fromIterable(path)
    const press = Array.head(points)
    if (Option.isNone(press)) return Stream.empty
    const session = yield* Engine.launch({ target, state, scene, part, at: press.value, options })
    const landed = Effect.andThen(session.awaitSettled, session.latest)
    return Stream.mapEffect(
      Stream.fromIterable(points),
      (p, i) => (i === 0 ? landed : Effect.andThen(session.move({ at: p, t: i * 16, seq: i }), landed))
    )
  }))
