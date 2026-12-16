/**
 * Where a Venn diagram's circles go and where each region's words do, plain: one circle per set with an area in
 * proportion to its size and each pair as far apart as its overlap asks (one, two and three sets exactly, more by
 * relaxing a ring), then the roomiest point of every region, and a region's outline. Today's placer, from Pele 1.13.0
 * (src/diagrams/venn/layout.ts), Copyright (c) 2026 kepano, MIT License; the licence's text is in
 * test/corpus/LICENSE-pele.
 *
 * @since 1.0.0
 */
import { arc } from "@effect-diagram/core/kit/Chart"
import * as D from "@effect-diagram/core/kit/Draw"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Predicate from "effect/Predicate"

export interface Subset {
  readonly sets: ReadonlyArray<string>
  readonly size: number
}
export interface Circle {
  readonly id: string
  x: number
  y: number
  readonly r: number
}
/** The point inside all of a region's circles and outside the rest farthest from their outlines, and how far. */
export interface Spot {
  readonly x: number
  readonly y: number
  readonly margin: number
}

const TAU = Math.PI * 2

/** One key for a list of set ids, in any order: each id after its length, so no two lists share one. */
export const keyOf = (ids: ReadonlyArray<string>): string =>
  Array.join(Array.map([...new Set(ids)].sort(), (id) => `${id.length}:${id}`), "")

/** The pairwise overlaps an overlap of three or more sets implies and the diagram does not state, a quarter of the
 * smaller set each, so the circles are drawn overlapping. */
const pairwise = (subsets: ReadonlyArray<Subset>): Array<Subset> => {
  const present = new Set(Array.map(subsets, (s) => keyOf(s.sets)))
  const sizes = new Map(
    Array.flatMap(subsets, (s) => (s.sets.length === 1 ? [[s.sets[0] ?? "", s.size] as const] : []))
  )
  const added: Array<Subset> = []
  for (const s of subsets) {
    const members = [...s.sets].sort()
    if (members.length < 3) continue
    Array.forEach(members, (a, i) =>
      Array.forEach(members.slice(i + 1), (b) => {
        if (present.has(keyOf([a, b]))) return
        present.add(keyOf([a, b]))
        const x = sizes.get(a)
        const y = sizes.get(b)
        added.push({ sets: [a, b], size: x !== undefined && y !== undefined ? Math.min(x, y) / 4 : 2.5 })
      }))
  }
  return [...subsets, ...added]
}

/** The area two circles share when their centres are `d` apart. */
const lens = (r1: number, r2: number, d: number): number => {
  if (d >= r1 + r2) return 0
  if (d <= Math.abs(r1 - r2)) return Math.PI * Math.min(r1, r2) ** 2
  const a1 = r1 * r1 * Math.acos((d * d + r1 * r1 - r2 * r2) / (2 * d * r1))
  const a2 = r2 * r2 * Math.acos((d * d + r2 * r2 - r1 * r1) / (2 * d * r2))
  return a1 + a2 - 0.5 * Math.sqrt(Math.max((-d + r1 + r2) * (d + r1 - r2) * (d - r1 + r2) * (d + r1 + r2), 0))
}

/** How far apart two circles sit for their overlap to have the given area. */
const apart = (r1: number, r2: number, area: number): number => {
  let low = Math.abs(r1 - r2)
  let high = r1 + r2
  if (!(area > 0)) return high
  if (area >= Math.PI * Math.min(r1, r2) ** 2) return low
  for (let i = 0; i < 48; i++) {
    const middle = (low + high) / 2
    if (lens(r1, r2, middle) > area) low = middle
    else high = middle
  }
  return (low + high) / 2
}

/** How far a point is from the nearest outline it must stay within or without, giving up below `floor`. */
const margin = (
  circles: ReadonlyArray<Circle>,
  inside: ReadonlyArray<number>,
  outside: ReadonlyArray<number>,
  x: number,
  y: number,
  floor: number
): number => {
  let best = Infinity
  for (let k = 0; k < inside.length + outside.length; k++) {
    const within = k < inside.length
    const c = circles[(within ? inside[k] : outside[k - inside.length]) ?? -1]
    if (c === undefined) continue
    const dx = x - c.x
    const dy = y - c.y
    const room = (within ? 1 : -1) * (c.r - Math.sqrt(dx * dx + dy * dy))
    if (room < best) {
      if (room < floor) return room
      best = room
    }
  }
  return best
}
/** The eight ways the walk uphill tries, as unit steps. */
const WAYS = /*#__PURE__*/ globalThis.Array.from(
  { length: 8 },
  (_, k) => [Math.cos((k * TAU) / 8), Math.sin((k * TAU) / 8)]
)

