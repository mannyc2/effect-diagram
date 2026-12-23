/**
 * How resvg fills a filter's region with a picture that repeats, and where to lay the picture so that what is left of a
 * region cut near the canvas (`near.ts`) is filled as all of it would be. Resvg counts both in whole device pixels. It
 * draws the picture from the pixel the region starts in, scaled as the map scales but never turned; and it repeats what
 * of the picture falls in the box around where it is laid, which is wider than the picture where the map turns. Plain.
 */
import * as Geometry from "@effect-diagram/scene/Geometry"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import { through } from "./near.ts"
import type { Place } from "./near.ts"

type Box = Scene.Box
type Point = Scene.Point

/** The device pixel that holds a place on the canvas. */
const pixelOf = (p: Place, at: Point): Point => ({ x: Math.floor(at.x * p.scale), y: Math.floor(at.y * p.scale) })

/** A box moved so that the box around it on the canvas starts at `to`; as it is when a map flattens it. */
const startingAt = (p: Place, box: Box, to: Point): Box => {
  const back = Geometry.invert(p.map)
  if (back === undefined) return box
  const now = through(box, p.map)
  const from = Geometry.apply(back, now)
  const moved = Geometry.apply(back, to)
  return { ...box, x: box.x + moved.x - from.x, y: box.y + moved.y - from.y }
}

/**
 * A filter's region moved by half a device pixel at most, to start in the middle of the pixel it starts in. It covers
 * the same pixels. But numbers are written to a hundredth, and one that started at a pixel's edge could be read as
 * starting a pixel before.
 */
export const onPixel = (p: Place, region: Box): Box => {
  const at = pixelOf(p, through(region, p.map))
  return startingAt(p, region, { x: (at.x + 0.5) / p.scale, y: (at.y + 0.5) / p.scale })
}

/** A picture laid for a filter to repeat. */
export interface Tiled {
  /** The square it is laid in: at the region's corner, in the space the region is in. */
  readonly laid: Box
  /** The maps to draw it through from that corner: one, or more where it starts inside itself, each a part of it. */
  readonly maps: ReadonlyArray<Scene.Matrix>
}

/**
 * A picture `side` units square laid for `region`, which is `whole` or what is left of it. The square is as large as
 * the picture still fills when the map turns, and ends in the middle of a pixel, as it is rounded up to whole ones; the
 * picture is drawn to fill those, so that its parts meet at a pixel's edge. It starts as many pixels into itself as it
 * would have gone on from where `whole` starts.
 */
export const tiled = (p: Place, whole: Box, region: Box, side: number): Tiled => {
  const [a, b, c, d] = p.map
  // How many pixels a unit of the picture is drawn in, and the box around a unit of the space.
  const unit = { x: Math.hypot(a, c) * p.scale, y: Math.hypot(b, d) * p.scale }
  const box = { x: (Math.abs(a) + Math.abs(c)) * p.scale, y: (Math.abs(b) + Math.abs(d)) * p.scale }
  // A turned map's scale of 1 comes out a hair under it.
  const ends = (each: number): number => Math.max(1, Math.floor(side * each + 1e-6)) - 0.5
  const width = Math.min(side, ends(unit.x) / box.x, ends(unit.y) / box.y)
  const every = { x: Math.ceil(width * box.x), y: Math.ceil(width * box.y) }
  const start = through(region, p.map)
  const from = pixelOf(p, through(whole, p.map))
  const to = pixelOf(p, start)
  const parts = (past: number, pixels: number, each: number): ReadonlyArray<number> => {
    const into = past - Math.floor(past / pixels) * pixels
    return into > 0 ? [-into / each, (pixels - into) / each] : [0]
  }
  const xs = parts(to.x - from.x, every.x, unit.x)
  const ys = parts(to.y - from.y, every.y, unit.y)
  return {
    laid: startingAt(p, { x: region.x, y: region.y, width, height: width }, start),
    maps: Array.flatMap(
      ys,
      (y) => Array.map(xs, (x): Scene.Matrix => [every.x / (side * unit.x), 0, 0, every.y / (side * unit.y), x, y])
    )
  }
}
