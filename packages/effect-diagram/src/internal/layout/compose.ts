/**
 * The group composer: a graph's levels laid out inner first, each by its own engine in its own slices, then put
 * together (`withGroups`); the built-in engines composed this way; a finished placement settled (`settle`); and the
 * least width a composed placement spans. Plain.
 */
import * as Array from "effect/Array"
import * as Kernel from "../../Kernel.ts"
import { finish, verify } from "./assemble.ts"
import { grid as gridFlat } from "./engines/grid.ts"
import { layered as layeredFlat } from "./engines/layered.ts"
import { manual as manualFlat } from "./engines/manual.ts"
import { radial as radialFlat } from "./engines/radial.ts"
import { rail as railFlat } from "./engines/rail.ts"
import { stress as stressFlat } from "./engines/stress.ts"
import { tree as treeFlat } from "./engines/tree.ts"
import { build, flat, type K, type Kind, type Level, measure, note, structure, trusted } from "./groups.ts"
import type * as Layout from "./layoutTypes.ts"
import * as P from "./place.ts"

type Rule = Layout.Rule
type Graph = Layout.Graph
type Placed = Layout.Placed
type Engine = Layout.Engine
type Tag = Layout.Tag

type Composed = ReturnType<typeof finish>
type RunState = {
  readonly k: K
  li: number
  cur?: { readonly level: Level; readonly run: Kernel.Run<Placed> } | undefined
}

const compose = (
  engine: Engine,
  graph: Graph,
  spacing: Layout.Spacing,
  pointer?: (rule: Rule) => string,
  flatOnly = false
): Kernel.Run<Composed> =>
  Kernel.make({
    init: (): RunState => ({ k: structure(engine, graph, spacing, pointer, flatOnly), li: 0 }),
    step: (s, budget) => {
      const id = s.k.order[s.li]
      if (id === undefined) return { units: 0, done: finish(s.k) }
      if (s.cur === undefined) {
        const level = build(s.k, id)
        const sp = level.gap === undefined ? spacing : { ...spacing, node: level.gap }
        s.cur = { level, run: flat(level.engine).run(level.graph, sp) }
      }
      const { level, run } = s.cur
      const before = run.units
      const placed = run.step(budget)
      const units = run.units - before
      if (placed === undefined) return { units }
      const fe = flat(level.engine)
      level.placed = trusted.has(fe)
        ? placed
        : { ...P.withRoutes(level.graph, placed), unmet: [...placed.unmet, ...verify(level.graph, placed, fe.honors)] }
      measure(s.k, level)
      s.k.levels.set(level.id, level)
      s.cur = undefined
      return ++s.li >= s.k.order.length ? { units, done: finish(s.k) } : { units }
    }
  })

export const leastWidth = (
  engine: Engine,
  graph: Graph,
  spacing: Layout.Spacing,
  least: (level: Graph, spacing: Layout.Spacing, engine: Engine) => number
): number | undefined => {
  const k = structure(engine, graph, spacing)
  if (!k.recursive) return undefined
  const wide = new Map<string, number>()
  for (const id of k.order) {
    const l = build(k, id)
    const nodes = Array.map(l.graph.nodes, (n) => (k.groupIx.has(n.id) ? { ...n, width: wide.get(n.id) ?? 0 } : n))
    const own = least({ ...l.graph, nodes }, l.gap === undefined ? spacing : { ...spacing, node: l.gap }, l.engine)
    const b = k.graph.groups[k.groupIx.get(id) ?? -1]
    wide.set(
      id,
      b === undefined ? own : b.padding * 2 + Math.max(own, nodes.length === 0 ? 48 : 0, b.label?.width ?? 0)
    )
  }
  return wide.get("")
}

const at = (graph: Graph) => (r: Rule): string => {
  const i = graph.rules.indexOf(r)
  return i < 0 ? "/layout/rules" : `/layout/rules/${i}`
}
const said = (
  c: Composed
): Composed["placed"] => (c.problems.length === 0 ? c.placed : { ...c.placed, problems: c.problems })

/**
 * An engine composed for groups: each group laid out on its own by its own engine, then put together. `own`: its
 * routes are its own, moved in place. A `kind` makes it one a group may name.
 */
export const withGroups = (engine: Engine, own = false, as?: Kind): Engine => {
  const wrapped: Engine = {
    name: engine.name,
    honors: engine.honors,
    run: (graph, spacing) => Kernel.map(compose(wrapped, graph, spacing, at(graph)), said)
  }
  note(wrapped, engine, own, as)
  return wrapped
}

export const layered: Engine = /*#__PURE__*/ withGroups(layeredFlat, true, "flow")
export const grid: Engine = /*#__PURE__*/ withGroups(gridFlat, true, "whole")
export const manual: Engine = /*#__PURE__*/ withGroups(manualFlat, true, "detour")
export const rail: Engine = /*#__PURE__*/ withGroups(railFlat, true, "builtin")
export const tree: Engine = /*#__PURE__*/ withGroups(treeFlat, true, "builtin")
export const radial: Engine = /*#__PURE__*/ withGroups(radialFlat, true, "builtin")
export const stress: Engine = /*#__PURE__*/ withGroups(stressFlat, true, "builtin")

const SETTLE: Layout.Spacing = { node: 24, rank: 48, edge: 12 }

/**
 * A placement made elsewhere (an engine that waits) finished as a composed one: groups boxed, lines routed, rules
 * checked; within `maxUnits`, or the placement as it came.
 */
export const settle = (
  graph: Graph,
  placed: Placed,
  engine: { readonly name: string; readonly honors: ReadonlyArray<Tag> },
  spacing: Layout.Spacing = SETTLE,
  maxUnits: number = Kernel.limits().maxUnits
): Placed & { readonly labels: Float64Array } => {
  const stub: Engine = { name: engine.name, honors: engine.honors, run: () => Kernel.done(placed) }
  const run = compose(stub, graph, spacing, at(graph), true)
  let left = Number.isFinite(maxUnits) && maxUnits > 0 ? Math.round(maxUnits) : Kernel.limits().maxUnits
  while (left > 0) {
    const before = run.units
    const composed = run.step(left)
    if (composed !== undefined) return said(composed)
    left -= Math.max(1, run.units - before)
  }
  return { ...placed, labels: new Float64Array(graph.edges.length * 2).fill(NaN) }
}
