/**
 * Transitions: two scenes and the way between them, seekable at any time. Marks pair by id, then by part, data key
 * (a text by its words) and data row, in the order `match` gives (and by nearness when it asks), with given splits
 * and merges first; each pair tweens along the curve (a spring's curve when `spring` is given), entering marks fade in
 * (staggered when asked) and leaving ones fade out, and the canvas moves from the one size to the other. Shapes morph
 * with every corner kept, windings matched and missing contours grown from a point; transforms and the camera move
 * in polar form; colours blend in premultiplied OKLab (OKLCH when asked), a palette token's as each palette reads it; a
 * text whose words change draws both in the box the two mix to. A pair is drawn by the engine `Morph.between` blends
 * by, so the two draw it alike; a change no blend makes (a dash, an effect, a gradient, a clip) cross-fades two copies.
 * At and after its end a transition is `to` itself.
 *
 * `reduced` is the form for `prefers-reduced-motion`: what stays put stays, and everything else cross-fades over a
 * short fade. Motion, drag and board all take these options.
 *
 * Both take a sink (`Observe.Sink`) last, when asked to tell how they paired marks: under `MATCH`, a `MatchStat` of
 * `morph` for each match that paired marks and for the marks left to enter and to leave; under `WIDE`, one wide event,
 * `morph/build`. A transition tells it once, as it is built; its frames tell nothing.
 *
 * @since 1.0.0
 */
import type * as Observe from "@effect-diagram/doc/Observe"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Units from "@effect-diagram/scene/Units"
import * as Visual from "@effect-diagram/scene/Visual"
import * as Duration from "effect/Duration"
import { dual } from "effect/Function"
import * as Inspectable from "effect/Inspectable"
import type * as Pipeable from "effect/Pipeable"
import { pipeArguments } from "effect/Pipeable"
import * as Predicate from "effect/Predicate"
import * as Curve from "./Curve.ts"
import { nonNeg } from "./internal/morph/curve.ts"
import {
  between as betweenScenes,
  type Built as BuiltScenes,
  DURATION,
  FADE,
  type Merged,
  type Plan,
  softly
} from "./internal/morph/tween.ts"
import type * as Morph from "./Morph.ts"

/** A transition's brand: an own string key every transition carries. `isTransition` checks it. */
export const TypeId = "~effect-diagram/morph/Transition" as const

/** The type of a transition's brand. */
export type TypeId = typeof TypeId

/** How a transition plays, shared by `Motion`, `Drag` and `Board`: its length, curve, stagger, and how marks blend. */
export interface TransitionOptions extends Morph.MorphOptions {
  /** Its length (a number is ms; 200 ms unless given). */
  readonly duration?: Duration.Input | undefined
  /** The curve every pair moves along (`ease-in-out` unless given; `spring` wins). */
  readonly curve?: Curve.Curve | Curve.CurveSpec | undefined
  /** A spring every pair moves along: its curve, which starts at its own velocity and lands exactly. */
  readonly spring?: Curve.SpringConfig | undefined
  /** The delay between successive entering marks. */
  readonly stagger?: Duration.Input | undefined
}

/** Two scenes and the way between them, seekable. Pipeable and inspectable. */
export interface Transition extends Pipeable.Pipeable, Inspectable.Inspectable {
  /** The transition's brand. */
  readonly [TypeId]: TypeId
  /** Where it starts (a prepared visual's scene at rest). */
  readonly from: Scene.Scene
  /** Where it ends (a prepared visual's scene at rest). */
  readonly to: Scene.Scene
  /** Its length, in ms. */
  readonly durationMs: number
  /** Its length. */
  readonly duration: Duration.Duration
  /** The scene at a time (a number is ms): `from` at or before 0, `to` at or after the end. */
  readonly at: (time: Duration.Input) => Scene.Scene
  /** The scene at `ms`: `at` for a hot loop, with nothing to parse. */
  readonly sample: (ms: number) => Scene.Scene
}

/** Whether a value is a transition. Total: any value may be asked. */
export const isTransition = (u: unknown): u is Transition => Predicate.hasProperty(u, TypeId) && u[TypeId] === TypeId

const sceneOf = (s: Scene.Scene | Visual.PreparedVisual): Scene.Scene => (Visual.isPreparedVisual(s) ? s.scene : s)

