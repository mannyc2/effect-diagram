/**
 * Where a Venn diagram's circles go and where each region's words do: one circle per set, with areas in
 * proportion to the sets' sizes and each pair as far apart as its overlap asks, then the roomiest point of
 * every region.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/venn/layout.ts), Copyright (c) 2026 kepano, MIT License; the
 * licence's text is in test/corpus/LICENSE-pele.
 */
import * as Mark from "../../../model/Mark.ts"
import type { Segment } from "../../../model/Mark.ts"

export type Subset = Readonly<{ sets: ReadonlyArray<string>; size: number }>

export type Circle = { id: string; x: number; y: number; r: number }

/**
 * Where the content of a region goes: the point inside all of `inside` and outside every other circle that is
 * farthest from their outlines, and how far that is. A margin of 0 or less means the circles as placed leave
 * the region empty.
 */
export type Spot = Readonly<{ x: number; y: number; margin: number }>

const TAU = Math.PI * 2

/**
 * For every overlap of three or more sets, adds the pairwise overlaps it implies and the diagram does not
 * state, a quarter of the smaller set each, so the circles are drawn overlapping.
 */
export const ensurePairwise = (subsets: ReadonlyArray<Subset>): ReadonlyArray<Subset> => {
  const present = new Set<string>()
  const sizes = new Map<string, number>()
  for (const subset of subsets) {
    present.add(JSON.stringify([...subset.sets].sort()))
    const only = subset.sets[0]
    if (subset.sets.length === 1 && only !== undefined) sizes.set(only, subset.size)
  }
  const added: Array<Subset> = []
  for (const subset of subsets) {
    if (subset.sets.length < 3) continue
    const members = [...subset.sets].sort()
    for (let i = 0; i < members.length - 1; i++) {
      for (let j = i + 1; j < members.length; j++) {
        const first = members[i] ?? ""
        const second = members[j] ?? ""
        const key = JSON.stringify([first, second])
        if (present.has(key)) continue
        present.add(key)
        const a = sizes.get(first)
        const b = sizes.get(second)
        added.push({ sets: [first, second], size: a !== undefined && b !== undefined ? Math.min(a, b) / 4 : 2.5 })
      }
    }
  }
  return added.length > 0 ? [...subsets, ...added] : subsets
}

/** The area two circles share when their centers are d apart. */
export const lensArea = (r1: number, r2: number, d: number): number => {
  if (d >= r1 + r2) return 0
  const small = Math.min(r1, r2)
  if (d <= Math.abs(r1 - r2)) return Math.PI * small * small
  const a1 = r1 * r1 * Math.acos((d * d + r1 * r1 - r2 * r2) / (2 * d * r1))
  const a2 = r2 * r2 * Math.acos((d * d + r2 * r2 - r1 * r1) / (2 * d * r2))
  const a3 = 0.5 * Math.sqrt(Math.max((-d + r1 + r2) * (d + r1 - r2) * (d - r1 + r2) * (d + r1 + r2), 0))
  return a1 + a2 - a3
}

/** How far apart two circles sit for their overlap to have the given area. */
export const distanceForOverlap = (r1: number, r2: number, area: number): number => {
  let low = Math.abs(r1 - r2)
  let high = r1 + r2
  if (!(area > 0)) return high
  if (area >= Math.PI * Math.min(r1, r2) ** 2) return low
  for (let i = 0; i < 48; i++) {
    const middle = (low + high) / 2
    if (lensArea(r1, r2, middle) > area) low = middle
    else high = middle
  }
  return (low + high) / 2
}

/** How far a point is from the nearest outline it must stay within or without, giving up below `floor`. */
const margin = (circles: ReadonlyArray<Circle>, inside: ReadonlyArray<number>, outside: ReadonlyArray<number>, x: number, y: number, floor: number): number => {
  let best = Infinity
  for (const i of inside) {
    const c = circles[i]
    if (c === undefined) continue
    const room = c.r - Math.hypot(x - c.x, y - c.y)
    if (room < best) {
      if (room < floor) return room
      best = room
    }
  }
  for (const i of outside) {
    const c = circles[i]
    if (c === undefined) continue
    const room = Math.hypot(x - c.x, y - c.y) - c.r
    if (room < best) {
      if (room < floor) return room
      best = room
    }
  }
  return best
}

