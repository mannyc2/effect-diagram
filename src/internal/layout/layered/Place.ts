// Follows Pele 1.13.0's layered layout (src/layout/layered.ts), which compoundLayout lays each level out with: its
// algorithm and constants. Portions Copyright (c) 2026 kepano, MIT License; the licence is in test/corpus/LICENSE-pele.
/**
 * Where each vertex of a level sits across the flow. The ends of the lines on one side of a box spread along it,
 * in the order their lines lead. Then, rank by rank, down the ranks and back up a few times, each vertex is put
 * where its lines from the rank before would run straight, as near as its neighbours in the rank allow: those that
 * crowd each other are pooled and share the move. Last, the bends and label of each line that passes ranks line
 * up with one of its ends where nothing beside them is in the way, so the line runs straight and turns once.
 */
import { halfRoom, lowerPlace, lowerX, mean, type Options, type Ranks, type Segment, upperPlace, upperX, type Vertex } from "./Graph.ts"

/** The room between two ends on one side of a box, where the side is long enough, and the least that keeps their arrowheads apart. */
const PITCH = 16
const LEAST_PITCH = 8

/** How many times the sweeps go down the ranks and back up. */
const ROUNDS = 4

/** How much more a bend, a label or a port weighs than a box when two crowd each other, so a long line keeps straight. */
const BEND_WEIGHT = 8

/**
 * How much room each end on a side takes after the one before it, as a share of the pitch: one each where the side
 * is long enough. Where it's shorter, two lines that leave side by side, with no arrowheads to keep apart, take half
 * as much, and shorter still, neighbours that run the same way share a place.
 */
const SHARES: ReadonlyArray<(isSame: boolean, isLeaving: boolean) => number> = [
  () => 1,
  (isSame, isLeaving) => (isSame && isLeaving ? 0.5 : 1),
  (isSame) => (isSame ? 0 : 1)
]

const spreadSide = (vertex: Vertex, ends: ReadonlyArray<Segment>, span: number, place: (segment: Segment) => number, set: (segment: Segment, at: number) => void): void => {
  if (ends.length < 2) return
  const sorted = [...ends].sort((a, b) => place(a) - place(b))
  const isHead = sorted.map((segment) => segment.head === vertex)
  const sharesOf = (share: (isSame: boolean, isLeaving: boolean) => number): ReadonlyArray<number> =>
    isHead.map((head, index) => (index === 0 ? 0 : share(head === isHead[index - 1], !head)))
  const options = SHARES.map(sharesOf)
  const shares = options.find((each) => span / sum(each) >= LEAST_PITCH) ?? options.at(-1) ?? []
  const total = sum(shares)
  const pitch = total === 0 ? 0 : Math.min(PITCH, span / total)
  let at = (-total * pitch) / 2
  sorted.forEach((segment, index) => {
    at += (shares[index] ?? 0) * pitch
    set(segment, at)
  })
}

const sum = (values: ReadonlyArray<number>): number => values.reduce((total, value) => total + value, 0)

/** Gives the ends that meet one side of a box places of their own along it, around its middle, in the order of where their lines lead. */
export const spread = (vertices: ReadonlyArray<Vertex>): void => {
  for (const vertex of vertices) {
    const span = Math.min(vertex.span, vertex.across)
    if (span <= 0) continue
    spreadSide(vertex, vertex.ups.filter((segment) => !segment.isLowerHeld), span, upperPlace, (segment, at) => (segment.lowerAt = at))
    spreadSide(vertex, vertex.downs.filter((segment) => !segment.isUpperHeld), span, lowerPlace, (segment, at) => (segment.upperAt = at))
  }
}

/**
 * The places, in order, nearest the wanted ones as their weights say, that keep each at least its gap past the
 * one before: each that would come too near the one before is pooled with it, and the pool sits at their mean.
 * Pools are kept as a stack of their weighted totals, weights and sizes.
 */
export const fit = (wants: ReadonlyArray<number>, weights: ReadonlyArray<number>, gaps: ReadonlyArray<number>): ReadonlyArray<number> => {
  const offsets: Array<number> = []
  const totals: Array<number> = []
  const masses: Array<number> = []
  const sizes: Array<number> = []
  wants.forEach((want, index) => {
    const offset = index === 0 ? 0 : (offsets[index - 1] ?? 0) + (gaps[index] ?? 0)
    offsets.push(offset)
    let mass = weights[index] ?? 1
    let total = (want - offset) * mass
    let size = 1
    for (let last = totals.length - 1; last >= 0 && (totals[last] ?? 0) / (masses[last] ?? 1) >= total / mass; last--) {
      total += totals.pop() ?? 0
      mass += masses.pop() ?? 0
      size += sizes.pop() ?? 0
    }
    totals.push(total)
    masses.push(mass)
    sizes.push(size)
  })
  const places: Array<number> = []
  sizes.forEach((size, pool) => {
    for (let member = 0; member < size; member++) places.push((totals[pool] ?? 0) / (masses[pool] ?? 1) + (offsets[places.length] ?? 0))
  })
  return places
}

