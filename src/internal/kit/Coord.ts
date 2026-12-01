/**
 * Where a chart draws its places and values: a cartesian coordinate, a box with its places across and its values up,
 * or flipped, as a horizontal chart is, with its places down and its values across; and a polar one, a circle's middle
 * and its radii, with a point at an angle and a distance from the middle, and a slice between two angles, each angle
 * clockwise from the top. A scale (Scale.ts) gives a place or a value as a part from 0 to 1, and a coordinate gives
 * where that part is drawn.
 */
import * as Mark from "../../model/Mark.ts"

/** A chart's box: its places across it and its values up it, or, flipped, its places down it and its values across. */
export type Cartesian = Readonly<{ box: Mark.Box; flip: boolean }>

/** A circle's middle, the radius a chart reaches out to and the one it starts from, 0 for a pie and more for a ring. */
export type Polar = Readonly<{ center: Mark.Point; outer: number; inner: number }>

/** A box drawn with its places across and its values up, or with `flip`, its places down and its values across. */
export const cartesian = (box: Mark.Box, flip = false): Cartesian => ({ box, flip })

/** A circle about its middle, out to `outer` and in from `inner`. */
export const polar = (center: Mark.Point, outer: number, inner = 0): Polar => ({ center, outer, inner })

/** Where a part of the way along the places and a part of the way up the values are drawn, each from 0 to 1. */
export const point = (coord: Cartesian, along: number, up: number): Mark.Point => {
  const { x, y, width, height } = coord.box
  return coord.flip ? { x: x + up * width, y: y + along * height } : { x: x + along * width, y: y + height - up * height }
}

/** How long the axis of places is: the box's width, or flipped, its height. */
export const across = (coord: Cartesian): number => (coord.flip ? coord.box.height : coord.box.width)

/** A rule at a value, from the first place's end of the box to the last's: a gridline, or the base bars stand on. */
export const rule = (coord: Cartesian, up: number): ReadonlyArray<Mark.Point> => [point(coord, 0, up), point(coord, 1, up)]

/**
 * A bar at a place, moved `offset` along the places from it and `size` thick, standing from one value to another,
 * each a part from 0 to 1 with `from` the lesser. Its width or height may be less than 0, for what draws it to hold.
 */
export const bar = (coord: Cartesian, along: number, offset: number, size: number, from: number, to: number): Mark.Box => {
  const { x, y, width, height } = coord.box
  return coord.flip
    ? { x: x + from * width, y: y + along * height + offset, width: (to - from) * width, height: size }
    : { x: x + along * width + offset, y: y + height - to * height, width: size, height: (to - from) * height }
}

/**
 * The point at an angle and a distance from the middle: the angle in radians clockwise from the top, a quarter turn
 * on from the x axis, so 0 is straight up, π/2 to the right and π straight down.
 *
 * NOTE: the other way was degrees, as `wedge` takes them, with the point at `sin` and `-cos` of the angle, as the
 * pie wrote its labels. A radar's axes are then a turn's part in degrees, and 65 of 70,068 radar drawings of its slips
 * write an axis's name 0.1 pixel over, where its place rounds the other way. To take it, write `x + Math.sin(angle *
 * Math.PI / 180) * distance` and `y - Math.cos(...) * distance`, and give the radar `(360 * i) / count`.
 */
export const toward = (coord: Polar, angle: number, distance: number): Mark.Point => {
  const turned = angle - Math.PI / 2
  return { x: coord.center.x + Math.cos(turned) * distance, y: coord.center.y + Math.sin(turned) * distance }
}

/** The slice from one angle to another between the circle's radii, in degrees clockwise from the top, as `Mark.Path.wedge` takes them. */
export const wedge = (coord: Polar, from: number, to: number): Mark.PathShape =>
  Mark.Path.wedge(coord.center.x, coord.center.y, coord.inner, coord.outer, from, to)
