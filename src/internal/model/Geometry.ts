/**
 * The geometry a drawing is laid out with, in pixels: points, boxes and their sides, the cubic curves a line is drawn
 * with, and what is worked out from them, such as where two meet and how a line is cut short for its arrowhead.
 */

export type Point = Readonly<{ x: number; y: number }>

export type Box = Readonly<{ x: number; y: number; width: number; height: number }>

export type Side = "left" | "right" | "top" | "bottom"

export type Curve = Readonly<{ start: Point; c1: Point; c2: Point; end: Point }>

export const right = (box: Box): number => box.x + box.width

export const bottom = (box: Box): number => box.y + box.height

export const center = (box: Box): Point => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 })

export const overlaps = (a: Box, b: Box): boolean =>
  a.x < right(b) && b.x < right(a) && a.y < bottom(b) && b.y < bottom(a)

export const shrink = (box: Box, by: number): Box => ({
  x: box.x + by,
  y: box.y + by,
  width: Math.max(0, box.width - by * 2),
  height: Math.max(0, box.height - by * 2)
})

export const inside = (box: Box, point: Point): boolean =>
  point.x > box.x && point.x < right(box) && point.y > box.y && point.y < bottom(box)

export const within = (outer: Box, box: Box): boolean =>
  box.x >= outer.x && box.y >= outer.y && right(box) <= right(outer) && bottom(box) <= bottom(outer)

export const union = (boxes: ReadonlyArray<Box>): Box => {
  if (boxes.length === 0) return { x: 0, y: 0, width: 0, height: 0 }
  const x = Math.min(...boxes.map((box) => box.x))
  const y = Math.min(...boxes.map((box) => box.y))
  return { x, y, width: Math.max(...boxes.map(right)) - x, height: Math.max(...boxes.map(bottom)) - y }
}

export const clip = (box: Box, toward: Point): Point => {
  const middle = center(box)
  const dx = toward.x - middle.x
  const dy = toward.y - middle.y
  if (dx === 0 && dy === 0) return middle
  const across = dx === 0 ? Infinity : box.width / 2 / Math.abs(dx)
  const down = dy === 0 ? Infinity : box.height / 2 / Math.abs(dy)
  const t = Math.min(across, down)
  return { x: middle.x + dx * t, y: middle.y + dy * t }
}

export const sideToward = (from: Box, to: Box): Side => {
  if (to.x >= right(from)) return "right"
  if (right(to) <= from.x) return "left"
  return center(to).y >= center(from).y ? "bottom" : "top"
}

export const opposite = (side: Side): Side =>
  side === "left" ? "right" : side === "right" ? "left" : side === "top" ? "bottom" : "top"

export const isAcross = (side: Side): boolean => side === "left" || side === "right"

export const sideLength = (box: Box, side: Side): number => (isAcross(side) ? box.height : box.width)

export const onSide = (box: Box, side: Side, offset: number): Point => {
  const middle = center(box)
  switch (side) {
    case "left":
      return { x: box.x, y: middle.y + offset }
    case "right":
      return { x: right(box), y: middle.y + offset }
    case "top":
      return { x: middle.x + offset, y: box.y }
    case "bottom":
      return { x: middle.x + offset, y: bottom(box) }
  }
}

export const straight = (start: Point, end: Point): Curve => ({
  start,
  c1: { x: start.x + (end.x - start.x) / 3, y: start.y + (end.y - start.y) / 3 },
  c2: { x: start.x + ((end.x - start.x) * 2) / 3, y: start.y + ((end.y - start.y) * 2) / 3 },
  end
})

export const across = (start: Point, end: Point): Curve => {
  const middle = (start.x + end.x) / 2
  return { start, c1: { x: middle, y: start.y }, c2: { x: middle, y: end.y }, end }
}

export const upDown = (start: Point, end: Point): Curve => {
  const middle = (start.y + end.y) / 2
  return { start, c1: { x: start.x, y: middle }, c2: { x: end.x, y: middle }, end }
}

export const between = (start: Point, startSide: Side, end: Point): Curve =>
  isAcross(startSide) ? across(start, end) : upDown(start, end)

export const pointAt = (curve: Curve, t: number): Point => {
  const u = 1 - t
  const a = u * u * u
  const b = 3 * u * u * t
  const c = 3 * u * t * t
  const d = t * t * t
  return {
    x: a * curve.start.x + b * curve.c1.x + c * curve.c2.x + d * curve.end.x,
    y: a * curve.start.y + b * curve.c1.y + c * curve.c2.y + d * curve.end.y
  }
}

export const sample = (curve: Curve, steps = 32): ReadonlyArray<Point> =>
  Array.from({ length: steps + 1 }, (_, index) => pointAt(curve, index / steps))

