// A mark's outline as straight runs of points on the page, its curves cut into pieces, its turn and scale applied:
// what a goal reads (effect-diagram/drag's `Goal`), what a contact's check measures to and what a floor is read from
// (effect-diagram/score/act's `Contact` and `Put`).
import { Predicate } from "effect"
import * as Mark from "../../model/Mark.ts"
import type { Box, Point } from "../../model/Mark.ts"

/** A cubic's point at u. */
const cubic = (a: number, b: number, c: number, d: number, u: number): number => {
  const v = 1 - u
  return v * v * v * a + 3 * v * v * u * b + 3 * v * u * u * c + u * u * u * d
}

/** A shape's outline as runs of points in its own space, a curve cut into 32 straight pieces, an ellipse into 128. */
const own = (shape: Mark.Shape): ReadonlyArray<ReadonlyArray<Point>> => {
  switch (shape.type) {
    case "box":
    case "text": {
      const { x, y, width: w, height: h } = shape
      return [[{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }, { x, y }]]
    }
    case "ellipse":
      return [Array.from({ length: 129 }, (_, i) => ({ x: shape.cx + shape.rx * Math.cos((i / 128) * 2 * Math.PI), y: shape.cy + shape.ry * Math.sin((i / 128) * 2 * Math.PI) }))]
    case "path": {
      const runs: Array<Array<Point>> = []
      let run: Array<Point> = []
      let start: Point = { x: 0, y: 0 }
      let at: Point = start
      for (const segment of shape.segments) {
        if (segment[0] === "M") {
          if (run.length > 0) runs.push(run)
          start = { x: segment[1], y: segment[2] }
          at = start
          run = [start]
        } else if (segment[0] === "L") {
          at = { x: segment[1], y: segment[2] }
          run.push(at)
        } else if (segment[0] === "C") {
          const from = at
          for (let i = 1; i <= 32; i++) run.push({ x: cubic(from.x, segment[1], segment[3], segment[5], i / 32), y: cubic(from.y, segment[2], segment[4], segment[6], i / 32) })
          at = { x: segment[5], y: segment[6] }
        } else {
          run.push(start)
          at = start
        }
      }
      if (run.length > 0) runs.push(run)
      return runs
    }
  }
}

/** A mark's outline on the page: its shape's runs, each point carried by the mark's scale and turn. */
export const runsOf = (mark: Mark.Mark): ReadonlyArray<ReadonlyArray<Point>> => own(mark.shape).map((run) => run.map((each) => Mark.place(mark, each)))

/** Whether a run ends where it starts, so it has an inside. */
export const closed = (run: ReadonlyArray<Point>): boolean => {
  const [first, last] = [run[0], run[run.length - 1]]
  return run.length > 2 && first !== undefined && last !== undefined && Math.hypot(first.x - last.x, first.y - last.y) < 1e-6
}

/** The nearest point to `p` on the line from a to b. */
export const onLine = (p: Point, a: Point, b: Point): Point => {
  const [dx, dy] = [b.x - a.x, b.y - a.y]
  const length = dx * dx + dy * dy
  const u = length === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length))
  return { x: a.x + u * dx, y: a.y + u * dy }
}

/** Whether a point is inside runs, by the even-odd rule, as SVG fills a path of several. */
export const inside = (p: Point, runs: ReadonlyArray<ReadonlyArray<Point>>): boolean => {
  let isIn = false
  for (const run of runs) {
    for (let i = 0, j = run.length - 1; i < run.length; j = i++) {
      const [a, b] = [run[i], run[j]]
      if (a === undefined || b === undefined) continue
      if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) isIn = !isIn
    }
  }
  return isIn
}

/** How near two things come: the nearest point drawn, the nearest point of what it is measured to, and the distance between. */
export type Near = Readonly<{ drawn: Point; on: Point; distance: number }>

/** Whether a target is a box, which has a size, and not a point or a part's name. */
export const isBox = (at: string | Point | Box): at is Box => Predicate.hasProperty(at, "width")

/** A box's outline, as a closed run, or its one line where it has no height or no width. */
const edgesOf = (box: Box): ReadonlyArray<Point> => [{ x: box.x, y: box.y }, { x: box.x + box.width, y: box.y }, { x: box.x + box.width, y: box.y + box.height }, { x: box.x, y: box.y + box.height }, { x: box.x, y: box.y }]

/** Whether a point is in a box, its edges counted. */
const inBox = (p: Point, box: Box): boolean => p.x >= box.x && p.x <= box.x + box.width && p.y >= box.y && p.y <= box.y + box.height

/** Where two lines cross, or none. */
const crossing = (a: Point, b: Point, c: Point, d: Point): Point | undefined => {
  const [rx, ry, sx, sy] = [b.x - a.x, b.y - a.y, d.x - c.x, d.y - c.y]
  const cross = rx * sy - ry * sx
  if (Math.abs(cross) < 1e-12) return undefined
  const [u, v] = [((c.x - a.x) * sy - (c.y - a.y) * sx) / cross, ((c.x - a.x) * ry - (c.y - a.y) * rx) / cross]
  return u >= 0 && u <= 1 && v >= 0 && v <= 1 ? { x: a.x + u * rx, y: a.y + u * ry } : undefined
}

/** The nearest points of two lines, the first's then the second's: where they cross, or an end of one and its nearest on the other. */
const between = (a: Point, b: Point, c: Point, d: Point): Near => {
  const met = crossing(a, b, c, d)
  if (met !== undefined) return { drawn: met, on: met, distance: 0 }
  const pairs: ReadonlyArray<readonly [Point, Point]> = [[a, onLine(a, c, d)], [b, onLine(b, c, d)], [onLine(c, a, b), c], [onLine(d, a, b), d]]
  return pairs.reduce<Near>((best, [drawn, on]) => {
    const distance = Math.hypot(drawn.x - on.x, drawn.y - on.y)
    return distance < best.distance ? { drawn, on, distance } : best
  }, { drawn: a, on: c, distance: Infinity })
}

/**
 * How near a mark's drawing comes to a point or a box of the page, its turn and scale applied, and its stroke's ink,
 * half its width beyond the outline, counted as drawn: none where nothing is drawn. A point inside a filled shape, or
 * a box that meets it, is on it, at no distance.
 */
export const nearestOf = (mark: Mark.Mark, at: Point | Box): Near | undefined => {
  const runs = runsOf(mark)
  const filled = mark.fill !== undefined && mark.fill !== "none"
  const target = isBox(at) ? edgesOf(at) : [at]
  const touched = target.find((point) => filled && inside(point, runs))
  if (touched !== undefined) return { drawn: touched, on: touched, distance: 0 }
  if (isBox(at)) {
    const within = runs.flat().find((point) => inBox(point, at))
    if (within !== undefined) return { drawn: within, on: within, distance: 0 }
  }
  let best: Near | undefined
  for (const run of runs) {
    for (let i = 0; i < run.length; i++) {
      const [a, b] = [run[i], run[i + 1] ?? run[i]]
      if (a === undefined || b === undefined) continue
      for (let j = 0; j < target.length; j++) {
        const [c, d] = [target[j], target[j + 1] ?? target[j]]
        if (c === undefined || d === undefined) continue
        const near = between(a, b, c, d)
        if (best === undefined || near.distance < best.distance) best = near
      }
    }
  }
  const ink = mark.stroke !== undefined && mark.stroke !== "none" ? (mark.strokeWidth ?? 1) / 2 : 0
  return best === undefined ? undefined : { ...best, distance: Math.max(0, best.distance - ink) }
}
