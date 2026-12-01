/**
 * Where a score's camera looks: a view round the parts a selector picks, the path between two views that zooms out
 * as far as it travels (van Wijk and Nuij's, "Smooth and efficient zooming and panning", 2003, as d3-interpolate's
 * `interpolateZoom` takes it), and a view that keeps a moving part in view.
 *
 * @since 0.1.0
 */
import type { Box, Picture } from "../../model/Mark.ts"
import type * as Part from "../../model/Part.ts"
import * as Selector from "../../model/Selector.ts"
import * as View from "../../picture/View.ts"

/** A view as its middle and its width, which the path walks, and its height as a share of its width. */
type Aim = readonly [x: number, y: number, width: number, tall: number]

const aimOf = (view: Box): Aim => [view.x + view.width / 2, view.y + view.height / 2, view.width, view.width <= 0 ? 1 : view.height / view.width]

const viewOf = ([x, y, width, tall]: Aim): Box => ({ x: x - width / 2, y: y - (width * tall) / 2, width, height: width * tall })

const RHO = Math.SQRT2

/**
 * The view part of the way along the path from one view to another, at a share from 0 to 1: the middle travels on a
 * line and the width swells as the path is long, so a far part is reached by zooming out and in, not by sliding. Two
 * views with one middle zoom between their widths, and a view with no width slides.
 */
export const between = (from: Box, to: Box, share: number): Box => {
  const [x0, y0, w0, tall0] = aimOf(from)
  const [x1, y1, w1, tall1] = aimOf(to)
  const tall = tall0 + (tall1 - tall0) * share
  const dx = x1 - x0
  const dy = y1 - y0
  const d2 = dx * dx + dy * dy
  if (w0 <= 0 || w1 <= 0) return viewOf([x0 + dx * share, y0 + dy * share, w0 + (w1 - w0) * share, tall])
  if (d2 < 1e-12) return viewOf([x0 + dx * share, y0 + dy * share, w0 * Math.exp(Math.log(w1 / w0) * share), tall])
  const d1 = Math.sqrt(d2)
  const b0 = (w1 * w1 - w0 * w0 + RHO ** 4 * d2) / (2 * w0 * RHO ** 2 * d1)
  const b1 = (w1 * w1 - w0 * w0 - RHO ** 4 * d2) / (2 * w1 * RHO ** 2 * d1)
  const r0 = Math.log(Math.sqrt(b0 * b0 + 1) - b0)
  const r1 = Math.log(Math.sqrt(b1 * b1 + 1) - b1)
  const s = share * ((r1 - r0) / RHO)
  const u = (w0 / (RHO ** 2 * d1)) * (Math.cosh(r0) * Math.tanh(RHO * s + r0) - Math.sinh(r0))
  // At the end the path is on the view it goes to, which the sums above miss by a rounding.
  return share >= 1 ? to : viewOf([x0 + u * dx, y0 + u * dy, (w0 * Math.cosh(r0)) / Math.cosh(RHO * s + r0), tall])
}

/** The ids of the marks a selector picks in a picture, by the model's parts. */
export const picked = (picture: Picture, selector: Selector.Selector, parts: ReadonlyArray<Part.Instance>): ReadonlyArray<string> =>
  Selector.marks(picture, selector, parts).map((mark) => mark.id)

/** The view a camera aims at: round the parts its selector picks, with its pad, or the whole picture for none. */
export const aimed = (picture: Picture, selector: Selector.Selector | null, pad: number, parts: ReadonlyArray<Part.Instance>): Box =>
  (selector === null ? undefined : View.around(picture, picked(picture, selector, parts), pad)) ?? View.whole(picture)

/** The smallest box that holds both. */
const union = (a: Box, b: Box): Box => {
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y }
}

/**
 * The view that keeps a moving part in view: the mean of the views round it over a window of time, so it moves
 * smoothly, and grown to hold the view round it now, so it never leaves.
 */
export const followed = (views: ReadonlyArray<Box>, now: Box): Box => {
  if (views.length === 0) return now
  const mean = (pick: (view: Box) => number) => views.reduce((sum, view) => sum + pick(view), 0) / views.length
  return union({ x: mean((view) => view.x), y: mean((view) => view.y), width: mean((view) => view.width), height: mean((view) => view.height) }, now)
}
