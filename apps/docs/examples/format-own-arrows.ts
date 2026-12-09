import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Example from "../src/Example.ts"
import { code } from "../src/files.ts"
import { arrows, file } from "./code/format-own-arrows.ts"
import gate from "./flowchart-ready-gate.ts"

export default Example.make({
  id: "format-own-arrows",
  title: "A format of your own: a -> b",
  types: ["flowchart"],
  features: ["own-format"],
  level: 2,
  source: gate.source,
  story:
    "bun run ready's stages written one `a -> b` a line, under a first line that says `arrows`. A format is a value: `Grammar.make` gives its reader and its writer from one table of line patterns (`{from:Id} -> {to:Id}`, with ` : label`, and `a = label` to name a node), and `Mermaid.make(Flowchart, grammar)` pairs that with the type, named by the grammar's keyword. `Mermaid.read` takes it beside Mermaid's flowchart reader and picks by the first word: `flowchart TD` text still reads, `dot` reads as neither, and a line the table doesn't read fails Unreadable with a `syntax` problem at that line. The `.arrows` extension is the page's own table, since the library reads text, never a file's name. Drawn here: the model the arrows read, as JSON.",
  format: "json",
  text: Example.json(Result.getOrThrow(Schema.decodeResult(arrows.codec)(file))),
  data: [...(gate.data ?? [])],
  code: code("format-own-arrows.ts")
})
