/**
 * The drag engine's pieces run on a clock instead of under a pointer (DESIGN-3 §8, §11, §17): a `vary`'s numbers
 * solved to the end so its point lands on a target; where a grabbed point sits in a state a drag reaches, read off the
 * state drawn, as the engine reads every state's target; and a drag replayed along a path from its press, each frame
 * read once every render behind it has landed.
 */
import * as Part from "@effect-diagram/doc/Part"
import * as Script from "@effect-diagram/motion/Script"
import type * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import type { Choice, Frame, Spec, StartOptions, Target } from "./dragTypes.ts"
import * as Engine from "./engine.ts"
import * as Memory from "./memory.ts"
import * as Nodes from "./nodes.ts"
import * as Solve from "./solve.ts"
import * as View from "./view.ts"

type Point = Scene.Point

/** How far a solve may land from its target, in px. */
const TOLERANCE = 0.5
/** Gauss-Newton steps a solve takes at most, each from where the last left it. */
const ROUNDS = 64
/** The fractions of a round's step tried, the best kept: a step that overshoots is halved, down to a thousandth. */
const STEPS = /*#__PURE__*/ Array.map(/*#__PURE__*/ Array.range(0, 10), (k) => 2 ** -k)

/** The vary a spec is, under the modifiers that keep its states: floating, a drop's map, what it shows, a transition. */
const varyIn = <M>(node: Nodes.Node<M>): Option.Option<Nodes.VaryNode> => {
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
 * `Drag.solve`: the engine's Gauss-Newton step and constraint from the vary's own numbers, the best fraction of each
 * step kept, until the point comes no nearer.
 */
export const solve = <M>(
  spec: Spec<M>,
  at: Point,
  options?: { readonly tolerance?: number | undefined }
): Effect.Effect<ReadonlyArray<number>, Script.Unreachable> =>
  Effect.suspend(() => {
    const found = varyIn(Nodes.nodeOf(spec))
    if (Option.isNone(found)) {
      return Effect.fail(unreachable("Only a vary's numbers are solved, and this spec is none."))
    }
    const node = found.value
    if (node.guess === undefined) {
      return Effect.fail(unreachable("The vary has no guess: where its point sits is known only by drawing it."))
    }
    if (!Nodes.fitsConstraint(node, node.params)) {
      return Effect.fail(unreachable("The vary's numbers start outside its constraint."))
    }
    const v = Memory.varyOf(node, "solve", undefined)
    const missAt = (q: ReadonlyArray<number>): number =>
      Option.match(Option.fromNullishOr(Solve.predict(v, q)), {
        onNone: () => Infinity,
        onSome: (p) => Memory.hyp(p, at)
      })
    let miss = missAt(v.params)
    for (let round = 0; round < ROUNDS && miss > 1e-9; round++) {
      // The step's best fraction, kept within the constraint: past its reach, a whole step swings either side of the
      // nearest point (the engine takes it whole, under a pointer that moves on).
      const dq = Solve.gaussNewton(v, v.params, at)
      if (!Array.every(dq, globalThis.Number.isFinite)) break
      const [best, bestMiss] = Array.reduce(STEPS, [v.params, miss] as const, ([b, bm], t) => {
        const c = Solve.within(v, v.params, Array.map(v.params, (x, i) => x + t * (dq[i] ?? 0)))
        const cm = missAt(c)
        return cm < bm ? [c, cm] as const : [b, bm] as const
      })
      if (bestMiss >= miss - 1e-9) break
      ;[v.params, miss] = [best, bestMiss]
    }
    return miss <= (options?.tolerance ?? TOLERANCE)
      ? Effect.succeed(v.params)
      : Effect.fail(
        unreachable(
          `Its point comes no nearer than ${px(miss)} px to (${px(at.x)}, ${px(at.y)}) within its constraint.`
        )
      )
  })

/** `Drag.targetOf`: the state drawn from the scene the drag starts on, and the grab read in it. */
export const targetOf = <M>(
  target: Target<M>,
  model: M,
  scene: Scene.Scene,
  part: Part.Ref,
  at: Point,
  state: Choice
): Effect.Effect<Point, Script.Unreachable, Text.TextMetrics> =>
  Effect.gen(function*() {
    const key = Part.key(part)
    const grab = Engine.grabAt(target, scene, part, at)
    const drawn = state.patch.length === 0
      ? scene
      : yield* Option.match(target.apply(model, state.patch), {
        onNone: () => Effect.fail(unreachable(`The model refuses the state "${state.label}".`)),
        onSome: (next) => target.render(next, scene)
      })
    return yield* Effect.fromOption(
      Option.fromNullishOr(Memory.grabIn(drawn, Memory.partAfter(key, state, grab), grab)),
      () => unreachable(`The state "${state.label}" draws no ${key}.`)
    )
  })

/** How many rounds a drag may stay busy before a replay calls it a defect, as a recorded board's `settle` does. */
const ROUNDS_BUSY = 100_000

/** `Drag.play`: a session pressed at the path's first point, moved to each next one, read once it is idle. */
export const play = <M>(
  target: Target<M>,
  model: M,
  scene: Scene.Scene,
  part: Part.Ref,
  path: Iterable<Point>,
  options?: StartOptions<M>
): Stream.Stream<Frame, never, Text.TextMetrics> =>
  Stream.unwrap(Effect.gen(function*() {
    const points = Array.fromIterable(path)
    const press = Array.head(points)
    if (Option.isNone(press)) return Stream.empty
    const session = yield* Engine.launch({ target, model, scene, part, at: press.value, options })
    // Idle twice running, yielding between, so a render forked as the last one landed has run to where it waits;
    // then the frame as the drag stands, every render landed (a render of a state not shown publishes no frame).
    const landed = Effect.gen(function*() {
      for (let quiet = 0, n = 0; quiet < 2; n++) {
        if (n > ROUNDS_BUSY) return yield* Effect.die(new Error("the drag did not settle"))
        quiet = session.idle() ? quiet + 1 : 0
        yield* Effect.yieldNow
      }
      return View.frame(session.memory())
    })
    return Stream.mapEffect(
      Stream.fromIterable(points),
      (p, i) => (i === 0 ? landed : Effect.andThen(session.move(p), landed))
    )
  }))