/**
 * Finds the roomiest point of a region by sampling the smallest of its circles on a grid and then walking
 * uphill from the best sample. Ties go to the point nearest the middle of the region, so a symmetric
 * arrangement gets symmetric labels.
 */
export const findSpot = (circles: ReadonlyArray<Circle>, inside: ReadonlyArray<number>, outside: ReadonlyArray<number>): Spot => {
  let cx = 0
  let cy = 0
  let smallest = circles[inside[0] ?? 0]
  if (smallest === undefined) return { x: 0, y: 0, margin: -Infinity }
  for (const i of inside) {
    const c = circles[i]
    if (c === undefined) continue
    cx += c.x / inside.length
    cy += c.y / inside.length
    if (c.r < smallest.r) smallest = c
  }
  const r = smallest.r
  const center = smallest
  let x = cx
  let y = cy
  let best = margin(circles, inside, outside, x, y, -Infinity)
  let off = 0
  const consider = (px: number, py: number): boolean => {
    const m = margin(circles, inside, outside, px, py, best - r * 1e-9)
    if (!(m > best - r * 1e-9)) return false
    const distance = Math.hypot(px - cx, py - cy)
    if (m > best + r * 1e-9 || distance < off - r * 1e-9) {
      best = m
      off = distance
      x = px
      y = py
      return true
    }
    return false
  }
  const GRID = 10
  for (let gy = -GRID; gy <= GRID; gy++) {
    for (let gx = -GRID; gx <= GRID; gx++) {
      if (gx * gx + gy * gy <= GRID * GRID) consider(center.x + (gx * r) / GRID, center.y + (gy * r) / GRID)
    }
  }
  let step = r / GRID
  for (let round = 0; round < 40 && step > r * 1e-6; round++) {
    let moved = false
    for (let k = 0; k < 8; k++) {
      const angle = (k * TAU) / 8
      if (consider(x + Math.cos(angle) * step, y + Math.sin(angle) * step)) moved = true
    }
    if (!moved) step /= 2
  }
  return { x, y, margin: best }
}

/**
 * Places one circle per set, with areas in proportion to the sizes of the sets and each pair as far apart as
 * its overlap asks: one, two and three sets exactly, more by relaxing a ring of circles toward those
 * distances. Lengths are in units of the square root of a size.
 */
