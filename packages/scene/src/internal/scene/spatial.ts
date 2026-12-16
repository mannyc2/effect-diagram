/**
 * A packed R-tree over a scene's marks where they are drawn (every group, pose and the camera applied), built by
 * Sort-Tile-Recursive on its first query and kept for the scene: the marks whose boxes meet a box, and the marks
 * nearest a point by their boxes. A mark whose box is not a number is in no box and near no point. No Schema and no
 * Effect.
 */
import * as Array from "effect/Array"
import * as Order from "effect/Order"
import { bounds, boxed, finite } from "./outline.ts"
import type * as Scene from "./sceneTypes.ts"
import { placed } from "./space.ts"

type Box = Scene.Box
type Point = Scene.Point

/** Children per node. */
const NODE = 16

/** A node: the box around everything under it (x0, y0, x1, y1), and its children; a mark itself has its index alone. */
interface Node {
  readonly x0: number
  readonly y0: number
  readonly x1: number
  readonly y1: number
  readonly children: ReadonlyArray<Node>
  readonly marks: ReadonlyArray<number>
}

/** A scene's tree: its root (none when no mark has a box), and the marks whose boxes are not numbers. */
interface Tree {
  readonly root: Node | undefined
  readonly loose: ReadonlyArray<number>
}

const trees = /*#__PURE__*/ new WeakMap<Scene.Scene, Tree>()

const around = (nodes: ReadonlyArray<Node>, children: ReadonlyArray<Node>, marks: ReadonlyArray<number>): Node => {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const n of nodes) {
    x0 = Math.min(x0, n.x0)
    y0 = Math.min(y0, n.y0)
    x1 = Math.max(x1, n.x1)
    y1 = Math.max(y1, n.y1)
  }
  return { x0, y0, x1, y1, children, marks }
}

const byX: Order.Order<Node> = /*#__PURE__*/ Order.mapInput(Order.Number, (n) => n.x0 + n.x1)
const byY: Order.Order<Node> = /*#__PURE__*/ Order.mapInput(Order.Number, (n) => n.y0 + n.y1)

/** One level up: the nodes sorted into vertical slices by their centres' x, each slice by y, packed `NODE` a parent. */
const pack = (nodes: ReadonlyArray<Node>): Array<Node> => {
  const parents = Math.ceil(nodes.length / NODE)
  const slice = Math.ceil(Math.sqrt(parents)) * NODE
  const out: Array<Node> = []
  for (const column of Array.chunksOf(Array.sort(nodes, byX), slice)) {
    for (const group of Array.chunksOf(Array.sort(column, byY), NODE)) {
      out.push(around(group, group, []))
    }
  }
  return out
}

const build = (scene: Scene.Scene): Tree => {
  const known = trees.get(scene)
  if (known !== undefined) return known
  const loose: Array<number> = []
  let level: Array<Node> = []
  for (const [i, m] of placed(scene).marks.entries()) {
    // The box `bounds` gives one mark, as `Scene.boundsOf` does: a query answers as a brute force over those boxes.
    const b = finite(boxed(m)) ? bounds([m]) : boxed(m)
    if (finite(b)) level.push({ x0: b.x, y0: b.y, x1: b.x + b.width, y1: b.y + b.height, children: [], marks: [i] })
    else loose.push(i)
  }
  while (level.length > 1) level = pack(level)
  const out = { root: level[0], loose }
  trees.set(scene, out)
  return out
}

const meets = (n: Node, x0: number, y0: number, x1: number, y1: number): boolean =>
  n.x0 <= x1 && x0 <= n.x1 && n.y0 <= y1 && y0 <= n.y1

/** The indices of the marks whose boxes meet a box (edges touching count), in the scene's order. */
export const searchIndices = (scene: Scene.Scene, box: Box): Array<number> => {
  const { root } = build(scene)
  const x0 = box.x
  const y0 = box.y
  const x1 = box.x + box.width
  const y1 = box.y + box.height
  const out: Array<number> = []
  const walk = (n: Node): void => {
    if (!meets(n, x0, y0, x1, y1)) return
    for (const i of n.marks) out.push(i)
    for (const c of n.children) walk(c)
  }
  if (root !== undefined) walk(root)
  return Array.sort(out, Order.Number)
}

/** The indices of the marks whose boxes are not numbers: no box finds them, so a query that must not miss adds them. */
export const looseIndices = (scene: Scene.Scene): ReadonlyArray<number> => build(scene).loose

/** How far a point is from a node's box; 0 inside it. */
const gap = (n: Node, at: Point): number =>
  Math.hypot(Math.max(n.x0 - at.x, 0, at.x - n.x1), Math.max(n.y0 - at.y, 0, at.y - n.y1))

/**
 * The indices of up to `k` marks nearest a point by their boxes (0 inside one), those `keep` passes, nearest first and,
 * at the same distance, in the scene's order.
 */
export const nearestIndices = (
  scene: Scene.Scene,
  at: Point,
  k: number,
  keep?: (index: number) => boolean
): Array<number> => {
  const want = globalThis.Number.isNaN(k) ? 0 : Math.floor(k)
  const { root } = build(scene)
  if (!(want > 0) || root === undefined || !globalThis.Number.isFinite(at.x) || !globalThis.Number.isFinite(at.y)) {
    return []
  }
  // The best found so far, nearest first then in order: a node farther than the last of a full list is skipped.
  const best: Array<{ readonly d: number; readonly i: number }> = []
  const worse = (a: { readonly d: number; readonly i: number }, b: { readonly d: number; readonly i: number }) =>
    a.d > b.d || (a.d === b.d && a.i > b.i)
  const offer = (d: number, i: number) => {
    const entry = { d, i }
    const last = best.at(-1)
    if (best.length >= want && last !== undefined && !worse(last, entry)) return
    let j = best.length
    while (j > 0 && worse(best[j - 1] ?? entry, entry)) j--
    best.splice(j, 0, entry)
    if (best.length > want) best.pop()
  }
  const walk = (n: Node): void => {
    const last = best.at(-1)
    if (best.length >= want && last !== undefined && gap(n, at) > last.d) return
    for (const i of n.marks) if (keep === undefined || keep(i)) offer(gap(n, at), i)
    const near = Array.sort(n.children, Order.mapInput(Order.Number, (c: Node) => gap(c, at)))
    for (const c of near) walk(c)
  }
  walk(root)
  return Array.map(best, (b) => b.i)
}
