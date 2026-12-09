import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Example from "../src/Example.ts"
import { dataJson } from "../src/files.ts"

const Figures = Schema.Struct({
  start: Schema.Finite,
  startP95: Schema.Finite,
  step: Schema.Finite,
  frameP95: Schema.Finite,
  worstFrame: Schema.Finite
})
const { data, value } = dataJson(
  "drag-times.json",
  Schema.Struct({
    at: Schema.String,
    command: Schema.String,
    machine: Schema.Struct({ cpu: Schema.String, bun: Schema.String, load: Schema.Array(Schema.Finite) }),
    sizes: Schema.Array(Schema.Struct({
      nodes: Schema.Finite,
      limits: Figures,
      parts: Schema.Array(Schema.Struct({ part: Schema.String, states: Schema.Finite, ...Figures.fields }))
    }))
  })
)
type Size = (typeof value.sizes)[number]

// Each figure the release gate judges, as bench/release.ts names it, in µs so that a step's fraction of a
// microsecond still reads.
const figures = [
  ["start", "start"],
  ["startP95", "start p95"],
  ["step", "a step"],
  ["frameP95", "frame p95"],
  ["worstFrame", "worst frame"]
] as const
const us = (ms: number) => Math.round(ms * 10000) / 10
/** A row of the chart: a part's figures, or their limits, in µs. */
const values = (f: typeof Figures.Type) => Array.join(Array.map(figures, ([k]) => `${us(f[k])}`), ", ")
const chart = (size: Size) =>
  Array.join(
    [
      "---",
      "config:",
      "  xyChart:",
      "    showDataLabel: true",
      "---",
      "xychart horizontal",
      `  title "Dragging on a chain of ${size.nodes} nodes, µs"`,
      `  x-axis [${Array.join(Array.map(figures, ([, name]) => `"${name}"`), ", ")}]`,
      "  y-axis \"µs\"",
      ...Array.map(size.parts, (p) => `  bar "${p.part}" [${values(p)}]`),
      `  line "limit" [${values(size.limits)}]`
    ],
    "\n"
  )

const [hundred, more] = value.sizes
if (hundred === undefined || more === undefined) throw new Error("drag-times.json has fewer than two sizes")
const over = Array.flatMap(value.sizes, (s) =>
  Array.flatMap(s.parts, (p) =>
    Array.map(
      Array.filter(figures, ([k]) => p[k] > s.limits[k]),
      ([k, name]) => `${p.part}'s ${name} at ${s.nodes} nodes (${us(p[k])} µs of ${us(s.limits[k])})`
    )))
const load = Array.join(Array.map(value.machine.load, (l) => `${Math.round(l)}`), " and ")
const node = Option.getOrThrowWith(
  Array.findFirst(hundred.parts, (p) => p.part === "a node"),
  () => new Error(`drag-times.json has no part "a node" at ${hundred.nodes} nodes`)
)

export default Example.make({
  id: "perf-drag-step",
  title: "Drag start and step times",
  types: ["xychart"],
  features: ["perf"],
  level: 2,
  source: {
    from: "own",
    cite:
      `bench/measure.ts --only drag with bench/probes/drag-algebra.ts (0.1.0-beta.0's bench/drag.ts is gone), on an ${value.machine.cpu} with bun ${
        String.split(value.machine.bun, " ")[0]
      }; the limits from bench/budgets.json drag, as bench/release.ts reads them`,
    command: "bun --conditions=@effect-diagram/source apps/docs/scripts/timings.ts",
    at: value.at
  },
  story:
    `How fast a drag answers on a chain of ${hundred.nodes} nodes, and of ${more.nodes} below: the first feedback after a press (start: the upper median of 9 presses, and the 95th percentile of 200), one pointer move (a step), a frame's 95th percentile and the worst frame, for a node (${node.states} state) and a line's end (one state per node). The line is each figure's limit. ${
      over.length === 0 ? "Every figure is within its limit." : `Over its limit: ${Array.join(over, "; ")}.`
    } Measured at load ${load} on a machine shared with other runs, which moves the worst frame, a single frame, most.`,
  format: "mermaid",
  text: chart(hundred),
  data: [data],
  also: [{ caption: `The same drags on a chain of ${more.nodes} nodes`, text: chart(more) }]
})
