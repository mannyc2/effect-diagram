/** Path data for the plain forms, so a shape reads as what it is made of. */
import * as Array from "effect/Array"
import * as Number from "effect/Number"

type At = readonly [x: number, y: number]

const n = (v: number) => Number.round(v, 2)
const through = (points: ReadonlyArray<At>) => Array.join(Array.map(points, ([x, y]) => `${n(x)} ${n(y)}`), "L")

/** A box, its corners rounded by `r`. */
export const box = (x: number, y: number, w: number, h: number, r = 0): string =>
  r === 0
    ? `M${n(x)} ${n(y)}h${n(w)}v${n(h)}h${n(-w)}Z`
    : `M${n(x + r)} ${n(y)}h${n(w - 2 * r)}a${r} ${r} 0 0 1 ${r} ${r}v${n(h - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${r}` +
      `h${n(2 * r - w)}a${r} ${r} 0 0 1 ${-r} ${-r}v${n(2 * r - h)}a${r} ${r} 0 0 1 ${r} ${-r}Z`

/** A disc about its middle. */
export const disc = (cx: number, cy: number, rx: number, ry = rx): string =>
  `M${n(cx - rx)} ${n(cy)}a${n(rx)} ${n(ry)} 0 1 1 ${n(2 * rx)} 0a${n(rx)} ${n(ry)} 0 1 1 ${n(-2 * rx)} 0Z`

/** A closed form through some points. */
export const poly = (...points: ReadonlyArray<At>): string => `M${through(points)}Z`

/** A line through some points. */
export const line = (...points: ReadonlyArray<At>): string => `M${through(points)}`
