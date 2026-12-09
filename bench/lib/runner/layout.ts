/**
 * layout: bench/run.ts `inTurn` (warm min(10, runs) calls, then `runs` timed, median with the two middles averaged), on
 * one prepared graph and fresh, then with `alloc` (node) the bytes one layout of a fresh graph allocates. Plain: it
 * runs inside the runner's measured process.
 */
// pattern-exception: PAT-04 — the layout measure's timing loops, inside the runner's measured process (bench: measure.ts layout; no harness code inside a measurement)
/* oxlint-disable effecttsgo/async-function, effecttsgo/prefer-effect-array */
import type { Graph, HotOp } from "../../probe.ts"
import { probeOf } from "../context.ts"
import { median, spread } from "../stats.ts"
import { allocated, inTurn, inTurnFresh, type RandomGraph, type Run, timedLoad } from "./run.ts"

/** bench/budgets.json at 9fed63dc: layout runs per size, and the stress graphs' runs. Fixed for every worktree. */
const LAYOUT_RUNS: Readonly<Record<string, number>> = { 8: 200, 20: 120, 50: 60, 100: 30, 200: 20 }
const STRESS_RUNS = 3

export const measureLayout = async ({ ctx, fixture, spec }: Run) => {
  const probe = probeOf(await import(spec.probe))
  if (probe.layout === undefined) return { status: "unsupported" }
  const graphs = fixture("graphs.json")
  const { value: layout, ms: loadMs } = await timedLoad(() => probe.layout!(ctx))
  const random = (graphs.random as ReadonlyArray<RandomGraph>).map(
    ({ nodes, groups, diagram }) => {
      const full = LAYOUT_RUNS[String(nodes)] ?? 20
      const runs = spec.quick ? Math.max(5, Math.ceil(full / 4)) : full
      const times = inTurn(runs, layout(diagram))
      const fresh = inTurnFresh(runs, () => layout(structuredClone(diagram)))
      return {
        nodes,
        groups,
        edges: diagram.edges.length,
        runs,
        medianMs: median(times),
        spreadMs: spread(times),
        freshMedianMs: median(fresh),
        freshSpreadMs: spread(fresh)
      }
    }
  )
  // BUDGETS `time.allocMB`: what one layout of a fresh graph allocates once warm, r5's reading (node, --expose-gc).
  const alloc: Array<object> = []
  for (const { nodes, diagram } of spec.alloc === true ? graphs.random as ReadonlyArray<RandomGraph> : []) {
    const op: HotOp<Graph> = { input: () => structuredClone(diagram), run: (graph) => layout(graph)() }
    const got = await allocated(op as HotOp, true)
    alloc.push(typeof got === "string" ? { nodes, status: got } : { nodes, ...got, mb: got.bytesPerOp / 1e6 })
  }
  const stress = spec.quick || spec.alloc === true
    ? []
    : (graphs.stress as ReadonlyArray<{ name: string; diagram: Graph }>).map(({ name, diagram }) => {
      const times = inTurn(STRESS_RUNS, layout(diagram))
      return {
        name,
        nodes: diagram.nodes.length,
        edges: diagram.edges.length,
        runs: STRESS_RUNS,
        medianMs: median(times),
        spreadMs: spread(times)
      }
    })
  return {
    status: "ok",
    loadMs,
    random,
    stress,
    ...(spec.alloc === true ? { alloc } : {}),
    note: probe.notes?.layout
  }
}
