import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Example from "../src/Example.ts"
import { dataJson } from "../src/files.ts"

const { data, value } = dataJson(
  "layout-ms.json",
  Schema.Struct({
    at: Schema.String,
    machine: Schema.Struct({ cpu: Schema.String, bun: Schema.String }),
    ratio: Schema.Finite,
    rows: Schema.Array(Schema.Struct({ nodes: Schema.Finite, medianMs: Schema.Finite, quietMs: Schema.Finite }))
  })
)

// The time gate's rule (bench/budgets.json `time`): a size passes when its median is at most `ratio` times its quiet
// figure, so the line is that limit; the bars are the medians bench/measure.ts took on fresh graphs.
const limit = (quiet: number) => Number.round(quiet * value.ratio, 3)
const share = (r: (typeof value.rows)[number]) => Math.round((100 * r.medianMs) / limit(r.quietMs))
const bun = String.split(value.machine.bun, " ")[0]

export default Example.make({
  id: "xychart-layout-ms",
  title: "Layout time at 20, 50 and 200 nodes",
  types: ["xychart"],
  features: ["mermaid", "perf"],
  level: 1,
  source: {
    from: "own",
    cite:
      `bench/measure.ts --only layout (the layered engine on fresh graphs), on ${value.machine.cpu} with bun ${bun}; bench/budgets.json time (quiet figures, ratio ${value.ratio})`,
    command: "bun --conditions=@effect-diagram/source apps/docs/scripts/charts.ts",
    at: value.at
  },
  story:
    `The layered engine's median time to lay out a fresh graph, against the most the time gate allows (${value.ratio} times each size's quiet figure): ${
      Array.join(Array.map(value.rows, (r) => `${r.medianMs} ms of ${limit(r.quietMs)} at ${r.nodes} nodes`), ", ")
    }, so each size uses ${
      String.replace(Array.join(Array.map(value.rows, (r) => `${share(r)}`), ", "), /, ([^,]+)$/, " and $1")
    }% of its limit. Measured on the ${value.machine.cpu} that ran the script; a slower machine moves the bars, not the line.`,
  format: "mermaid",
  data: [data],
  text: Array.join([
    "---",
    "config:",
    "  xyChart:",
    "    showDataLabel: true",
    "---",
    "xychart",
    "  title \"Layout time, ms (median of fresh graphs)\"",
    `  x-axis [${Array.join(Array.map(value.rows, (r) => `"${r.nodes} nodes"`), ", ")}]`,
    "  y-axis \"ms\"",
    `  bar "measured" [${Array.join(Array.map(value.rows, (r) => `${r.medianMs}`), ", ")}]`,
    `  line "limit" [${Array.join(Array.map(value.rows, (r) => `${limit(r.quietMs)}`), ", ")}]`
  ], "\n")
})
