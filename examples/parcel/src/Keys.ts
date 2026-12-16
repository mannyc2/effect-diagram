/**
 * How Parcel's moves are written (DESIGN-3 §8): its joins, read off its Schema, and a move as moments, the body's
 * track taking their place and act and the pose's own track their pose, named alike so the two land together however
 * the planner fits the body. What each move is, and when Parcel makes it, is `Manner`'s.
 *
 * @since 0.1.0
 */
import type * as Curves from "effect-diagram/Curve"
import * as Mix from "effect-diagram/Mix"
import * as Move from "effect-diagram/Move"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Optic from "effect/Optic"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { PARCEL } from "./Constants.ts"
import { type Act, Place, pose, State, STILL } from "./State.ts"

export type Curve = Curves.CurveSpec

/** Smoothstep, t² and 1 − (1 − t)², as cubic Beziers: the spike's `smooth`, `easeIn` and `easeOut`, exactly. */
export const SMOOTH: Curve = { _tag: "Bezier", points: [1 / 3, 0, 2 / 3, 1] }
export const IN: Curve = { _tag: "Bezier", points: [1 / 3, 0, 2 / 3, 1 / 3] }
export const OUT: Curve = { _tag: "Bezier", points: [1 / 3, 2 / 3, 2 / 3, 1] }

export const mixer = /*#__PURE__*/ Mix.fromSchema(State)
export const places = /*#__PURE__*/ Mix.fromSchema(Place)
export const numbers = /*#__PURE__*/ Mix.fromSchema(Schema.Finite)

export const eased = (curve: Curve): Mix.Join<State> => Mix.join(mixer, curve)
export const smooth = /*#__PURE__*/ eased(SMOOTH)
export const linear = /*#__PURE__*/ eased("linear")

/** A spring from rest into the key: a velocity carried in would drive the feet through the floor. */
export const settle = (frequency: number, damping: number): Mix.Join<State> => ({
  ...Mix.spring(mixer, { frequency, damping }),
  carries: false
})
const rocking = (): Mix.Join<State> => settle(PARCEL.rock.frequency, PARCEL.rock.damping)
export const ROCK = /*#__PURE__*/ rocking()

export const FEET = /*#__PURE__*/ Optic.id<Place>().pick(["x", "y"])

/**
 * A flight: the feet along `feet` (an arc under gravity), the turn along `curve`, the act straight. It takes as long as
 * `feet` says, if it says.
 */
export const flight = (feet: Mix.Join<Mix.Point>, curve: Curve): Mix.Join<State> =>
  Mix.struct(linear, { place: Mix.focus(Mix.join(places, curve), FEET, feet) })

/** A step: across along one curve, up or down along another. */
export const stepping = (across: Curve, up: Curve): Mix.Join<State> =>
  Mix.struct(smooth, { place: Mix.struct(Mix.join(places, across), { y: Mix.join(numbers, up) }) })

/**
 * A moment of a move: its state, the length of the way into it and how, and what touches there. With no length, the
 * body takes its join's own (a flight's time in the air), and the pose the body's time to its namesake, which may be a
 * moment the body's join names inside it (a flight's `apex`).
 */
export interface Moment {
  readonly name: string
  readonly state: State
  readonly length?: Move.Length | number | undefined
  /** How the body comes into it; smoothly unless given. */
  readonly join?: Mix.Join<State> | undefined
  /** How the pose comes into it; smoothly unless given. */
  readonly pose?: Mix.Join<State> | undefined
  readonly point?: string | undefined
  readonly freeze?: number | undefined
  /** A moment of one track only: the body's (a rock the pose doesn't share) or the pose's (the lids opening). */
  readonly only?: "body" | "pose" | undefined
}

/** The pose's own track: its numbers and the pose each layer holds. */
export const POSE = /*#__PURE__*/ Move.track(pose, "pose")

/**
 * When each named moment of a body falls, every key at its natural length: its keys', and those its joins name inside
 * them, as a line reports them when nothing is fitted. A name given twice falls where it last does.
 */
export const timesOf = (from: State, keys: ReadonlyArray<Move.Key<State>>): ReadonlyMap<string, number> => {
  const starts = Array.scan(keys, 0, (t, k) => t + Duration.toMillis(k.length.natural))
  const befores = [from, ...Array.map(keys, (k) => k.state)]
  return new Map(Array.flatMap(keys, (k, i) => {
    const start = starts[i] ?? 0
    const natural = Duration.toMillis(k.length.natural)
    const before = befores[i] ?? from
    const inner = Option.match(k.join, {
      onNone: () => [],
      onSome: (join) => join.moments?.(before, k.state, k.length.natural) ?? []
    })
    return [
      ...Array.map(inner, (m) => [m.name, start + m.share * natural] as const),
      ...Option.match(k.name, { onNone: () => [], onSome: (name) => [[name, start + natural] as const] })
    ]
  }))
}

/**
 * A move through moments: the body's track takes their place and act, the pose's own track their pose, each pose key
 * named like the body's so it lands on its namesake's time.
 */
export const through = (from: State, moments: Array.NonEmptyReadonlyArray<Moment>): Move.Move<State> => {
  // The body's keys all wear the pose it ends in, so its joins never mix a pose: a spring's ring stays in the act.
  const end = Array.lastNonEmpty(moments).state
  const body = Array.map(
    Array.filter(moments, (m) => m.only !== "pose"),
    (m) =>
      Move.key(POSE.take(end, m.state), {
        name: m.name,
        length: m.length,
        join: m.join ?? smooth,
        point: m.point,
        freeze: m.freeze
      })
  )
  const last = Array.of(Move.key(end))
  const made = Move.make(from, Array.isArrayNonEmpty(body) ? body : last)
  // A pose key with no length of its own runs from the pose key before to its namesake's time on the body.
  const times = timesOf(from, made.keys)
  const posed = Array.mapAccum(Array.filter(moments, (m) => m.only !== "body"), 0, (t, m) => {
    const length = m.length ?? Math.max(0, (times.get(m.name) ?? t) - t)
    const key = Move.key(m.state, { name: m.name, length, join: m.pose ?? smooth })
    return [t + Duration.toMillis(key.length.natural), key] as const
  })[1]
  return made.pipe(Move.alongside(Move.layer(POSE, Array.isArrayNonEmpty(posed) ? posed : last)))
}

/** `state` with its feet moved and acting `act`. */
export const at = (state: State, place: Partial<Place>, act: Partial<Act> = {}): State => ({
  ...state,
  place: { ...state.place, ...place },
  act: { ...STILL, ...act }
})

/** `state` in other numbers. */
export const wearing = (state: State, numbers: State["numbers"]): State => ({ ...state, numbers })

/** `state` with its lids at `lid`. */
export const lidded = (state: State, lid: number): State =>
  wearing(state, { ...state.numbers, eyes: { ...state.numbers.eyes, lid } })

/** `state` with its body's hop at `hop`. */
export const hopping = (state: State, hop: number): State =>
  wearing(state, { ...state.numbers, body: { ...state.numbers.body, hop } })

export const give = (natural: number, min: number): Move.Length => Move.length(natural, { min })

/**
 * The hit-stop for a contact its point lands or strikes at `speed` px/s, at `scale`: `PARCEL.freeze` frames when that
 * is force, and none when it isn't.
 */
export const freezeAt = (speed: number, scale: number): number => speed >= PARCEL.force * scale ? PARCEL.freeze : 0
