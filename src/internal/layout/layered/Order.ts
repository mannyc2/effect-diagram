// Follows Pele 1.13.0's layered layout (src/layout/layered.ts), which compoundLayout lays each level out with: its
// algorithm and constants. Portions Copyright (c) 2026 kepano, MIT License; the licence is in test/corpus/LICENSE-pele.
/**
 * The order of each rank of a level, chosen to cross as few segments as the sweeps find. Each rank in turn is
 * sorted by where its vertices' neighbours sit in the rank before it, down the ranks and back up, and the order
 * that crosses least is kept. Neighbours are then swapped where that crosses less. Of two orders that cross as
 * little, the one that keeps more boxes in the order they were written in wins.
 */
import { lowerPlace, type Ranks, renumber, type Segment, upperPlace, type Vertex } from "./Graph.ts"

const SWEEPS = 24

/** How many sweeps in a row may find nothing better before the search stops. */
const STALE = 4

/** A level of more vertices than this gets one run of sweeps and no swaps: a second run costs as much as the first. */
const SMALL = 600

/** How many pairs of a list of numbers are out of order, counted while it is merge sorted, runs of one and then of twice as many. */
const inversions = (values: ReadonlyArray<number>): number => {
  let from = [...values]
  let to = [...values]
  let count = 0
  for (let width = 1; width < from.length; width *= 2) {
    for (let start = 0; start < from.length; start += 2 * width) {
      const middle = Math.min(start + width, from.length)
      const end = Math.min(start + 2 * width, from.length)
      for (let i = start, j = middle, at = start; at < end; at++) {
        const a = i < middle ? (from[i] ?? 0) : Infinity
        const b = j < end ? (from[j] ?? 0) : Infinity
        if (j >= end || (i < middle && a <= b)) {
          to[at] = a
          i++
        } else {
          to[at] = b
          j++
          count += middle - i
        }
      }
    }
    ;[from, to] = [to, from]
  }
  return count
}

/**
 * How many pairs of the segments below a rank cross. Where a segment meets its upper end orders it by that end's
 * place in the rank first, so the segments are taken vertex by vertex, each vertex's in the order they leave it.
 */
const crossingsBelow = (rank: ReadonlyArray<Vertex>): number => {
  const lowers: Array<number> = []
  for (const vertex of rank) {
    const downs = vertex.downs.length < 2 ? vertex.downs : [...vertex.downs].sort((a, b) => a.upperAt - b.upperAt || lowerPlace(a) - lowerPlace(b))
    for (const segment of downs) lowers.push(lowerPlace(segment))
  }
  return inversions(lowers)
}

const crossings = (ranks: Ranks): number => ranks.reduce((total, rank) => total + crossingsBelow(rank), 0)

const snapshot = (ranks: Ranks): ReadonlyArray<ReadonlyArray<Vertex>> => ranks.map((rank) => [...rank])

const restore = (ranks: Ranks, saved: ReadonlyArray<ReadonlyArray<Vertex>>): void =>
  ranks.forEach((rank, index) => {
    rank.splice(0, rank.length, ...(saved[index] ?? []))
    renumber(rank)
  })

/** A first order: depth first down the lines from each vertex in turn, so the vertices below one start out side by side. */
const firstOrder = (ranks: Ranks, vertices: ReadonlyArray<Vertex>): void => {
  const placed = new Set<Vertex>()
  const next = ranks.map((): Array<Vertex> => [])
  for (const start of [...vertices].sort((a, b) => a.rank - b.rank)) {
    const stack = [start]
    for (let vertex = stack.pop(); vertex !== undefined; vertex = stack.pop()) {
      if (placed.has(vertex)) continue
      placed.add(vertex)
      next[vertex.rank]?.push(vertex)
      for (const segment of [...vertex.downs].reverse()) if (!placed.has(segment.lower)) stack.push(segment.lower)
    }
  }
  restore(ranks, next)
}

/** Sorts a rank by a value that each of its vertices has, keeping the order of equals, and says whether it could. */
const sortBy = (rank: Array<Vertex>, value: (vertex: Vertex) => number | undefined): boolean => {
  if (rank.length < 2 || rank.some((vertex) => value(vertex) === undefined)) return false
  rank.sort((a, b) => (value(a) ?? 0) - (value(b) ?? 0) || a.order - b.order)
  renumber(rank)
  return true
}

/**
 * The rank in a new order: the free vertices that have a barycenter sorted by it into the places they held, and
 * the pinned vertices first and last.
 */
const reorder = (rank: Array<Vertex>, barycenters: ReadonlyArray<number | undefined>, isRightFirst: boolean): void => {
  const places = rank.flatMap((vertex, at) => (vertex.pin === 0 && barycenters[at] !== undefined ? [at] : []))
  const moving = places
    .map((at) => rank[at])
    .filter((vertex) => vertex !== undefined)
    .sort((a, b) => (barycenters[a.order] ?? 0) - (barycenters[b.order] ?? 0) || (isRightFirst ? b.order - a.order : a.order - b.order))
  moving.forEach((vertex, index) => (rank[places[index] ?? 0] = vertex))
  if (rank.some((vertex) => vertex.pin !== 0)) rank.splice(0, rank.length, ...rank.filter((vertex) => vertex.pin < 0), ...rank.filter((vertex) => vertex.pin === 0), ...rank.filter((vertex) => vertex.pin > 0))
  renumber(rank)
}

