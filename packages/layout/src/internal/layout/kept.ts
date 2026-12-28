/**
 * The rules a placement does not keep, read off the placement itself: the one check there is, whatever engine placed it.
 * Plain.
 */
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import type * as Layout from "./layoutTypes.ts"
import * as P from "./place.ts"

const SIDE = { start: -0.5, center: 0, end: 0.5 } as const

const max = (at: ReadonlyArray<number>): number => Number.ReducerMax.combineAll(at)
const min = (at: ReadonlyArray<number>): number => Number.ReducerMin.combineAll(at)
const spread = (at: ReadonlyArray<number>): number => max(at) - min(at)
const steps = (at: ReadonlyArray<number>): ReadonlyArray<number> => Array.zipWith(at, at.slice(1), (a, b) => b - a)
const kept = () => true

/**
 * The rules among `checked`'s tags that a placement does not keep, within half a pixel. A rule that says no place (a
 * port with no offset, a size, a pull) is not checked.
 */
export const unkept = (
  graph: Layout.Graph,
  { routes, x, y }: Pick<Layout.Placed, "x" | "y" | "routes">,
  checked: ReadonlyArray<Layout.Tag>
): ReadonlyArray<Layout.Rule> => {
  const rules = Array.filter(graph.rules, (r) => checked.includes(r._tag))
  if (rules.length === 0) return []
  const index = P.indexOf(graph)
  const size = P.sizes(graph, index)
  const { sign, tb } = P.dirTransform(graph.direction)
  /** Where each part is on an axis: its middle, or `side` of its extent from there. */
  const on = (targets: Layout.Targets, axis: Layout.Axis, side = 0): ReadonlyArray<number> => {
    const [at, ext] = axis === "x" ? [x, size.w] : [y, size.h]
    return Array.map(P.members(targets, index), (i) => P.v(at, i) + side * P.v(ext, i))
  }
  /** The same along the flow, growing with it. */
  const along = (targets: Layout.Targets, side = 0) =>
    Array.map(on(targets, tb ? "y" : "x", side * sign), (p) => p * sign)
  const at = (part: string, axis: Layout.Axis, to: number | undefined) =>
    to === undefined || Array.every(on([part], axis), (p) => Math.abs(p - to) <= 0.5)
  /** Whether every box of `these` begins before any of `those` ends: a rank is one band along the flow. */
  const level = (these: Layout.Targets, those: Layout.Targets) =>
    max(along(these, -0.5)) <= min(along(those, 0.5)) + 0.5
  const all = Array.map(graph.nodes, (n) => n.id)
  /** Whether the line `k` meets the part at its `end` as far along the side as `r` asks. */
  const meets = (r: Pick<P.Port, "side"> & Partial<P.Port>, k: number, end: "from" | "to") => {
    const i = index.get(graph.edges[k]?.[end] ?? "") ?? -1
    const [px, py] = P.sidePoint(
      [P.v(x, i), P.v(y, i), P.v(size.w, i), P.v(size.h, i)],
      r.side,
      graph.direction,
      r.offset
    )
    const route = routes[k] ?? P.NONE
    const j = end === "from" ? 0 : route.length - 2
    return Math.hypot(P.v(route, j) - px, P.v(route, j + 1) - py) <= 0.5
  }
  const keeps: (r: Layout.Asked) => boolean = P.matchRule({
    Pin: (r) => at(r.part, "x", r.x) && at(r.part, "y", r.y),
    Align: (r) => spread(on(r.targets, r.axis, SIDE[r.at ?? "center"])) <= 0.5,
    Distribute: (r) => spread(steps(Array.sort(on(r.targets, r.axis), Number.Order))) <= 1,
    Gap: (r) => Array.every(steps([...on([r.from], r.axis), ...on([r.to], r.axis)]), (d) => d >= r.min - 0.5),
    Order: (r) =>
      Array.every(steps(r.axis === "flow" ? along(r.targets) : on(r.targets, tb ? "x" : "y")), (d) => d > 0),
    Rank: (r) => (r.rank === "last" ? level(all, r.targets) : level(r.targets, r.rank === "same" ? r.targets : all)),
    Port: (r) =>
      r.offset === undefined || r.free === true ||
      Array.every(graph.edges, (e, k) =>
        !P.targetIds(r.lines).includes(e.id) ||
        ((r.end === "to" || meets(r, k, "from")) && (r.end === "from" || meets(r, k, "to")))),
    Near: kept,
    Group: kept,
    Size: kept,
    Nudge: kept
  })
  return Array.filter(rules, (r) => !keeps(r))
}
