// Follows Pele 1.13.0's layered layout (src/layout/layered.ts), which compoundLayout lays each level out with: its
// algorithm and constants. Portions Copyright (c) 2026 kepano, MIT License; the licence is in test/corpus/LICENSE-pele.
/**
 * Which way each line of a level runs, and the rank each box takes along the flow. A line that closes a cycle is
 * turned to run with the flow. A box takes the rank after the furthest box before it, and then moves towards the
 * side that holds more of its lines, so a box joined loosely isn't left far from its neighbours.
 */

/** A line between two of a level's boxes, by their index. */
export type Link = Readonly<{ from: number; to: number }>

/**
 * Which links run against the flow: each one that closes a cycle, found depth first from each box in the order
 * the boxes are written, so of a cycle the link back to an earlier box is the one turned.
 */
export const turned = (count: number, links: ReadonlyArray<Link>): ReadonlyArray<boolean> => {
  const outs = Array.from({ length: count }, (): Array<number> => [])
  links.forEach((link, index) => outs[link.from]?.push(index))
  const state: Array<"new" | "open" | "done"> = Array.from({ length: count }, () => "new")
  const isTurned = links.map(() => false)
  const visit = (box: number): void => {
    state[box] = "open"
    for (const index of outs[box] ?? []) {
      const to = links[index]?.to ?? box
      if (state[to] === "open") isTurned[index] = true
      else if (state[to] === "new") visit(to)
    }
    state[box] = "done"
  }
  for (let box = 0; box < count; box++) if (state[box] === "new") visit(box)
  return isTurned
}

/** The boxes in an order where each comes after every box with a link down to it. */
const topological = (count: number, uppers: ReadonlyArray<ReadonlyArray<number>>, lowers: ReadonlyArray<ReadonlyArray<number>>): ReadonlyArray<number> => {
  const waiting = uppers.map((list) => list.length)
  const sorted: Array<number> = []
  for (let box = 0; box < count; box++) if (waiting[box] === 0) sorted.push(box)
  for (let at = 0; at < sorted.length; at++) {
    for (const lower of lowers[sorted[at] ?? 0] ?? []) {
      const left = (waiting[lower] ?? 0) - 1
      waiting[lower] = left
      if (left === 0) sorted.push(lower)
    }
  }
  return sorted
}

/**
 * Each box's rank, from 0, with every link `step` or more ranks long, read the way `isTurned` says. Ranks are
 * found longest path first; then, a few times over, a box with more links below it than above moves down as far
 * as its links allow, and one with more above moves up.
 */
export const ranks = (count: number, links: ReadonlyArray<Link>, isTurned: ReadonlyArray<boolean>, step: number): ReadonlyArray<number> => {
  const uppers = Array.from({ length: count }, (): Array<number> => [])
  const lowers = Array.from({ length: count }, (): Array<number> => [])
  links.forEach((link, index) => {
    const [upper, lower] = isTurned[index] === true ? [link.to, link.from] : [link.from, link.to]
    uppers[lower]?.push(upper)
    lowers[upper]?.push(lower)
  })
  const sorted = topological(count, uppers, lowers)
  const rank = Array.from({ length: count }, () => 0)
  const at = (box: number): number => rank[box] ?? 0
  for (const box of sorted) for (const lower of lowers[box] ?? []) rank[lower] = Math.max(at(lower), at(box) + step)
  for (let pass = 0; pass < 8; pass++) {
    let isMoved = false
    for (const box of [...sorted].reverse()) {
      const above = uppers[box] ?? []
      const below = lowers[box] ?? []
      const next = below.length > above.length
        ? Math.min(...below.map((lower) => at(lower) - step))
        : above.length > below.length
          ? Math.max(...above.map((upper) => at(upper) + step))
          : at(box)
      if (next !== at(box)) {
        rank[box] = next
        isMoved = true
      }
    }
    if (!isMoved) break
  }
  const least = Math.min(...rank)
  return rank.map((value) => value - least)
}
