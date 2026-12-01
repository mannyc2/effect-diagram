/**
 * Where words go so they're clear of the words placed before them: walked round a circle from an angle, a step at a
 * time, to the first spot whose box clears every box taken, which they then take; where a slice's words go, inside
 * it or walked round its rim, as a pie writes its shares; and the first of a few spots inside a box that's clear, as
 * a quadrant chart writes a point's words below it, above it, beside it or under its quadrant's name.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/pie/render.ts, src/diagrams/quadrant/render.ts), Copyright (c)
 * 2026 kepano, MIT License; the licence's text is in test/corpus/LICENSE-pele.
 */
import type { Box, Point } from "../../model/Mark.ts"
import * as Coord from "./Coord.ts"

/** The boxes the words placed before take, which a placing adds its own to. */
export type Taken = Array<Box>

/** A width and a height, in pixels. */
type Size = Readonly<{ width: number; height: number }>

/** How far out from the rim words walked round it sit at the least, in pixels. */
const RIM = 14

/** Whether two boxes are apart by `space`, across or down. */
const apart = (a: Box, b: Box, space: number): boolean =>
  a.x + a.width + space <= b.x || b.x + b.width + space <= a.x || a.y + a.height + space <= b.y || b.y + b.height + space <= a.y

/** A box of a size about its middle. */
export const about = (middle: Point, size: Size): Box => ({ x: middle.x - size.width / 2, y: middle.y - size.height / 2, width: size.width, height: size.height })

/**
 * The middle of the first box of a size round a circle, at a distance from its middle, from an angle on clockwise 2
 * pixels of arc a step and once round at most, that is 2 pixels clear of every box taken; the box is then taken.
 */
export const around = (coord: Coord.Polar, angle: number, distance: number, size: Size, taken: Taken): Point => {
  let at = angle
  for (let step = 0; step < 360 && !taken.every((other) => apart(about(Coord.toward(coord, at, distance), size), other, 2)); step++) at += 2 / distance
  const point = Coord.toward(coord, at, distance)
  taken.push(about(point, size))
  return point
}

/** Where a slice's words go: their middle, whether it's outside the slice, and the box they take there. */
export type OnSlice = Readonly<{ point: Point; outside: boolean; box: Box }>

/**
 * Where the words of a slice from one angle to another, in degrees, go: inside it, `at` of the way out, or of the way
 * to the middle of a ring's band where it has a hole, at 0.75; or walked round the rim, clear of the words placed there
 * before, as boxes `height` high, where they're asked outside, or where `auto` finds the slice too narrow across at
 * that distance to hold them. Words round the rim sit as far out as they reach along their angle, 14 pixels at least.
 */
export const slice = (coord: Coord.Polar, from: number, to: number, share: number, words: Size, how: Readonly<{ place: "inside" | "outside" | "auto"; at: number; height: number }>, taken: Taken): OnSlice => {
  const mid = ((from + to) / 2) * (Math.PI / 180)
  const outside = how.place === "outside" || (how.place === "auto" && share < 0.5 && 2 * coord.outer * how.at * Math.sin(share * Math.PI) < words.width + 6)
  const reach = (words.width / 2) * Math.abs(Math.sin(mid)) + (words.height / 2) * Math.abs(Math.cos(mid))
  const point = outside
    ? around(coord, mid, coord.outer + Math.max(RIM, reach), { width: words.width, height: how.height }, taken)
    : Coord.toward(coord, mid, coord.inner > 0 ? ((coord.outer + coord.inner) / 2) * (how.at / 0.75) : coord.outer * how.at)
  return { point, outside, box: about(point, words) }
}

/** A spot words may go: their middle, and how far in from the box's sides they slide across to stay inside it, where they may. */
export type Spot = Readonly<{ x: number; y: number; slide?: number | undefined }>

/**
 * Where words of a size go among spots: in each round, the first spot inside the box whose words clear every box
 * taken from the round's first on, a box of no size clearing all; or the first inside the box where none is clear in
 * any round, or the first spot where none is inside. A spot that slides is moved across to inside the box, `slide` in
 * from its sides, where the words are narrower than it. The words' box is then taken; with none taken, the first spot
 * inside the box is clear.
 */
export const first = (spots: readonly [Spot, ...ReadonlyArray<Spot>], size: Size, box: Box, taken: Taken | undefined, rounds: ReadonlyArray<number>): Point => {
  const [across, down] = [size.width / 2, size.height / 2]
  const inside = spots.flatMap(({ x: given, y, slide }) => {
    const x = slide !== undefined && size.width < box.width ? Math.min(Math.max(given, box.x + across + slide), box.x + box.width - across - slide) : given
    return x - across < box.x || x + across > box.x + box.width || y - down < box.y || y + down > box.y + box.height ? [] : [{ x, y }]
  })
  const clear = ({ x, y }: Point, from: number): boolean =>
    taken === undefined || taken.every((other, at) => at < from || other.width <= 0 || other.height <= 0 || !(x - across < other.x + other.width && x + across > other.x && y - down < other.y + other.height && y + down > other.y))
  const { x, y } = rounds.reduce<Point | undefined>((found, from) => found ?? inside.find((spot) => clear(spot, from)), undefined) ?? inside[0] ?? spots[0]
  taken?.push(about({ x, y }, size))
  return { x, y }
}
