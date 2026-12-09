import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Example from "../src/Example.ts"
import { code, read } from "../src/files.ts"

// The corpus's first pie: Mermaid's own documentation example.
const [first] = Result.getOrThrow(
  Schema.decodeResult(Schema.fromJsonString(Schema.Array(Schema.String)))(
    read("../../packages/effect-diagram/test/corpus/pie-docs.json")
  )
)
if (first === undefined) throw new Error("the corpus has no pie")

export default Example.make({
  id: "effect-render-repo",
  title: "Render every diagram in a repo from an Effect program",
  types: ["pie"],
  features: ["effect", "png", "cli"],
  level: 2,
  source: {
    from: "docs",
    cite:
      "Mermaid's documentation examples, as the repository's corpus keeps them (packages/effect-diagram/test/corpus/*-docs.json); docs/*.md, the catalog's source, is gone at rewrite",
    licence: "MIT (packages/effect-diagram/test/corpus/LICENSE-mermaid)",
    at: "e4acdd59"
  },
  story:
    "An Effect program renders every diagram the repository keeps: the 33 files of its Mermaid corpus, Mermaid's own documentation examples by type. FileSystem and Path come from @effect/platform-bun; each text is read, drawn at 960 px and written as a PNG, as effect-diagram draw --png does for one file, and a text that fails becomes a typed failure in the list instead of stopping the rest. Over all 33 files that is 522 texts and 522 PNGs, none failing; the test runs it on two. Drawn here: the corpus's first pie.",
  format: "mermaid",
  text: String.trimEnd(first),
  code: code("effect-render-repo.ts")
})