export const layoutCircles = (subsets: ReadonlyArray<Subset>): ReadonlyArray<Circle> => {
  const sizes = new Map<string, number>()
  for (const subset of subsets) for (const id of subset.sets) if (!sizes.has(id)) sizes.set(id, 10)
  for (const subset of subsets) {
    const only = subset.sets[0]
    if (subset.sets.length === 1 && only !== undefined) sizes.set(only, subset.size)
  }
  const index = new Map<string, number>()
  const circles: Array<Circle> = []
  let largest = 0
  for (const size of sizes.values()) if (Number.isFinite(size) && size > largest) largest = size
  if (largest === 0) largest = 10
  const widest = Math.sqrt(largest / Math.PI)
  for (const [id, size] of sizes) {
    index.set(id, circles.length)
    // A set too small to hold its name, or with no size at all, still gets a circle that shows.
    const r = Number.isFinite(size) && size > 0 ? Math.sqrt(size / Math.PI) : 0
    circles.push({ id, x: 0, y: 0, r: Math.max(r, widest * 0.3) })
  }
  const n = circles.length
  if (n < 2) return circles
  const at = (i: number): Circle => circles[i] ?? { id: "", x: 0, y: 0, r: 0 }

  const overlaps = new Map<number, number>()
  for (const subset of ensurePairwise(subsets)) {
    if (subset.sets.length !== 2) continue
    const a = index.get(subset.sets[0] ?? "")
    const b = index.get(subset.sets[1] ?? "")
    if (a !== undefined && b !== undefined && a !== b) overlaps.set(Math.min(a, b) * n + Math.max(a, b), subset.size)
  }
  // How far apart each overlapping pair should be. Pairs that do not overlap only have to keep a gap.
  const wanted = new Map<number, number>()
  for (const [key, area] of overlaps) wanted.set(key, distanceForOverlap(at(Math.floor(key / n)).r, at(key % n).r, area))
  const gap = widest * 0.15
  const distance = (a: number, b: number): number => wanted.get(a * n + b) ?? at(a).r + at(b).r + gap

  if (n === 2) {
    at(1).x = distance(0, 1)
    return circles
  }

  if (n === 3) {
    // Two sets side by side and the third below, the corners of a triangle whose sides are the three
    // distances. An overlap of all three has to exist, so the triangle shrinks until it does.
    let ab = distance(0, 1)
    let ac = distance(0, 2)
    let bc = distance(1, 2)
    const triple = subsets.some((subset) => new Set(subset.sets).size === 3)
    for (let attempt = 0; attempt < 40; attempt++) {
      const x = ab > 0 ? (ab * ab + ac * ac - bc * bc) / (2 * ab) : 0
      at(1).x = ab
      at(2).x = Math.max(-ac, Math.min(ac, x))
      at(2).y = Math.sqrt(Math.max(ac * ac - x * x, 0))
      if (!triple || findSpot(circles, [0, 1, 2], []).margin > widest * 0.12) break
      ab *= 0.94
      ac *= 0.94
      bc *= 0.94
    }
    return circles
  }

  let total = 0
  for (const c of circles) total += 2 * c.r + gap
  const rounds = Math.min(300, Math.floor(3e6 / (n * n)))
  if (n <= 64) {
    const ring = total / TAU
    circles.forEach((c, i) => {
      const angle = (i * TAU) / n - Math.PI / 2
      c.x = Math.cos(angle) * ring
      c.y = Math.sin(angle) * ring
    })
  } else {
    const columns = Math.ceil(Math.sqrt(n))
    const cell = 2 * widest + gap
    circles.forEach((c, i) => {
      c.x = (i % columns) * cell
      c.y = Math.floor(i / columns) * cell
    })
  }
  const dx = new Float64Array(n)
  const dy = new Float64Array(n)
  const pulls = new Int32Array(n)
  for (let round = 0; round < rounds; round++) {
    dx.fill(0)
    dy.fill(0)
    pulls.fill(0)
    for (let a = 0; a < n; a++) {
      for (let b = a + 1; b < n; b++) {
        const overlap = wanted.get(a * n + b)
        const ca = at(a)
        const cb = at(b)
        const apart = ca.r + cb.r + gap
        let ux = cb.x - ca.x
        let uy = cb.y - ca.y
        let length = Math.hypot(ux, uy)
        if (overlap === undefined && length >= apart) continue
        if (length < 1e-9) {
          ux = Math.cos(a + b)
          uy = Math.sin(a + b)
          length = 1
        }
        const move = (length - (overlap ?? apart)) / 2 / length
        dx[a] = (dx[a] ?? 0) + ux * move
        dy[a] = (dy[a] ?? 0) + uy * move
        dx[b] = (dx[b] ?? 0) - ux * move
        dy[b] = (dy[b] ?? 0) - uy * move
        pulls[a] = (pulls[a] ?? 0) + 1
        pulls[b] = (pulls[b] ?? 0) + 1
      }
    }
    for (let i = 0; i < n; i++) {
      const pull = pulls[i] ?? 0
      if (pull === 0) continue
      const c = at(i)
      c.x += (dx[i] ?? 0) / pull
      c.y += (dy[i] ?? 0) / pull
    }
  }
  return circles
}

