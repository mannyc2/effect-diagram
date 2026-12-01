/**
 * Sides, a tree's algorithm: the root in the middle, its branches split between its right and its left so the two
 * sides stand about as tall, each branch's children beside it on its side, as a mind map spreads.
 */
import type * as Algorithm from "../../../draw/Algorithm.ts"

/** The space between two children, between a group of children and the next, and between a node and its children. */
const GAP_Y = 8
const GROUP_GAP = 18
const GAP_X = 36
const BRANCH_GAP_X = 52
const BRANCH_GAP_Y = 28

type N = {
  w: number
  h: number
  kids: Array<N>
  extent: number
  rel: number
  own: number
  below: number
  x: number
  y: number
  band: number
  side: number
}

const nodeOf = (tree: Algorithm.Sized, all: Array<N>): N => {
  const self: N = { w: tree.width, h: tree.height, kids: [], extent: 0, rel: 0, own: 0, below: 0, x: 0, y: 0, band: 0, side: 1 }
  all.push(self)
  self.kids = tree.children.map((child) => nodeOf(child, all))
  return self
}

/** Each node's top middle, root first and then each child's in turn: the root's at its middle's height 0. */
const place = (root: Algorithm.Sized, common: Algorithm.Common): ReadonlyArray<Readonly<{ x: number; y: number }>> => {
  const gapY = common.gap ?? GAP_Y
  const gapX = common.rankGap ?? GAP_X
  const ns: Array<N> = []
  const top = nodeOf(root, ns)
  const stack = (list: ReadonlyArray<N>, gap: number): Readonly<{ total: number; middle: number }> => {
    let y = 0
    let last = 0
    list.forEach((c, k) => {
      c.rel = y
      const next = list[k + 1]
      last = c.kids.length > 0 || (next !== undefined && next.kids.length > 0) ? Math.max(gap, GROUP_GAP) : gap
      y += c.extent + last
    })
    const a = list[0]
    const b = list[list.length - 1]
    return { total: y - last, middle: a === undefined || b === undefined ? 0 : (a.rel + a.own + a.h / 2 + b.rel + b.own + b.h / 2) / 2 }
  }
  const measureTree = (n: N): void => {
    n.kids.forEach(measureTree)
    if (n.kids.length === 0) {
      n.extent = n.h
      return
    }
    const { total, middle } = stack(n.kids, gapY)
    const above = middle - n.h / 2
    const low = Math.min(0, above)
    n.extent = Math.max(total, above + n.h) - low
    n.own = above - low
    n.below = -low
  }
  top.kids.forEach(measureTree)
  const branches = top.kids
  const count = branches.length
  const total = branches.reduce((sum, branch) => sum + branch.extent, 0)
  let split = count
  let best = Infinity
  let right = 0
  for (let k = 1; k < count; k++) {
    right += branches[k - 1]?.extent ?? 0
    const diff = Math.abs(2 * right - total + (2 * k - count) * BRANCH_GAP_Y)
    if (diff < best) {
      best = diff
      split = k
    }
  }
  ;[branches.slice(0, split), branches.slice(split)].forEach((side, index) => {
    if (side.length === 0) return
    const { middle } = stack(side, BRANCH_GAP_Y)
    side.forEach((c) => {
      c.band = c.rel - middle
      c.side = index === 0 ? 1 : -1
    })
  })
  top.y = -top.h / 2
  ns.forEach((n) => {
    if (n !== top) n.y = n.band + n.own
    n.kids.forEach((c) => {
      if (n !== top) {
        c.side = n.side
        c.band = n.band + n.below + c.rel
      }
      c.x = n.x + c.side * (n.w / 2 + (n === top ? BRANCH_GAP_X : gapX) + c.w / 2)
    })
  })
  return ns.map((n) => ({ x: n.x, y: n.y }))
}

/** Sides as a tree's algorithm: its lines leave a node from the side its child is on. */
export const algorithm: Algorithm.Tree = { family: "tree", name: "sides", lines: "sides", place }
