import * as Array from "effect/Array"
import * as Schema from "effect/Schema"
import * as Example from "../src/Example.ts"
import { code, dataJson } from "../src/files.ts"

const { data, value } = dataJson(
  "src-lines.json",
  Schema.Struct({
    at: Schema.String,
    areas: Schema.Array(Schema.Struct({ area: Schema.String, lines: Schema.Finite }))
  })
)

/** The folders of packages/effect-diagram/src by lines, largest first: one dataset for all three drawings. */
export const areas = [...value.areas].sort((a, b) => b.lines - a.lines)

export const bars = Array.join([
  "xychart",
  "title \"Lines of source, by folder\"",
  `x-axis [${Array.join(Array.map(areas, (a) => `"${a.area}"`), ", ")}]`,
  "y-axis \"lines\"",
  `bar [${Array.join(Array.map(areas, (a) => String(a.lines)), ", ")}]`
], "\n")

export default Example.make({
  id: "morph-bars-pie-donut",
  title: "One dataset as bars, a pie, then a donut",
  types: ["xychart", "pie"],
  features: ["morph", "motion"],
  level: 2,
  source: {
    from: "own",
    cite: "wc -l over packages/effect-diagram/src, by folder",
    command: "bun apps/docs/scripts/facts.ts",
    at: value.at
  },
  story:
    "The library's source by folder, drawn as bars, then as a pie and a donut: each bar and its slice carry the folder as their key, so the motion pairs them and every bar becomes its own slice.",
  format: "mermaid",
  text: bars,
  data: [data],
  code: code("morph-bars-pie-donut.ts")
})
