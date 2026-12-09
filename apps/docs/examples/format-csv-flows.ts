import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as String from "effect/String"
import * as Example from "../src/Example.ts"
import { code } from "../src/files.ts"
import energy from "./sankey-us-energy-flow.ts"

const file = Option.getOrThrowWith(
  Array.findFirst(energy.data ?? [], (d) => String.endsWith(d.file, ".csv")),
  () => new Error("sankey-us-energy-flow carries no CSV file")
)
/** LLNL's flows as the file has them: `source,target,value`, then a row per flow. */
export const flows = file.text
/** Mermaid's sankey text: the same rows under its keyword, without the header row. */
export const text = Array.join(["sankey-beta", ...String.split(String.trim(flows), "\n").slice(1)], "\n")

export default Example.make({
  id: "format-csv-flows",
  title: "A CSV of flows as a Sankey",
  types: ["sankey"],
  features: ["csv"],
  level: 2,
  source: energy.source,
  story:
    "LLNL's US energy flows for 2024, as sankey-us-energy-flow draws them but without its colours, from the CSV file itself: Data.csv maps its source,target,value rows to the Sankey's nodes and links. Mermaid's own sankey text is the same rows under a sankey-beta line, and the file and the text read to the same model.",
  format: "mermaid",
  // As in sankey-us-energy-flow, the sectors' labels find no spot clear of the bands: the overlap the library reports.
  problems: ["overlap"],
  text,
  data: [file],
  code: code("format-csv-flows.ts")
})
