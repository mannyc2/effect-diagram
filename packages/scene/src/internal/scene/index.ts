/**
 * Lazy per-scene indexes, memoized via `Function.memoize` on `Scene`:
 * - `lookupOf`: mark indices by id, part (`part` and `parts`), and group — zero geometry work.
 * - `boxesOf`: single-pass placed marks, raw `boxed(m)`, normalized finite `Float64Array` extents, non-finite indices,
 *   and whole-scene union bounds, shared by `boundsOf`, `parts`, `spatial`, `overlapsOf`, and `lint`.
 */
import { memoize } from "effect/Function"
import * as Order from "effect/Order"
import { boxed, finite } from "./outline.ts"
import type * as Scene from "./sceneTypes.ts"
import { groupsOf, placed } from "./space.ts"

type Box = Scene.Box

export interface SceneLookup {
  /** Mark indices by `mark.id`, in scene order. */
  readonly byId: ReadonlyMap<string, ReadonlyArray<number>>
  /** Mark indices matching `mark.part` or `mark.parts`, in scene order. */
  readonly byPart: ReadonlyMap<string, ReadonlyArray<number>>
  /** Mark indices inside each group id (via `groupsOf`), in scene order; empty when scene has no groups. */
  readonly byGroup: ReadonlyMap<string, ReadonlyArray<number>>
}

export interface SceneBoxes {
  /** Placed scene (`placed(scene)`). */
  readonly drawn: Scene.Scene
  /** Raw `boxed(drawn.marks[i])` for every mark index `i`. */
  readonly boxes: ReadonlyArray<Box>
  /** Normalized finite extents `[x0, y0, x1, y1]` per mark index (`NaN` in slot `i*4` if non-finite). */
  readonly extents: Float64Array
  /** Indices of marks with non-finite boxes, in scene order. */
  readonly loose: ReadonlyArray<number>
  /** Union bounding box of all finite marks (`{ x: 0, y: 0, width: 0, height: 0 }` when none). */
  readonly allBounds: Box
}

const ZERO_BOX: Box = { x: 0, y: 0, width: 0, height: 0 }

const pushIndex = (map: Map<string, Array<number>>, key: string, i: number): void => {
  const list = map.get(key)
  if (list === undefined) map.set(key, [i])
  else if (list[list.length - 1] !== i) list.push(i)
}

/** Lazy id / part / group index over `scene.marks` (no geometry or placement). */
export const lookupOf: (scene: Scene.Scene) => SceneLookup = /*#__PURE__*/ memoize(
  (scene: Scene.Scene): SceneLookup => {
    const byId = new Map<string, Array<number>>()
    const byPart = new Map<string, Array<number>>()
    const byGroup = new Map<string, Array<number>>()
    const hasGroups = (scene.groups?.length ?? 0) > 0
    const marks = scene.marks
    for (let i = 0; i < marks.length; i++) {
      const m = marks[i]
      if (m === undefined) continue
      pushIndex(byId, m.id, i)
      if (m.part !== undefined) pushIndex(byPart, m.part, i)
      if (m.parts !== undefined) {
        for (const p of m.parts) pushIndex(byPart, p, i)
      }
      if (hasGroups) {
        for (const g of groupsOf(scene, m)) pushIndex(byGroup, g.id, i)
      }
    }
    return { byId, byPart, byGroup }
  }
)

const buildBoxes = (drawn: Scene.Scene): SceneBoxes => {
  const marks = drawn.marks
  const n = marks.length
  const boxes = new globalThis.Array<Box>(n)
  const extents = new Float64Array(n * 4)
  const loose: Array<number> = []
  let ax0 = Infinity
  let ay0 = Infinity
  let ax1 = -Infinity
  let ay1 = -Infinity
  for (let i = 0; i < n; i++) {
    const m = marks[i]
    if (m === undefined) continue
    const b = boxed(m)
    boxes[i] = b
    const off = i * 4
    if (finite(b)) {
      const x0 = b.width >= 0 ? b.x : b.x + b.width
      const x1 = b.width >= 0 ? b.x + b.width : b.x
      const y0 = b.height >= 0 ? b.y : b.y + b.height
      const y1 = b.height >= 0 ? b.y + b.height : b.y
      extents[off] = x0
      extents[off + 1] = y0
      extents[off + 2] = x1
      extents[off + 3] = y1
      if (x0 < ax0) ax0 = x0
      if (y0 < ay0) ay0 = y0
      if (x1 > ax1) ax1 = x1
      if (y1 > ay1) ay1 = y1
    } else {
      extents[off] = NaN
      extents[off + 1] = NaN
      extents[off + 2] = NaN
      extents[off + 3] = NaN
      loose.push(i)
    }
  }
  const allBounds: Box = ax0 === Infinity ? ZERO_BOX : { x: ax0, y: ay0, width: ax1 - ax0, height: ay1 - ay0 }
  return { drawn, boxes, extents, loose, allBounds }
}

const boxesForPlaced: (drawn: Scene.Scene) => SceneBoxes = /*#__PURE__*/ memoize(buildBoxes)

/** Single-pass placed boxes and extents for `scene`, shared with `placed(scene)`. */
export const boxesOf = (scene: Scene.Scene): SceneBoxes => boxesForPlaced(placed(scene))

