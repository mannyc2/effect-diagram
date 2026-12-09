import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as Example from "../src/Example.ts"
import { dataJson } from "../src/files.ts"
import { names } from "../src/types.ts"

const lines = dataJson(
  "src-lines.json",
  Schema.Struct({
    at: Schema.String,
    types: Schema.Array(Schema.Struct({ key: Schema.String, model: Schema.Finite, mermaid: Schema.Finite }))
  })
)
const corpus = dataJson(
  "corpus.json",
  Schema.Struct({ corpus: Schema.Array(Schema.Struct({ key: Schema.String, examples: Schema.Finite })) })
)

// Each type's lines (all its files) against how many examples Mermaid's documentation shows, both as a share of the
// largest; the six types drawn are the three with the most lines and the three with the most examples.
const rows = Array.map(lines.value.types, (t) => ({
  key: t.key,
  lines: t.model + t.mermaid,
  examples: Option.match(Array.findFirst(corpus.value.corpus, (c) => c.key === t.key), {
    onNone: () => 0,
    onSome: (c) => c.examples
  })
}))
const [maxLines, maxExamples] = [
  Number.ReducerMax.combineAll(Array.map(rows, (r) => r.lines)),
  Number.ReducerMax.combineAll(Array.map(rows, (r) => r.examples))
]
const byLines = [...rows].sort((a, b) => b.lines - a.lines).slice(0, 3)
const byExamples = Array.filter([...rows].sort((a, b) => b.examples - a.examples), (r) => !byLines.includes(r))
  .slice(0, 3)
const nameOf = (key: string): string => (names as Readonly<Record<string, string>>)[key] ?? key

export default Example.make({
  id: "quadrant-types-lines-examples",
  title: "Which types cost the most code for how much Mermaid documents them",
  types: ["quadrant"],
  features: ["mermaid"],
  level: 1,
  source: {
    from: "own",
    cite: "wc -l over src/types/<type>; the entries of test/corpus/<type>-docs.json",
    command: "bun apps/docs/scripts/facts.ts",
    at: lines.value.at
  },
  story:
    `Lines as a share of the largest type's ${maxLines}, examples as a share of the most documented type's ${maxExamples}. At 390 px two quadrants' names move to the foot of their tiles, out of the labels' way.`,
  format: "mermaid",
  data: [lines.data, corpus.data],
  text: Array.join([
    "quadrantChart",
    "title Lines of code against documented examples",
    "x-axis Fewer lines --> More lines",
    "y-axis Fewer examples --> More examples",
    "quadrant-1 Big, often shown",
    "quadrant-2 Small, often shown",
    "quadrant-3 Small, rarely shown",
    "quadrant-4 Big, rarely shown",
    ...Array.map(
      [...byLines, ...byExamples],
      (r) => `${nameOf(r.key)}: [${(r.lines / maxLines).toFixed(2)}, ${(r.examples / maxExamples).toFixed(2)}]`
    )
  ], "\n")
})