/** The mean place of a vertex's neighbours in the rank above, or below, or undefined where it has none. */
const barycenterOf = (vertex: Vertex, isDown: boolean): number | undefined => {
  const near = isDown ? vertex.ups : vertex.downs
  if (near.length === 0) return undefined
  let total = 0
  for (const segment of near) total += isDown ? upperPlace(segment) : lowerPlace(segment)
  return total / near.length
}

/** One sweep down the ranks or up them, each sorted by the barycenter of its vertices' neighbours in the rank before. */
const sweep = (ranks: Ranks, isDown: boolean, isRightFirst: boolean, fixed: ReadonlySet<number>): void => {
  const indices = ranks.map((_, index) => index)
  for (const index of isDown ? indices.slice(1) : indices.reverse().slice(1)) {
    const rank = ranks[index]
    if (rank !== undefined && rank.length > 1 && !fixed.has(index)) reorder(rank, rank.map((vertex) => barycenterOf(vertex, isDown)), isRightFirst)
  }
}

/** How many of two neighbours' segments cross each other, with `left` first in their rank. */
const between = (left: Vertex, right: Vertex): number => {
  const count = (a: ReadonlyArray<Segment>, b: ReadonlyArray<Segment>, place: (segment: Segment) => number): number => {
    let total = 0
    for (const segment of a) for (const other of b) if (place(segment) > place(other)) total++
    return total
  }
  return count(left.ups, right.ups, upperPlace) + count(left.downs, right.downs, lowerPlace)
}

/** Swaps neighbours in a rank wherever their segments cross less the other way round, until no swap helps. */
const transpose = (ranks: Ranks, fixed: ReadonlySet<number>): void => {
  for (let pass = 0, isSwapped = true; isSwapped && pass < 8; pass++) {
    isSwapped = false
    for (const [index, rank] of ranks.entries()) {
      if (fixed.has(index)) continue
      for (let at = 0; at + 1 < rank.length; at++) {
        const left = rank[at]
        const right = rank[at + 1]
        if (left === undefined || right === undefined || left.pin !== right.pin || between(right, left) >= between(left, right)) continue
        rank[at] = right
        rank[at + 1] = left
        right.order = at
        left.order = at + 1
        isSwapped = true
      }
    }
  }
}

/** How many pairs of boxes in a rank are not in the order they were written in. */
const outOfOrder = (ranks: Ranks): number =>
  ranks.reduce((total, rank) => total + inversions(rank.filter((vertex) => vertex.kind === "box").map((vertex) => vertex.item)), 0)

/**
 * Orders every rank. The first order is depth first, sorted by the vertices' keys where a rank's vertices all
 * have one, with pinned vertices first and last. A first or last rank of ports that all have a hint keeps the
 * hints' order, so lines don't cross outside the level. The sweeps are run twice, down first and up first, and of
 * an order and its mirror image, which cross as often, the one closer to the order written wins too.
 */
export const order = (ranks: Ranks, vertices: ReadonlyArray<Vertex>): void => {
  firstOrder(ranks, vertices)
  for (const rank of ranks) {
    sortBy(rank, (vertex) => (vertex.pin === 0 ? vertex.key : 0))
    sortBy(rank, (vertex) => vertex.pin)
  }
  const isPorts = (rank: ReadonlyArray<Vertex>): boolean => rank.every((vertex) => vertex.kind === "start" || vertex.kind === "end")
  const fixed = new Set([0, ranks.length - 1].filter((index) => {
    const rank = ranks[index]
    return rank !== undefined && isPorts(rank) && sortBy(rank, (vertex) => vertex.hint)
  }))
  const isSmall = vertices.length <= SMALL
  const first = snapshot(ranks)
  let chosen = first
  let least = crossings(ranks)
  let leastOut = Infinity
  for (let attempt = 0; attempt < (isSmall ? 2 : 1) && least > 0; attempt++) {
    restore(ranks, first)
    let best = crossings(ranks)
    let kept = first
    for (let sweeps = 0, stale = 0; stale < STALE && sweeps < SWEEPS && best > 0; sweeps++, stale++) {
      sweep(ranks, (sweeps + attempt) % 2 === 0, sweeps % 4 >= 2, fixed)
      const now = crossings(ranks)
      if (now < best) {
        best = now
        kept = snapshot(ranks)
        stale = 0
      }
    }
    restore(ranks, kept)
    if (isSmall && best > 0) {
      transpose(ranks, fixed)
      const now = crossings(ranks)
      if (now < best) {
        best = now
        kept = snapshot(ranks)
      }
    }
    const out = isSmall ? outOfOrder(ranks) : 0
    if (attempt === 0 || best < least || (best === least && out < leastOut)) {
      chosen = kept
      least = best
      leastOut = out
    }
  }
  restore(ranks, chosen)
  if (!isSmall || leastOut === 0 || leastOut === Infinity || fixed.size > 0 || vertices.some((vertex) => vertex.pin !== 0)) return
  for (const rank of ranks) {
    rank.reverse()
    renumber(rank)
  }
  if (crossings(ranks) > least || outOfOrder(ranks) >= leastOut) restore(ranks, chosen)
}