/**
 * The roomiest point of a region: the smallest of its circles sampled on a grid, then a walk uphill from the best
 * sample. Ties go to the point nearest the region's middle, so a symmetric arrangement gets symmetric words.
 */
export const spot = (circles: ReadonlyArray<Circle>, inside: ReadonlyArray<number>, outside: ReadonlyArray<number>) => {
  const own = Array.filter(Array.map(inside, (i) => circles[i]), Predicate.isNotUndefined)
  const smallest = Array.reduce<Circle, Circle | undefined>(
    own,
    undefined,
    (s, c) => (s === undefined || c.r < s.r ? c : s)
  )
  if (smallest === undefined) return { x: 0, y: 0, margin: -Infinity }
  const cx = Number.sumAll(Array.map(own, (c) => c.x)) / own.length
  const cy = Number.sumAll(Array.map(own, (c) => c.y)) / own.length
  const r = smallest.r
  let x = cx
  let y = cy
  let best = margin(circles, inside, outside, cx, cy, -Infinity)
  let off = 0
  const consider = (px: number, py: number): boolean => {
    const m = margin(circles, inside, outside, px, py, best - r * 1e-9)
    if (!(m > best - r * 1e-9)) return false
    const distance = Math.sqrt((px - cx) * (px - cx) + (py - cy) * (py - cy))
    if (!(m > best + r * 1e-9 || distance < off - r * 1e-9)) return false
    best = m
    off = distance
    x = px
    y = py
    return true
  }
  for (let gy = -10; gy <= 10; gy++) {
    for (let gx = -10; gx <= 10; gx++) {
      if (gx * gx + gy * gy <= 100) consider(smallest.x + (gx * r) / 10, smallest.y + (gy * r) / 10)
    }
  }
  let step = r / 10
  for (let round = 0; round < 40 && step > r * 1e-6; round++) {
    let moved = false
    for (const [ux = 0, uy = 0] of WAYS) if (consider(x + ux * step, y + uy * step)) moved = true
    if (!moved) step /= 2
  }
  return { x, y, margin: best }
}

/** The circle at an index of a list made for it: the fallback is never met, and only satisfies the types. */
const nth = (out: ReadonlyArray<Circle>, i: number): Circle => out[i] ?? { id: "", x: 0, y: 0, r: 0 }

/**
 * One circle per set at the origin, its area in proportion to its size, and the largest set's radius; a set too small
 * to hold its name, or with no size at all, still gets a circle that shows.
 */
const sized = (subsets: ReadonlyArray<Subset>): readonly [Array<Circle>, number] => {
  const sizes = new Map<string, number>()
  for (const s of subsets) for (const id of s.sets) if (!sizes.has(id)) sizes.set(id, 10)
  for (const s of subsets) if (s.sets.length === 1) sizes.set(s.sets[0] ?? "", s.size)
  const largest = Math.max(
    0,
    Number.ReducerMax.combineAll(Array.filter([...sizes.values()], (v) => globalThis.Number.isFinite(v)))
  ) || 10
  const widest = Math.sqrt(largest / Math.PI)
  const out = Array.map([...sizes], ([id, v]): Circle => ({
    id,
    x: 0,
    y: 0,
    r: Math.max(globalThis.Number.isFinite(v) && v > 0 ? Math.sqrt(v / Math.PI) : 0, widest * 0.3)
  }))
  return [out, widest]
}

/** How far apart each overlapping pair should be, keyed by its lower index times the count, plus its higher. */
const wantedOf = (subsets: ReadonlyArray<Subset>, out: ReadonlyArray<Circle>): Map<number, number> => {
  const n = out.length
  const index = new Map(Array.map(out, (c, i) => [c.id, i]))
  const wanted = new Map<number, number>()
  for (const s of pairwise(subsets)) {
    const a = index.get(s.sets[0] ?? "")
    const b = index.get(s.sets[1] ?? "")
    if (s.sets.length !== 2 || a === undefined || b === undefined || a === b) continue
    wanted.set(Math.min(a, b) * n + Math.max(a, b), apart(nth(out, a).r, nth(out, b).r, s.size))
  }
  return wanted
}

