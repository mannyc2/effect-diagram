import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as Example from "../src/Example.ts"
import { code, dataJson } from "../src/files.ts"

const { data, value } = dataJson(
  "playground-readers.json",
  Schema.Struct({
    at: Schema.String,
    site: Schema.String,
    command: Schema.String,
    first: Schema.Finite,
    playground: Schema.Finite,
    reading: Schema.Finite,
    all: Schema.Finite,
    types: Schema.Array(Schema.Struct({ type: Schema.String, gzipped: Schema.Finite }))
  })
)

/** Bytes as the drawing writes them: kilobytes, one decimal. */
const b = (bytes: number) => `${bytes.toLocaleString("en-US")} B`
const kb = (bytes: number): string => `${(bytes / 1000).toFixed(1)} KB`
const sequence = Array.findFirst(value.types, (t) => t.type === "sequence")
if (Option.isNone(sequence)) throw new Error("playground-readers.json weighs no sequence reader")
const bySize = [...value.types].sort((a, b) => a.gzipped - b.gzipped)
const least = bySize[0]
const most = bySize.at(-1)
if (least === undefined || most === undefined) throw new Error("playground-readers.json weighs no reader")

export default Example.make({
  id: "format-lazy-grammars",
  title: "Load only the grammar a text needs",
  types: ["sequence"],
  features: ["mermaid", "perf"],
  level: 2,
  source: {
    from: "own",
    cite:
      `this site's playground at ${value.site}: its chunks bundled as the docs build bundles them, each weighed gzipped at level 6`,
    command: value.command,
    at: value.at
  },
  story:
    `The playground loads a type's reader when a text first names it. The first word after any front matter names the type before anything loads, so a text that starts sequenceDiagram fetches the reading (${
      b(value.reading)
    } gzipped) and sequence's reader (${b(sequence.value.gzipped)}), where every reader at once would be ${
      b(value.all)
    }. Mermaid.read reads with the readers at hand: a text whose reader is not loaded fails as a typed DiagramError (Unreadable, "no reader here takes" its word), and a chunk that fails to load leaves the drawing empty and says so.`,
  format: "mermaid",
  text: Array.join([
    "sequenceDiagram",
    "  actor reader as Reader",
    "  participant page as /play",
    "  participant assets as /assets",
    "  reader->>page: opens the page",
    `  assets-->>page: its HTML, the stylesheet and play.js, ${kb(value.first)}`,
    "  reader->>page: first use: focuses the text",
    `  assets-->>page: the playground's own code, ${kb(value.playground)}`,
    "  reader->>page: types sequenceDiagram",
    "  Note over page: the first word names sequence",
    "  page->>assets: the reading and sequence's reader",
    "  alt they load",
    `    assets-->>page: ${kb(value.reading)} and ${kb(sequence.value.gzipped)}`,
    "    page-->>reader: the drawing and its problems",
    "  else a chunk fails to load",
    "    page-->>reader: Nothing drawn: its reader did not load.",
    "  end",
    `  Note over page,assets: one reader is ${kb(least.gzipped)} (${least.type}) to ${
      kb(most.gzipped)
    } (${most.type}), all ${value.types.length} are ${kb(value.all)}`
  ], "\n"),
  data: [data],
  code: code("format-lazy-grammars.ts")
})