export const crosses = (curve: Curve, box: Box): boolean => {
  const bx = box.x, by = box.y, br = bx + box.width, bb = by + box.height
  if (br <= bx || bb <= by) return false
  const { start: s, c1, c2, end: e } = curve
  if ((s.x <= bx && c1.x <= bx && c2.x <= bx && e.x <= bx) || (s.x >= br && c1.x >= br && c2.x >= br && e.x >= br)) return false
  if ((s.y <= by && c1.y <= by && c2.y <= by && e.y <= by) || (s.y >= bb && c1.y >= bb && c2.y >= bb && e.y >= bb)) return false
  for (let i = 0; i <= 32; i++) if (inside(box, pointAt(curve, i / 32))) return true
  return false
}

const unit = (from: Point, to: Point): Point => {
  const dx = to.x - from.x, dy = to.y - from.y, len = Math.hypot(dx, dy)
  return len === 0 ? { x: 0, y: 0 } : { x: dx / len, y: dy / len }
}

const endDirection = (curve: Curve): Point => {
  for (const before of [curve.c2, curve.c1, curve.start]) {
    const direction = unit(before, curve.end)
    if (direction.x !== 0 || direction.y !== 0) return direction
  }
  return { x: 1, y: 0 }
}

export const reverse = (curve: Curve): Curve => ({ start: curve.end, c1: curve.c2, c2: curve.c1, end: curve.start })

export const ARROW = { length: 8, width: 9 }

export const trimEnd = (curve: Curve, by: number): Curve => {
  const direction = endDirection(curve)
  return { ...curve, end: { x: curve.end.x - direction.x * by, y: curve.end.y - direction.y * by } }
}

const isStraight = (curve: Curve): boolean => {
  const direction = unit(curve.start, curve.end)
  return [curve.c1, curve.c2].every((point) => Math.abs((point.x - curve.start.x) * direction.y - (point.y - curve.start.y) * direction.x) < 0.01)
}

/**
 * A route with `by` cut off its end, for an arrow drawn there. A straight last piece longer than that stays
 * straight. One no longer than it is dropped and the rest is cut from the piece before, so the line stops at
 * the arrow's base: where a corner left less than the arrow's length before a box, the line ran on under the
 * arrow and turned back. Any other last curve has its end moved back, as trimEnd does.
 */
export const cutEnd = (route: ReadonlyArray<Curve>, by: number): ReadonlyArray<Curve> => {
  const last = route[route.length - 1]
  if (last === undefined) return route
  const rest = route.slice(0, -1)
  if (!isStraight(last)) return [...rest, trimEnd(last, by)]
  const len = Math.hypot(last.end.x - last.start.x, last.end.y - last.start.y)
  if (len > by || rest.length === 0) return [...rest, straight(last.start, trimEnd(last, by).end)]
  return cutEnd(rest, by - len)
}

/** A route with `by` cut off its start, as cutEnd cuts its end. */
export const cutStart = (route: ReadonlyArray<Curve>, by: number): ReadonlyArray<Curve> => {
  const backward = (curves: ReadonlyArray<Curve>): ReadonlyArray<Curve> => [...curves].reverse().map(reverse)
  return backward(cutEnd(backward(route), by))
}

/** The three corners of an arrowhead whose tip is at `tip`, pointing along the unit vector `(dx, dy)`. */
export const arrowhead = (tip: Point, dx: number, dy: number, length = ARROW.length, half = ARROW.width / 2): ReadonlyArray<Point> => {
  const bx = tip.x - dx * length
  const by = tip.y - dy * length
  return [tip, { x: bx - dy * half, y: by + dx * half }, { x: bx + dy * half, y: by - dx * half }]
}

export const arrowAt = (curve: Curve): ReadonlyArray<Point> => {
  const direction = endDirection(curve)
  return arrowhead(curve.end, direction.x, direction.y)
}

const round = (value: number): number => Math.round(value * 10) / 10

const pair = (point: Point): string => `${round(point.x)} ${round(point.y)}`

export const pathOf = (curve: Curve): string =>
  `M ${pair(curve.start)} C ${pair(curve.c1)} ${pair(curve.c2)} ${pair(curve.end)}`

export const pointsOf = (points: ReadonlyArray<Point>): string => points.map((point) => `${round(point.x)},${round(point.y)}`).join(" ")

const ORIGIN: Point = { x: 0, y: 0 }

export const midpoint = (curves: ReadonlyArray<Curve>): Point => {
  const points = curves.flatMap((curve) => sample(curve, 16))
  const lengths = points.slice(1).map((point, index) => {
    const before = points[index] ?? point
    return Math.hypot(point.x - before.x, point.y - before.y)
  })
  const half = lengths.reduce((total, length) => total + length, 0) / 2
  let walked = 0
  for (let index = 0; index < lengths.length; index++) {
    const length = lengths[index] ?? 0
    if (walked + length >= half) {
      const a = points[index] ?? ORIGIN
      const b = points[index + 1] ?? a
      const t = length === 0 ? 0 : (half - walked) / length
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }
    }
    walked += length
  }
  return points[0] ?? ORIGIN
}

export const length = (curves: ReadonlyArray<Curve>): number => {
  const points = curves.flatMap((curve) => sample(curve, 16))
  return points.slice(1).reduce((total, point, index) => {
    const before = points[index] ?? point
    return total + Math.hypot(point.x - before.x, point.y - before.y)
  }, 0)
}