/**
 * Three sets: two side by side and the third below, the corners of a triangle whose sides are the three distances;
 * an overlap of all three has to show, so the triangle shrinks until it does.
 */
const triangle = (
  subsets: ReadonlyArray<Subset>,
  out: ReadonlyArray<Circle>,
  sides: readonly [ab: number, ac: number, bc: number],
  widest: number
): void => {
  let [ab, ac, bc] = sides
  const triple = Array.some(subsets, (s) => new Set(s.sets).size === 3)
  for (let attempt = 0; attempt < 40; attempt++) {
    const x = ab > 0 ? (ab * ab + ac * ac - bc * bc) / (2 * ab) : 0
    nth(out, 1).x = ab
    nth(out, 2).x = Number.clamp(x, { minimum: -ac, maximum: ac })
    nth(out, 2).y = Math.sqrt(Math.max(ac * ac - x * x, 0))
    if (!triple || spot(out, [0, 1, 2], []).margin > widest * 0.12) break
    ab = ab * 0.94
    ac = ac * 0.94
    bc = bc * 0.94
  }
}

/**
 * More sets: a ring of circles (a grid past 64), then rounds in which every circle moves by the mean of its pulls,
 * each overlapping pair toward its distance and each other pair apart while closer than the gap.
 */
const relax = (
  out: ReadonlyArray<Circle>,
  wanted: ReadonlyMap<number, number>,
  [gap, widest]: readonly [gap: number, widest: number]
): void => {
  const n = out.length
  const ring = Array.reduce(out, 0, (s, c) => s + 2 * c.r + gap) / TAU
  const columns = Math.ceil(Math.sqrt(n))
  Array.forEach(out, (c, i) => {
    const angle = (i * TAU) / n - Math.PI / 2
    ;[c.x, c.y] = n <= 64
      ? [Math.cos(angle) * ring, Math.sin(angle) * ring]
      : [(i % columns) * (2 * widest + gap), Math.floor(i / columns) * (2 * widest + gap)]
  })
  const dx = new Float64Array(n)
  const dy = new Float64Array(n)
  const pulls = new Int32Array(n)
  for (let round = 0, rounds = Math.min(300, Math.floor(3e6 / (n * n))); round < rounds; round++) {
    dx.fill(0)
    dy.fill(0)
    pulls.fill(0)
    for (let a = 0; a < n; a++) {
      for (let b = a + 1; b < n; b++) {
        const overlap = wanted.get(a * n + b)
        const ca = nth(out, a)
        const cb = nth(out, b)
        const away = ca.r + cb.r + gap
        let ux = cb.x - ca.x
        let uy = cb.y - ca.y
        let length = Math.hypot(ux, uy)
        if (overlap === undefined && length >= away) continue
        if (length < 1e-9) {
          ux = Math.cos(a + b)
          uy = Math.sin(a + b)
          length = 1
        }
        const move = (length - (overlap ?? away)) / 2 / length
        dx[a] = (dx[a] ?? 0) + ux * move
        dy[a] = (dy[a] ?? 0) + uy * move
        dx[b] = (dx[b] ?? 0) - ux * move
        dy[b] = (dy[b] ?? 0) - uy * move
        pulls[a] = (pulls[a] ?? 0) + 1
        pulls[b] = (pulls[b] ?? 0) + 1
      }
    }
    Array.forEach(out, (c, i) => {
      const pull = pulls[i] ?? 0
      if (pull > 0) {
        c.x = c.x + (dx[i] ?? 0) / pull
        c.y = c.y + (dy[i] ?? 0) / pull
      }
    })
  }
}

/**
 * One circle per set, with areas in proportion to the sets' sizes and each pair as far apart as its overlap asks:
 * one, two and three sets exactly, more by relaxing a ring of circles toward those distances. Lengths are in units
 * of the square root of a size.
 */
