import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Schema from "effect/Schema"
import * as Example from "../src/Example.ts"
import { dataJson } from "../src/files.ts"

const { data, value } = dataJson(
  "src-lines.json",
  Schema.Struct({
    at: Schema.String,
    areas: Schema.Array(Schema.Struct({ area: Schema.String, files: Schema.Finite, lines: Schema.Finite }))
  })
)

// The folders of packages/effect-diagram/src by lines, largest first (the data morph-bars-pie-donut plays). The look
// gives the types their accent and mutes the rest, so the one slice the story is about is the one that stands out.
const areas = [...value.areas].sort((a, b) => b.lines - a.lines)
const [types] = areas
if (types === undefined || types.area !== "types") throw new Error("the types are no longer the largest folder")
const total = Number.sumAll(Array.map(areas, (a) => a.lines))

export default Example.make({
  id: "pie-src-by-area",
  title: "Where the library's lines are",
  types: ["pie"],
  features: ["mermaid", "look"],
  level: 1,
  source: {
    from: "own",
    cite: "wc -l over packages/effect-diagram/src, by folder",
    command: "bun apps/docs/scripts/facts.ts",
    at: value.at
  },
  story: `${total.toLocaleString("en-US")} lines of source by folder: the ${types.files} files of the 33 types hold ${
    Math.round((types.lines / total) * 100)
  }% of them. A look rule in the front matter gives that slice the accent and mutes every other, so the share the story is about is the one that stands out; each share is written on its slice where it fits, and the legend keeps the names and the lines.`,
  format: "mermaid",
  data: [data],
  text: Array.join([
    "---",
    "look:",
    "  rules:",
    "    - when: { collection: slices }",
    "      set: { fill: muted }",
    "    - when: { collection: slices, ids: [types] }",
    "      set: { fill: accent }",
    "---",
    "pie showData",
    "  title Lines of source, by folder",
    ...Array.map(areas, (a) => `  "${a.area}" : ${a.lines}`)
  ], "\n")
})