/** The least room between each vertex of a rank and the one before it. */
const gapsOf = (rank: ReadonlyArray<Vertex>, options: Options): ReadonlyArray<number> =>
  rank.map((vertex, index) => {
    const before = rank[index - 1]
    return before === undefined ? 0 : halfRoom(before, options) + halfRoom(vertex, options)
  })

/** Where a vertex's lines from the rank above, or below, would run straight: the mean of where they start, less where each meets it. */
const wantOf = (vertex: Vertex, isDown: boolean): number => {
  const near = isDown ? vertex.ups : vertex.downs
  if (near.length === 0) return vertex.x
  let total = 0
  for (const segment of near) total += isDown ? upperX(segment) - segment.lowerAt : lowerX(segment) - segment.upperAt
  return total / near.length
}

/** Puts a rank's vertices where their lines from the rank above, or below, would run straight, as near as their room allows. */
const settle = (rank: ReadonlyArray<Vertex>, gaps: ReadonlyArray<number>, isDown: boolean): void => {
  const weights = rank.map((vertex) => {
    const count = (isDown ? vertex.ups : vertex.downs).length
    return count === 0 ? 0.001 : count * (vertex.kind === "box" ? 1 : BEND_WEIGHT)
  })
  fit(rank.map((vertex) => wantOf(vertex, isDown)), weights, gaps).forEach((x, index) => {
    const vertex = rank[index]
    if (vertex !== undefined) vertex.x = x
  })
}

/** Places every vertex across the flow: each rank packed around the middle, then settled down the ranks and up, a few times over. */
export const across = (ranks: Ranks, options: Options): void => {
  const gaps = ranks.map((rank) => gapsOf(rank, options))
  ranks.forEach((rank, index) => {
    const offsets = fit(rank.map(() => 0), rank.map(() => 1), gaps[index] ?? [])
    rank.forEach((vertex, at) => (vertex.x = offsets[at] ?? 0))
  })
  const down = ranks.map((_, index) => index).slice(1)
  const up = [...down].reverse().map((index) => index - 1)
  for (let round = 0; round < ROUNDS; round++) {
    for (const index of down) settle(ranks[index] ?? [], gaps[index] ?? [], true)
    for (const index of up) settle(ranks[index] ?? [], gaps[index] ?? [], false)
  }
  for (const index of down) settle(ranks[index] ?? [], gaps[index] ?? [], true)
}

/** The least and most a vertex may sit at across the flow and keep its room from its neighbours in the rank. */
const roomOf = (ranks: Ranks, vertex: Vertex, options: Options): readonly [number, number] => {
  const rank = ranks[vertex.rank] ?? []
  const before = rank[vertex.order - 1]
  const after = rank[vertex.order + 1]
  return [
    before === undefined ? -Infinity : before.x + halfRoom(before, options) + halfRoom(vertex, options),
    after === undefined ? Infinity : after.x - halfRoom(after, options) - halfRoom(vertex, options)
  ]
}

/**
 * Lines up the bends and label of a line that passes ranks, those of `held` that its route goes through, with one
 * of its ends: the one with fewer ends beside it, which is nearer the middle of its side, or else the other, where
 * the room beside each of them allows.
 */
export const straighten = (chain: ReadonlyArray<Segment>, held: ReadonlyArray<Vertex>, ranks: Ranks, options: Options): void => {
  const first = chain[0]
  const last = chain.at(-1)
  if (first === undefined || last === undefined || held.length === 0) return
  const rooms = held.map((vertex) => roomOf(ranks, vertex, options))
  const least = Math.max(...rooms.map(([low]) => low))
  const most = Math.min(...rooms.map(([, high]) => high))
  if (least > most) return
  const now = mean(held.map((vertex) => vertex.x))
  const ends = [
    { x: upperX(first), beside: first.upper.downs.length },
    { x: lowerX(last), beside: last.lower.ups.length }
  ].sort((a, b) => a.beside - b.beside || Math.abs(a.x - now) - Math.abs(b.x - now))
  const x = ends.find((end) => end.x >= least && end.x <= most)?.x ?? Math.max(least, Math.min(most, ends[0]?.x ?? now))
  for (const vertex of held) vertex.x = x
}
