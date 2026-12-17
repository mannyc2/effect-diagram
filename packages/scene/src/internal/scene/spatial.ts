/**
 * A packed R-tree over a scene's marks where they are drawn (every group, pose and the camera applied), built by
 * Sort-Tile-Recursive on its first query and kept for the scene: the marks whose boxes meet a box, and the marks
 * nearest a point by their boxes. Reads boxes from `SceneBoxes` (`./index.ts`) and packs `NODE` marks directly into
 * leaf nodes without a singleton-leaf level. A mark whose box is not a number is in no box and near no point. No
 * Schema and no Effect.
 */
import * as Array from "effect/Array"
import * as Order from "effect/Order"
import { boxesOf } from "./index.ts"
import type * as Scene from "./sceneTypes.ts"

type Box = Scene.Box
type Point = Scene.Point

/** Children (or mark indices in a leaf) per node. */
const NODE = 16
const NO_CHILDREN: ReadonlyArray<Node> = []
const NO_MARKS: ReadonlyArray<number> = []

/** A node: the box around everything under it (x0, y0, x1, y1), and either child nodes or leaf mark indices. */
interface Node {
  readonly x0: number
  readonly y0: number
  readonly x1: number
  readonly y1: number
  readonly children: ReadonlyArray<Node>
  readonly marks: ReadonlyArray<number>
}

/** A scene's tree: its root (none when no mark has a box), shared extents, and the marks whose boxes are not numbers. */
interface Tree {
  readonly root: Node | undefined
  readonly extents: Float64Array
  readonly loose: ReadonlyArray<number>
}

const trees = /*#__PURE__*/ new WeakMap<Scene.Scene, Tree>()

const aroundNodes = (nodes: ReadonlyArray<Node>): Node => {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const n of nodes) {
    if (n.x0 < x0) x0 = n.x0
    if (n.y0 < y0) y0 = n.y0
    if (n.x1 > x1) x1 = n.x1
    if (n.y1 > y1) y1 = n.y1
  }
  return { x0, y0, x1, y1, children: nodes, marks: NO_MARKS }
}

const leafAround = (extents: Float64Array, marks: ReadonlyArray<number>): Node => {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const i of marks) {
    const off = i * 4
    const mx0 = extents[off] ?? 0
    const my0 = extents[off + 1] ?? 0
    const mx1 = extents[off + 2] ?? 0
    const my1 = extents[off + 3] ?? 0
    if (mx0 < x0) x0 = mx0
    if (my0 < y0) y0 = my0
    if (mx1 > x1) x1 = mx1
    if (my1 > y1) y1 = my1
  }
  return { x0, y0, x1, y1, children: NO_CHILDREN, marks }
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
      out.push(aroundNodes(group))
    }
  }
  return out
}

/** First STR level: packs `NODE` valid mark indices directly into leaf nodes. */
const packLeaves = (extents: Float64Array, valid: ReadonlyArray<number>): Array<Node> => {
  if (valid.length <= NODE) return [leafAround(extents, valid)]
  const parents = Math.ceil(valid.length / NODE)
  const slice = Math.ceil(Math.sqrt(parents)) * NODE
  const indexX = Order.mapInput(Order.Number, (i: number) => (extents[i * 4] ?? 0) + (extents[i * 4 + 2] ?? 0))
  const indexY = Order.mapInput(Order.Number, (i: number) => (extents[i * 4 + 1] ?? 0) + (extents[i * 4 + 3] ?? 0))
  const out: Array<Node> = []
  for (const column of Array.chunksOf(Array.sort(valid, indexX), slice)) {
    for (const group of Array.chunksOf(Array.sort(column, indexY), NODE)) {
      out.push(leafAround(extents, group))
    }
  }
  return out
}

const build = (scene: Scene.Scene): Tree => {
  const known = trees.get(scene)
  if (known !== undefined) return known
  const { drawn, extents, loose } = boxesOf(scene)
  const valid: Array<number> = []
  const count = drawn.marks.length
  for (let i = 0; i < count; i++) {
    if (!globalThis.Number.isNaN(extents[i * 4] ?? NaN)) valid.push(i)
  }
  let level: Array<Node> = valid.length === 0 ? [] : packLeaves(extents, valid)
  while (level.length > 1) level = pack(level)
  const out: Tree = { root: level[0], extents, loose }
  trees.set(scene, out)
  return out
}

const meets = (
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  qx0: number,
  qy0: number,
  qx1: number,
  qy1: number
): boolean => x0 <= qx1 && qx0 <= x1 && y0 <= qy1 && qy0 <= y1

/** The indices of the marks whose boxes meet a box (edges touching count), in the scene's order. */
export const searchIndices = (scene: Scene.Scene, box: Box): Array<number> => {
  const { extents, root } = build(scene)
  const qx0 = box.x
  const qy0 = box.y
  const qx1 = box.x + box.width
  const qy1 = box.y + box.height
  const out: Array<number> = []
  const walk = (n: Node): void => {
    if (!meets(n.x0, n.y0, n.x1, n.y1, qx0, qy0, qx1, qy1)) return
    for (const i of n.marks) {
      const off = i * 4
      if (
        meets(
          extents[off] ?? 0,
          extents[off + 1] ?? 0,
          extents[off + 2] ?? 0,
          extents[off + 3] ?? 0,
          qx0,
          qy0,
          qx1,
          qy1
        )
      ) {
        out.push(i)
      }
    }
    for (const c of n.children) walk(c)
  }
  if (root !== undefined) walk(root)
  return Array.sort(out, Order.Number)
}

/** The indices of the marks whose boxes are not numbers: no box finds them, so a query that must not miss adds them. */
export const looseIndices = (scene: Scene.Scene): ReadonlyArray<number> => build(scene).loose

/** How far a point is from an axis-aligned box; 0 inside it. */
const boxGap = (x0: number, y0: number, x1: number, y1: number, at: Point): number =>
  Math.hypot(Math.max(x0 - at.x, 0, at.x - x1), Math.max(y0 - at.y, 0, at.y - y1))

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
  const { extents, root } = build(scene)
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
    if (best.length >= want && last !== undefined && boxGap(n.x0, n.y0, n.x1, n.y1, at) > last.d) return
    for (const i of n.marks) {
      if (keep === undefined || keep(i)) {
        const off = i * 4
        offer(boxGap(extents[off] ?? 0, extents[off + 1] ?? 0, extents[off + 2] ?? 0, extents[off + 3] ?? 0, at), i)
      }
    }
    const near = Array.sort(
      n.children,
      Order.mapInput(Order.Number, (c: Node) => boxGap(c.x0, c.y0, c.x1, c.y1, at))
    )
    for (const c of near) walk(c)
  }
  walk(root)
  return Array.map(best, (b) => b.i)
}
