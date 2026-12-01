/**
 * Outline, a tree's algorithm: every node on a row of its own, from the top, each indented a step further than its
 * parent, with a little more room before each of the root's branches, as an outline reads down.
 */
import type * as Algorithm from "../../../draw/Algorithm.ts"

/** The space between two rows, and how far a child is indented past its parent. */
const ROW_GAP = 10
export const INDENT = 28

/** Each node's top middle, root first and then each child's in turn: the root's at the top left. */
const place = (root: Algorithm.Sized, common: Algorithm.Common): ReadonlyArray<Readonly<{ x: number; y: number }>> => {
  const gap = common.gap ?? ROW_GAP
  const indent = common.rankGap ?? INDENT
  const out: Array<Readonly<{ x: number; y: number }>> = []
  let row = 0
  const visit = (node: Algorithm.Sized, depth: number): void => {
    if (depth === 1) row += gap
    out.push({ x: depth * indent + node.width / 2, y: row })
    row += node.height + gap
    node.children.forEach((child) => visit(child, depth + 1))
  }
  visit(root, 0)
  return out
}

/** Outline as a tree's algorithm: its lines run down a trunk at a node's left to each child. */
export const algorithm: Algorithm.Tree = { family: "tree", name: "outline", lines: "outline", place }
