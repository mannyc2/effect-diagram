// Layout timed where it runs. This is the code the page's "Time it" button runs in the reader's browser, and the
// time gate's measure in bench/probes/rewrite.ts, on the public entries: each label measured with the bundled tables
// (`Text.layerBuiltin`), the graph sized from them, then the layered engine run on it. Each run lays out a fresh copy
// of the graph, after ten warm-up runs, and the median is what the gate compares with twice the size's quiet figure
// in bench/budgets.json.
import * as Kernel from "effect-diagram/Kernel"
import * as Layout from "effect-diagram/Layout"
import * as Text from "effect-diagram/Text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { memoize } from "effect/Function"
import * as Number from "effect/Number"

/** A graph of bench/fixtures/graphs.json, as the time gate lays it out. */
export interface Graph {
  readonly nodes: ReadonlyArray<{ readonly id: string; readonly label: string; readonly group?: string }>
  readonly edges: ReadonlyArray<{ readonly from: string; readonly to: string; readonly label?: string }>
  readonly groups?: ReadonlyArray<{ readonly id: string; readonly label?: string }>
}

const label = { family: "Geist", size: 14, weight: 500 }
const spacing = { node: 24, rank: 48, edge: 12 }

/** The Measure a page with no font file draws a font with, prepared once for each font. */
const measured = memoize((font: Text.Font): Text.Measure =>
  Effect.runSync(
    Effect.provide(Effect.flatMap(Text.TextMetrics, (metrics) => metrics.prepare([font])), Text.layerBuiltin)
  )
)

/** One layout: every label measured, the graph sized, the layered engine run. */
export const layOut = (graph: Graph): Layout.Placed => {
  const m = measured(label)
  const box = (text: string) => m({ text, font: label, maxWidth: 200 })
  // pattern-exception: PAT-04 — the graph sized from its labels, inside the layout the time gate times (bench: no harness code inside a measurement)
  /* oxlint-disable effecttsgo/prefer-effect-array */
  const sized: Layout.Graph = {
    direction: "TB",
    nodes: graph.nodes.map((n) => {
      const b = box(n.label)
      return { id: n.id, width: b.width + 24, height: b.height + 16, group: n.group }
    }),
    edges: graph.edges.map((e, i) => ({
      id: `${e.from}->${e.to}#${i}`,
      from: e.from,
      to: e.to,
      label: e.label === undefined ? undefined : box(e.label)
    })),
    groups: (graph.groups ?? []).map((g) => ({
      id: g.id,
      padding: 16,
      label: g.label === undefined ? undefined : box(g.label)
    })),
    rules: []
  }
  /* oxlint-enable effecttsgo/prefer-effect-array */
  return Effect.runSync(Kernel.run(Layout.layered.run(sized, spacing), "layout"))
}

/** The median of `runs` layouts of fresh copies of `graph`, in ms, after up to ten warm-up runs. */
export const medianMs = (graph: Graph, runs: number): number => {
  const warm = Math.min(10, runs)
  const copies = globalThis.Array.from({ length: warm + runs }, () => structuredClone(graph))
  for (const copy of copies.slice(0, warm)) layOut(copy)
  const times = Array.map(copies.slice(warm), (copy) => {
    const started = performance.now()
    layOut(copy)
    return performance.now() - started
  })
  const sorted = Array.sort(times, Number.Order)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2
}

/** The smallest step this runtime's clock takes, in ms: a browser coarsens `performance.now()`. */
export const clockStep = (): number => {
  let least = globalThis.Number.POSITIVE_INFINITY
  for (let i = 0; i < 50; i++) {
    const a = performance.now()
    let b = performance.now()
    while (b === a) b = performance.now()
    least = Math.min(least, b - a)
  }
  return least
}