export const circles = (subsets: ReadonlyArray<Subset>): Array<Circle> => {
  const [out, widest] = sized(subsets)
  const n = out.length
  if (n < 2) return out
  // How far apart each overlapping pair should be; pairs that do not overlap only keep a gap.
  const wanted = wantedOf(subsets, out)
  const gap = widest * 0.15
  const distance = (a: number, b: number) => wanted.get(a * n + b) ?? nth(out, a).r + nth(out, b).r + gap
  if (n === 2) nth(out, 1).x = distance(0, 1)
  else if (n === 3) triangle(subsets, out, [distance(0, 1), distance(0, 2), distance(1, 2)], widest)
  else relax(out, wanted, [gap, widest])
  return out
}

/** A whole circle as a closed outline. */
const whole = (c: Circle): Scene.Outline =>
  Scene.cubicOutline([{ points: arc([c.x, c.y - c.r], c.x, c.y, c.r, 0, TAU), closed: true }])

/** The outline of the region all the given circles share, or undefined when they share none. */
export const region = (list: ReadonlyArray<Circle>): Scene.Outline | undefined => {
  const first = list[0]
  if (first === undefined) return undefined
  if (list.length === 1) return whole(first)
  const within = (x: number, y: number, a: Circle, b: Circle) =>
    Array.every(list, (c) => c === a || c === b || Math.hypot(x - c.x, y - c.y) <= c.r * (1 + 1e-9))
  // The corners: where two outlines cross inside all the other circles.
  const corners: Array<{ x: number; y: number; a: Circle; b: Circle }> = []
  Array.forEach(list, (a, i) =>
    Array.forEach(list.slice(i + 1), (b) => {
      const d = Math.hypot(b.x - a.x, b.y - a.y)
      if (d >= a.r + b.r || d <= Math.abs(a.r - b.r) || d === 0) return
      const along = (a.r * a.r - b.r * b.r + d * d) / (2 * d)
      const up = Math.sqrt(Math.max(a.r * a.r - along * along, 0))
      const mx = a.x + ((b.x - a.x) * along) / d
      const my = a.y + ((b.y - a.y) * along) / d
      for (const sign of [1, -1]) {
        const x = mx + (sign * up * (b.y - a.y)) / d
        const y = my - (sign * up * (b.x - a.x)) / d
        if (within(x, y, a, b)) corners.push({ x, y, a, b })
      }
    }))
  if (corners.length < 2) {
    // No corners: one circle lies inside all the others, or nothing is shared.
    const small = Array.reduce(list, first, (s, c) => (c.r < s.r ? c : s))
    const inside = Array.every(
      list,
      (c) => c === small || Math.hypot(c.x - small.x, c.y - small.y) + small.r <= c.r * (1 + 1e-9)
    )
    return inside ? whole(small) : undefined
  }
  const cx = Number.sumAll(Array.map(corners, (p) => p.x)) / corners.length
  const cy = Number.sumAll(Array.map(corners, (p) => p.y)) / corners.length
  const ring = Array.sortWith(corners, (p) => Math.atan2(p.y - cy, p.x - cx), Number.Order)
  const points = [ring[0]?.x ?? 0, ring[0]?.y ?? 0]
  Array.forEach(ring, (from, i) => {
    const to = ring[(i + 1) % ring.length] ?? from
    // The side between two corners is an arc of a circle through both; of those, the one that stays inside the rest.
    let best: { c: Circle; start: number; sweep: number } | undefined
    let narrowest = Infinity
    for (const c of [from.a, from.b]) {
      if (c !== to.a && c !== to.b) continue
      const start = Math.atan2(from.y - c.y, from.x - c.x)
      const turn = Math.atan2(to.y - c.y, to.x - c.x) - start
      const sweep = turn <= 0 ? turn + TAU : turn
      const width = Math.hypot(
        c.x + c.r * Math.cos(start + sweep / 2) - (from.x + to.x) / 2,
        c.y + c.r * Math.sin(start + sweep / 2) - (from.y + to.y) / 2
      )
      if (width < narrowest) {
        narrowest = width
        best = { c, start, sweep }
      }
    }
    if (best === undefined) D.lines(points, to.x, to.y)
    else arc(points, best.c.x, best.c.y, best.c.r, best.start + Math.PI / 2, best.start + best.sweep + Math.PI / 2)
  })
  return Scene.cubicOutline([{ points, closed: true }])
}
