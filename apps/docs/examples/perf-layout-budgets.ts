import * as Schema from "effect/Schema"
import * as Example from "../src/Example.ts"
import { code, dataJson } from "../src/files.ts"

const Graph = Schema.Struct({
  nodes: Schema.Array(
    Schema.Struct({ id: Schema.String, label: Schema.String, group: Schema.optionalKey(Schema.String) })
  ),
  edges: Schema.Array(
    Schema.Struct({ from: Schema.String, to: Schema.String, label: Schema.optionalKey(Schema.String) })
  ),
  groups: Schema.optionalKey(Schema.Array(Schema.Struct({ id: Schema.String, label: Schema.String })))
})
const gate = dataJson(
  "layout-budgets.json",
  Schema.Struct({
    at: Schema.String,
    fixture: Schema.Struct({ file: Schema.String, sha256: Schema.String, from: Schema.String }),
    ratio: Schema.Finite,
    rows: Schema.Array(
      Schema.Struct({ nodes: Schema.Finite, runs: Schema.Finite, quietMs: Schema.Finite, graph: Graph })
    )
  })
)
const bench = dataJson(
  "layout-ms.json",
  Schema.Struct({ machine: Schema.Struct({ cpu: Schema.String }), at: Schema.String })
)
const [small] = gate.value.rows
if (small === undefined) throw new Error("layout-budgets.json has no graphs")

// The smallest graph the gate lays out, as a flowchart: its groups with their members, its nodes, its edges.
const members = (group: string) => small.graph.nodes.filter((n) => n.group === group).map((n) => `    ${n.id}`)
const text = [
  "flowchart TB",
  ...(small.graph.groups ?? []).flatMap((g) => [`  subgraph ${g.id} ["${g.label}"]`, ...members(g.id), "  end"]),
  ...small.graph.nodes.map((n) => `  ${n.id}["${n.label}"]`),
  ...small.graph.edges.map((e) => `  ${e.from} -->${e.label === undefined ? "" : `|${e.label}|`} ${e.to}`)
].join("\n")

const sizes = gate.value.rows.map((r) => r.nodes)
const limits = gate.value.rows.map((r) => `${Math.round(r.quietMs * gate.value.ratio * 1000) / 1000} ms`)

export default Example.make({
  id: "perf-layout-budgets",
  title: "Layout at 20, 50 and 200 nodes, live",
  types: ["flowchart"],
  features: ["perf"],
  level: 2,
  source: {
    from: "own",
    cite:
      `${gate.value.fixture.file} (${gate.value.fixture.from}) and bench/budgets.json time; the bench's medians from layout-ms.json, measured on an ${bench.value.machine.cpu} at ${bench.value.at}`,
    command: "bun --conditions=@effect-diagram/source apps/docs/scripts/timings.ts",
    at: gate.value.at
  },
  story: `The smallest of the three graphs the time gate lays out (${
    sizes.join(", ").replace(/, (\d+)$/, " and $1")
  } nodes, made once with seed 7). Time it in this browser: each size is laid out on fresh copies, ${
    gate.value.rows.map((r) => r.runs).join(", ").replace(/, (\d+)$/, " and $1")
  } times, with the code below, and each median is set beside the most the gate allows (${
    limits.join(", ").replace(/, ([^,]+)$/, " and $1")
  }, twice each size's quiet figure) and the bench's own figure. At 390 px it takes the rail form, its lines on lanes left of the stops, clear of their words.`,
  format: "mermaid",
  text,
  data: [gate.data, bench.data],
  code: code("perf-layout-budgets.ts"),
  island: "Timing"
})
