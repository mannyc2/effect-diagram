/**
 * Where Parcel faces and looks (DESIGN-3 §8: a pose's `toward`): its body turned to face across the page, and its
 * eyes on a point from where the drawing puts them. Parcel's own; the library has no gaze.
 *
 * @since 0.1.0
 */
import * as Motion from "effect-diagram/Motion"
import type * as Stage from "effect-diagram/Stage"
import * as Number from "effect/Number"
import type * as Body from "./Body.ts"
import * as Constants from "./Constants.ts"
import * as Drawing from "./Drawing.ts"
import { acted, type State } from "./State.ts"

type Point = Stage.Point

/** Its body's turn facing a way across the page, in degrees: right is +1, left -1, the camera 0. */
export const facing = (way: number): number =>
  way > 0
    ? Motion.lerp(0, Constants.PARCEL.facing.right, Math.min(1, way))
    : Motion.lerp(0, Constants.PARCEL.facing.left, Math.min(1, -way))

/** Numbers facing a way. */
export const faced = (numbers: Body.Numbers, way: number): Body.Numbers => ({
  ...numbers,
  body: { ...numbers.body, turn: facing(way) }
})

/** Numbers looking at a point of the stage, its eyes turned to it from where the drawing puts them. */
export const lookingAt = (state: State, numbers: Body.Numbers, point: Point): Body.Numbers => {
  const eyes = Drawing.points(state.build, acted(numbers, state.act), state.place)["eyes"] ?? state.place
  const d = { x: point.x - eyes.x, y: eyes.y - point.y }
  const far = Math.max(Math.hypot(d.x, d.y), Constants.PARCEL.look.near * state.place.scale, 1e-6)
  const clamp = (v: number) => Number.clamp(v, { minimum: -1, maximum: 1 })
  return { ...numbers, eyes: { ...numbers.eyes, gazeX: clamp(d.x / far), gazeY: clamp(d.y / far) } }
}

/** Numbers turned to a point when it is far enough across to turn for, and looking at it. */
export const toward = (state: State, numbers: Body.Numbers, point: Point): Body.Numbers => {
  const dx = point.x - state.place.x
  const turned = Math.abs(dx) <= Constants.PARCEL.look.turnPast * state.place.scale
    ? numbers
    : faced(
      numbers,
      Number.clamp(dx / (Constants.PARCEL.look.turnOver * state.place.scale), { minimum: -0.5, maximum: 0.5 })
    )
  return lookingAt(state, turned, point)
}
