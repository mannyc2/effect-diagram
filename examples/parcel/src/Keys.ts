/**
 * How Parcel's moves are written (DESIGN-3 §8): its joins, read off its Schema, and a move as moments, the body's
 * track taking their place and act and the pose's own track their pose, named alike so the two land together however
 * the planner fits the body. What each move is, and when Parcel makes it, is `Manner`'s.
 *
 * @since 0.1.0
 */
import * as Mix from "effect-diagram/Mix"
import type * as Motion from "effect-diagram/Motion"
import * as Move from "effect-diagram/Move"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Optic from "effect/Optic"
import * as Schema from "effect/Schema"
import { PARCEL } from "./Constants.ts"
import { type Act, Place, pose, State, STILL } from "./State.ts"

export type Curve = Motion.Curve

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

/** A flight: the feet on the arc under `gravity`, the turn along `curve`, the act straight. */
export const flight = (gravity: number, curve: Curve): Mix.Join<State> =>
  Mix.struct(linear, { place: Mix.focus(Mix.join(places, curve), FEET, Mix.arc(gravity)) })

/** A step: across along one curve, up or down along another. */
export const stepping = (across: Curve, up: Curve): Mix.Join<State> =>
  Mix.struct(smooth, { place: Mix.struct(Mix.join(places, across), { y: Mix.join(numbers, up) }) })

/** A moment of a move: its state, the length of the way into it and how, and what touches there. */
export interface Moment {
  readonly name: string
  readonly state: State
  readonly length: Move.Length | number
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
  const posed = Array.map(
    Array.filter(moments, (m) => m.only !== "body"),
    (m) => Move.key(m.state, { name: m.name, length: m.length, join: m.pose ?? smooth })
  )
  const last = Array.of(Move.key(end))
  return Move.make(from, Array.isArrayNonEmpty(body) ? body : last).pipe(
    Move.alongside(Move.layer(POSE, Array.isArrayNonEmpty(posed) ? posed : last))
  )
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

/** A moment's natural length, in ms. */
export const naturalOf = (length: Move.Length | number): number =>
  typeof length === "number" ? length : Duration.toMillis(length.natural)

/**
 * The hit-stop for a contact its point lands or strikes at `speed` px/s, at `scale`: `PARCEL.freeze` frames when that
 * is force, and none when it isn't.
 */
export const freezeAt = (speed: number, scale: number): number => speed >= PARCEL.force * scale ? PARCEL.freeze : 0
