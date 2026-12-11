/**
 * Parcel's state as a script moves it (DESIGN-3 §4, §5, §10): the drawing's state, and what the motion keeps beside
 * it. The body's track moves where it stands and how it acts (its place, and the squash, lift, rack and bulge of a hop
 * or a stomp, laid over its pose's own); the pose's track moves its numbers and which pose each layer holds. It keeps
 * the poses made by hand, knows the part it stands on and its last touch, so its manner can tell from two states what
 * happened between them.
 *
 * @since 0.1.0
 */
import * as Mix from "effect-diagram/Mix"
import * as Stage from "effect-diagram/Stage"
import * as Optic from "effect/Optic"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as Body from "./Body.ts"
import * as Parcel from "./Parcel.ts"
import * as Poses from "./Poses.ts"

/**
 * How Parcel acts, over its pose: its squash times the pose's, and its lift, rack and bulge added to the pose's. A
 * hop's crouch, stretch and landing are these, so a pose that changes meanwhile changes the pose and leaves the act.
 */
export const Act = /*#__PURE__*/ Schema.Struct({
  squash: Schema.Finite,
  lift: Schema.Finite,
  rack: Schema.Finite,
  bulge: Schema.Finite
})
export type Act = typeof Act.Type

/** No act: the pose as it is. */
export const STILL: Act = { squash: 1, lift: 0, rack: 0, bulge: 0 }

/** Its last touch: how many it has made, the part, a hover or a press, and the press's clicks. */
export const Touch = /*#__PURE__*/ Schema.Struct({
  count: Schema.Int,
  part: Stage.Part,
  kind: /*#__PURE__*/ Schema.Literals(["none", "hover", "press"]),
  clicks: Schema.Int,
  /** What touched: its feet, a mitten, or, with no mittens on, a corner of its box. */
  by: /*#__PURE__*/ Schema.Literals(["feet", "hand", "corner"])
})
export type Touch = typeof Touch.Type

/** Where it stands: its feet, its scale, and its turn about its feet, which turns the short way round. */
const place = () =>
  Schema.Struct({
    ...Parcel.State.fields.place.fields,
    // A flip is keyed at its thirds, each a turn of less than half, so the short way round is the way it spins.
    rotate: Schema.Finite.annotate(Mix.angle)
  })
export const Place = /*#__PURE__*/ place()

/** Parcel as a script moves it. */
const state = () =>
  Schema.Struct({
    ...Parcel.State.fields,
    place: Place,
    act: Act,
    /** The part it stands on; the empty string offstage. */
    on: Schema.String,
    held: Poses.Held,
    /** The poses made by hand, by name (DESIGN-3 §10): what a drop saved, which a script takes by name. */
    poses: Poses.Saved,
    touch: Touch
  })
export const State = /*#__PURE__*/ state()
export type State = typeof State.Type
export type Place = typeof Place.Type

/** The numbers drawn: the pose's, with the act laid over them. */
export const acted = (numbers: Body.Numbers, act: Act): Body.Numbers => ({
  ...numbers,
  body: {
    ...numbers.body,
    squash: numbers.body.squash * act.squash,
    hop: numbers.body.hop + act.lift,
    rack: numbers.body.rack + act.rack,
    bulge: numbers.body.bulge + act.bulge
  }
})

/** The state the drawing draws: its numbers acted. */
export const drawn = (state: State): Parcel.State => ({
  place: state.place,
  build: state.build,
  numbers: acted(state.numbers, state.act),
  look: state.look,
  mittens: state.mittens,
  ...(state.shadow === undefined ? {} : { shadow: state.shadow })
})

/** The pose's part of the state: the numbers and which pose each layer holds. Its own track. */
export const pose = /*#__PURE__*/ Optic.id<State>().pick(["numbers", "held"])

/**
 * Parcel in the pose a name holds, an attitude or a layer's pose (the table's or one made by hand), looking at the
 * camera: what a script's `Posed` of the name makes, and what a drag onto the pose shows. None if unknown.
 */
export const posedAs = (state: State, name: string): Option.Option<State> =>
  Option.map(
    Poses.heldBy(state.held, name, state.poses),
    (held) => ({ ...state, held, numbers: Poses.numbersOf(held, state.poses) })
  )

/** Parcel offstage, at a scale, at ease: where a script starts it. */
export const offstage = (scale: number, options?: { readonly mittens?: boolean | undefined }): State => ({
  place: { x: 0, y: 0, scale, rotate: 0 },
  build: Body.build,
  numbers: Poses.numbersOf(Poses.AT_EASE),
  look: "house",
  mittens: options?.mittens ?? false,
  act: STILL,
  on: "",
  held: Poses.AT_EASE,
  poses: Poses.NONE,
  touch: { count: 0, part: "", kind: "none", clicks: 0, by: "feet" }
})