const whole = (c: Circle): Mark.Shape => ({ type: "ellipse", cx: c.x, cy: c.y, rx: c.r, ry: c.r })

/** The outline of the region all the given circles share, or nothing if they share none. */
export const regionShape = (circles: ReadonlyArray<Circle>): Mark.Shape | undefined => {
  const first = circles[0]
  if (first === undefined) return undefined
  if (circles.length === 1) return whole(first)
  const within = (x: number, y: number, skip: Circle | undefined, other: Circle | undefined): boolean => {
    for (const c of circles) if (c !== skip && c !== other && Math.hypot(x - c.x, y - c.y) > c.r * (1 + 1e-9)) return false
    return true
  }
  // The corners of the region: where two outlines cross inside all the other circles.
  const corners: Array<{ x: number; y: number; a: Circle; b: Circle }> = []
  for (let i = 0; i < circles.length; i++) {
    for (let j = i + 1; j < circles.length; j++) {
      const a = circles[i]
      const b = circles[j]
      if (a === undefined || b === undefined) continue
      const d = Math.hypot(b.x - a.x, b.y - a.y)
      if (d >= a.r + b.r || d <= Math.abs(a.r - b.r) || d === 0) continue
      const along = (a.r * a.r - b.r * b.r + d * d) / (2 * d)
      const up = Math.sqrt(Math.max(a.r * a.r - along * along, 0))
      const mx = a.x + ((b.x - a.x) * along) / d
      const my = a.y + ((b.y - a.y) * along) / d
      for (const sign of [1, -1]) {
        const x = mx + (sign * up * (b.y - a.y)) / d
        const y = my - (sign * up * (b.x - a.x)) / d
        if (within(x, y, a, b)) corners.push({ x, y, a, b })
      }
    }
  }
  if (corners.length < 2) {
    // No corners: either one circle lies inside all the others, or there is nothing shared.
    let smallest = first
    for (const c of circles) if (c.r < smallest.r) smallest = c
    for (const c of circles) if (c !== smallest && Math.hypot(c.x - smallest.x, c.y - smallest.y) + smallest.r > c.r * (1 + 1e-9)) return undefined
    return whole(smallest)
  }
  let cx = 0
  let cy = 0
  for (const p of corners) {
    cx += p.x / corners.length
    cy += p.y / corners.length
  }
  corners.sort((p, q) => Math.atan2(p.y - cy, p.x - cx) - Math.atan2(q.y - cy, q.x - cx))
  const segments: Array<Segment> = []
  for (let i = 0; i < corners.length; i++) {
    const from = corners[i]
    const to = corners[(i + 1) % corners.length]
    if (from === undefined || to === undefined) continue
    if (i === 0) segments.push(["M", from.x, from.y])
    // The side between two corners is an arc of a circle that passes through both; of those, the one whose
    // arc stays inside the others.
    let arc: { c: Circle; start: number; sweep: number } | undefined
    let narrowest = Infinity
    for (const c of [from.a, from.b]) {
      if (c !== to.a && c !== to.b) continue
      const start = Math.atan2(from.y - c.y, from.x - c.x)
      let sweep = Math.atan2(to.y - c.y, to.x - c.x) - start
      if (sweep <= 0) sweep += TAU
      const mx = c.x + c.r * Math.cos(start + sweep / 2)
      const my = c.y + c.r * Math.sin(start + sweep / 2)
      const width = Math.hypot(mx - (from.x + to.x) / 2, my - (from.y + to.y) / 2)
      if (width < narrowest) {
        narrowest = width
        arc = { c, start, sweep }
      }
    }
    if (arc === undefined) segments.push(["L", to.x, to.y])
    else {
      const degrees = (arc.start * 180) / Math.PI + 90
      segments.push(...Mark.Path.arc(arc.c.x, arc.c.y, arc.c.r, degrees, degrees + (arc.sweep * 180) / Math.PI, false))
    }
  }
  segments.push(["Z"])
  return { type: "path", segments }
}
