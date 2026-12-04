import * as Schema from "effect/Schema"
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
const limit = (quiet: number) => Math.round(quiet * value.ratio * 1000) / 1000
const share = (r: (typeof value.rows)[number]) => Math.round((100 * r.medianMs) / limit(r.quietMs))
const bun = value.machine.bun.split(" ")[0]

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
      value.rows.map((r) => `${r.medianMs} ms of ${limit(r.quietMs)} at ${r.nodes} nodes`).join(", ")
    }, so each size uses ${
      value.rows.map(share).join(", ").replace(/, ([^,]+)$/, " and $1")
    }% of its limit. Measured on the ${value.machine.cpu} that ran the script; a slower machine moves the bars, not the line.`,
  format: "mermaid",
  data: [data],
  text: [
    "---",
    "config:",
    "  xyChart:",
    "    showDataLabel: true",
    "---",
    "xychart",
    "  title \"Layout time, ms (median of fresh graphs)\"",
    `  x-axis [${value.rows.map((r) => `"${r.nodes} nodes"`).join(", ")}]`,
    "  y-axis \"ms\"",
    `  bar "measured" [${value.rows.map((r) => r.medianMs).join(", ")}]`,
    `  line "limit" [${value.rows.map((r) => limit(r.quietMs)).join(", ")}]`
  ].join("\n")
})
