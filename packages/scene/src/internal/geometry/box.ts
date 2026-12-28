/**
 * Plain axis-aligned boxes (`x`, `y`, `width`, `height`): finite or not, the box round flat points and round boxes,
 * grown, tested for overlap and for what they hold, and their centre and named spots. No Effect and no Schema: these
 * run in hot loops.
 */
import type * as Scene from "../scene/sceneTypes.ts"

type Box = Scene.Box
type Point = Scene.Point

/** Whether every number of a box is finite. */
export const isFiniteBox = (b: Box): boolean =>
  Number.isFinite(b.x) && Number.isFinite(b.y) && Number.isFinite(b.width) && Number.isFinite(b.height)

/**
 * The box round runs of flat points (`x0, y0, x1, y1, …`), NaN when there are none or one is not a number: so a shape
 * that cannot be drawn is told by its box (`isFiniteBox`), where `boxOfFlat` passes over what is not a number.
 */
export const boxOfAll = (runs: Iterable<{ readonly points: ArrayLike<number> }>): Box => {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const { points: p } of runs) {
    for (let i = 0; i + 1 < p.length; i += 2) {
      x0 = Math.min(x0, p[i] ?? 0)
      x1 = Math.max(x1, p[i] ?? 0)
      y0 = Math.min(y0, p[i + 1] ?? 0)
      y1 = Math.max(y1, p[i + 1] ?? 0)
    }
  }
  return x0 === Infinity && x1 === -Infinity
    ? { x: NaN, y: NaN, width: NaN, height: NaN }
    : { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
}

/** The box round a flat list of points (`x0, y0, x1, y1, …`), what is not a number passed over; none for no points. */
export const boxOfFlat = (p: ArrayLike<number>): Box | undefined => {
  if (p.length < 2) return undefined
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (let i = 0; i + 1 < p.length; i += 2) {
    const x = p[i] ?? 0
    const y = p[i + 1] ?? 0
    if (x < x0) x0 = x
    if (x > x1) x1 = x
    if (y < y0) y0 = y
    if (y > y1) y1 = y
  }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
}

/** The box round some boxes, those with a number that is not finite left out; none when none is left. */
export const union = (boxes: Iterable<Box>): Box | undefined => {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const b of boxes) {
    if (!isFiniteBox(b)) continue
    x0 = Math.min(x0, b.x)
    y0 = Math.min(y0, b.y)
    x1 = Math.max(x1, b.x + b.width)
    y1 = Math.max(y1, b.y + b.height)
  }
  return x0 === Infinity ? undefined : { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
}

/** A box grown by `by` on every side (shrunk when negative). */
export const inflate = (b: Box, by: number): Box => ({
  x: b.x - by,
  y: b.y - by,
  width: b.width + 2 * by,
  height: b.height + 2 * by
})

/** Whether two boxes overlap by more than `slack` (touching edges do not, at 0; a negative slack lets them be apart). */
export const overlaps = (a: Box, b: Box, slack = 0): boolean =>
  a.x < b.x + b.width - slack && b.x < a.x + a.width - slack && a.y < b.y + b.height - slack &&
  b.y < a.y + a.height - slack

/** Whether a box holds a point, or another box whole: on its edges too, and past them by no more than `slack`. */
export const contains = (b: Box, it: Point & Partial<Box>, slack = 0): boolean =>
  it.x >= b.x - slack && it.y >= b.y - slack && it.x + (it.width ?? 0) <= b.x + b.width + slack &&
  it.y + (it.height ?? 0) <= b.y + b.height + slack

/** A box's centre. */
export const center = (b: Box): Point => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 })

/** The point at shares `(u, v)` of a box: `[0, 0]` its top left, `[1, 1]` its bottom right. */
export const spot = (b: Box, u: number, v: number): Point => ({ x: b.x + u * b.width, y: b.y + v * b.height })