/** Union bounding box of the finite marks at `indices`, or `{ x: 0, y: 0, width: 0, height: 0 }` when none. */
export const unionExtents = (extents: Float64Array, indices: ReadonlyArray<number>): Box => {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (let k = 0; k < indices.length; k++) {
    const off = (indices[k] ?? 0) * 4
    const mx0 = extents[off] ?? NaN
    if (globalThis.Number.isNaN(mx0)) continue
    const my0 = extents[off + 1] ?? 0
    const mx1 = extents[off + 2] ?? 0
    const my1 = extents[off + 3] ?? 0
    if (mx0 < x0) x0 = mx0
    if (my0 < y0) y0 = my0
    if (mx1 > x1) x1 = mx1
    if (my1 > y1) y1 = my1
  }
  return x0 === Infinity ? ZERO_BOX : { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
}

/** Whether any part of `b` intersects the scene's viewport rectangle `(0, 0, width, height)`. */
export const inFrame = (scene: Scene.Scene, b: Box): boolean =>
  b.x < scene.width && b.y < scene.height && b.x + b.width > 0 && b.y + b.height > 0

const pushBehind = (map: Map<number, Array<number>>, target: number, other: number): void => {
  const list = map.get(target)
  if (list === undefined) map.set(target, [other])
  else list.push(other)
}

const sweepActive = (
  items: ReadonlyArray<number>,
  targets: Uint8Array,
  extents: Float64Array,
  offs: readonly [pLo: number, pHi: number, sLo: number, sHi: number],
  behindMap: Map<number, Array<number>>
): void => {
  const [pLoOff, pHiOff, sLoOff, sHiOff] = offs
  const active: Array<number> = []
  for (let idx = 0; idx < items.length; idx++) {
    const k = items[idx] ?? 0
    const kOff = k * 4
    const kPLo = extents[kOff + pLoOff] ?? 0
    const kSLo = extents[kOff + sLoOff] ?? 0
    const kSHi = extents[kOff + sHiOff] ?? 0
    const kTarget = targets[k] === 1
    let w = 0
    for (let r = 0; r < active.length; r++) {
      const a = active[r] ?? 0
      const aOff = a * 4
      if ((extents[aOff + pHiOff] ?? 0) < kPLo) continue
      active[w++] = a
      if ((extents[aOff + sLoOff] ?? 0) <= kSHi && kSLo <= (extents[aOff + sHiOff] ?? 0)) {
        if (kTarget && a < k) pushBehind(behindMap, k, a)
        if (targets[a] === 1 && k < a) pushBehind(behindMap, a, k)
      }
    }
    active.length = w
    active.push(k)
  }
}

const addLooseBehind = (
  targets: Uint8Array,
  extents: Float64Array,
  loose: ReadonlyArray<number>,
  behindMap: Map<number, Array<number>>
): void => {
  for (let i = 0; i < targets.length; i++) {
    if (targets[i] !== 1 || globalThis.Number.isNaN(extents[i * 4] ?? NaN)) continue
    for (const l of loose) if (l < i) pushBehind(behindMap, i, l)
  }
}

/**
 * Batch 1D sweep-line along the lower-density axis: for every finite target index (`targets[i] === 1`), returns all
 * relevant overlapping indices `j < i` (plus any non-finite `loose` indices `< i`), sorted ascending by mark index.
 */
export const sweepBehind = (
  sceneBoxes: SceneBoxes,
  targets: Uint8Array,
  relevant: Uint8Array
): Map<number, Array<number>> => {
  const { allBounds, extents, loose } = sceneBoxes
  const items: Array<number> = []
  let sumW = 0
  let sumH = 0
  let targetCount = 0
  for (let i = 0; i < relevant.length; i++) {
    if (relevant[i] === 0) continue
    const off = i * 4
    const x0 = extents[off] ?? NaN
    if (globalThis.Number.isNaN(x0)) continue
    if (targets[i] === 1) targetCount++
    items.push(i)
    sumW += (extents[off + 2] ?? x0) - x0
    sumH += (extents[off + 3] ?? 0) - (extents[off + 1] ?? 0)
  }
  const behindMap = new Map<number, Array<number>>()
  if (targetCount === 0) return behindMap
  const sweepY = sumH / Math.max(1, allBounds.height) <= sumW / Math.max(1, allBounds.width)
  const pLoOff = sweepY ? 1 : 0
  const offs: readonly [number, number, number, number] = sweepY ? [1, 3, 0, 2] : [0, 2, 1, 3]
  // pattern-exception: PAT-04 — in-place batch 1D sweep-line sort in Scene.overlaps (bench: packet seed 710007 25.3s -> 8.0s)
  // oxlint-disable-next-line effecttsgo/prefer-effect-array
  items.sort((a, b) => {
    const loA = extents[a * 4 + pLoOff] ?? 0
    const loB = extents[b * 4 + pLoOff] ?? 0
    return loA < loB ? -1 : loA > loB ? 1 : a < b ? -1 : a > b ? 1 : 0
  })
  sweepActive(items, targets, extents, offs, behindMap)
  if (loose.length > 0) addLooseBehind(targets, extents, loose, behindMap)
  for (const list of behindMap.values()) {
    // pattern-exception: PAT-04 — in-place numeric sort of per-text candidate indices (bench: packet seed 710007 25.3s -> 8.0s)
    // oxlint-disable-next-line effecttsgo/prefer-effect-array
    list.sort(Order.Number)
  }
  return behindMap
}