/** A transition as this module keeps it: with the options it was built from and its scenes as one, for its reduced form. */
interface Built extends Transition {
  readonly options: TransitionOptions
  readonly merged: Merged
}

/** Whether a transition was built here, with its options and its scenes as one. */
const isBuilt = (t: Transition): t is Built =>
  Predicate.hasProperty(t, "options") && Predicate.isObject(t.options) &&
  Predicate.hasProperty(t, "merged") && Predicate.isObject(t.merged)

const json = (t: Transition) => ({ _id: "Transition", durationMs: t.durationMs })

const Proto = {
  pipe() {
    // oxlint-disable-next-line prefer-rest-params -- Effect's pipeArguments reads the arguments object
    return pipeArguments(this, arguments)
  },
  toJSON(this: Transition) {
    return json(this)
  },
  toString(this: Transition) {
    return Inspectable.toStringUnknown(json(this))
  },
  [Inspectable.NodeInspectSymbol](this: Transition) {
    return json(this)
  }
}

const make = (
  from: Transition["from"],
  to: Transition["to"],
  { durationMs, merged, sample }: BuiltScenes,
  options: TransitionOptions
): Built =>
  Object.assign(Object.create(Proto), {
    [TypeId]: TypeId,
    from,
    to,
    durationMs,
    duration: Duration.millis(durationMs),
    at: (time: Duration.Input) => sample(Units.millisUnsafe(time, "offset")),
    sample,
    options,
    merged
  })

/** A time an option gave, as ms at least 0, or `fallback`. */
const msOf = (input: Duration.Input | undefined, fallback: number): number =>
  input === undefined ? fallback : nonNeg(Units.millisUnsafe(input), fallback)

/** Options read once: length, curve and stagger in ms. */
const planOf = (o: TransitionOptions): Plan => {
  const durationMs = msOf(o.duration, DURATION)
  const curve = o.spring !== undefined
    ? Curve.spring(o.spring)
    : o.curve === undefined
    ? Curve.easeInOut
    : Curve.isCurve(o.curve)
    ? o.curve
    : Curve.fromSpec(o.curve)
  return {
    ...o,
    durationMs,
    ease: (x) => curve.sample(x, durationMs),
    staggerMs: msOf(o.stagger, 0)
  }
}

/**
 * A transition between two scenes or prepared visuals. Given `sink`, how its marks paired is told as it is built
 * (`MATCH`, `WIDE`).
 */
export const between = (
  from: Scene.Scene | Visual.PreparedVisual,
  to: Scene.Scene | Visual.PreparedVisual,
  options?: TransitionOptions,
  sink?: Observe.Sink
): Transition => {
  const o = options ?? {}
  const a = sceneOf(from)
  const b = sceneOf(to)
  return make(a, b, betweenScenes(a, b, planOf(o), sink), o)
}

/**
 * A transition's form for `prefers-reduced-motion`: marks that stay where they stood and draw alike stay, everything
 * else cross-fades evenly over `fade` (150 ms unless given, the whole transition when it is shorter), keeping how its
 * marks pair. Its length is the transition's. Subject first, or piped. Given `sink`, how its marks paired is told as
 * it is built (`MATCH`, `WIDE`).
 */
export const reduced: {
  (options?: { readonly fade?: Duration.Input | undefined }, sink?: Observe.Sink): (self: Transition) => Transition
  (self: Transition, options?: { readonly fade?: Duration.Input | undefined }, sink?: Observe.Sink): Transition
} = /*#__PURE__*/ dual(
  (args) => isTransition(args[0]),
  (self: Transition, options?: { readonly fade?: Duration.Input | undefined }, sink?: Observe.Sink): Transition => {
    const built = isBuilt(self) ? self : undefined
    const prev: TransitionOptions = built?.options ?? {}
    const kept: TransitionOptions = {
      ...(prev.match !== undefined && { match: prev.match }),
      ...(prev.splits !== undefined && { splits: prev.splits }),
      duration: self.durationMs
    }
    const soft = softly(self.from, self.to, planOf(kept), msOf(options?.fade, FADE), sink, built?.merged)
    return make(self.from, self.to, soft, kept)
  }
)
