import { text as drawText } from "../guides/getting-started/draw.ts"
import * as Example from "../src/Example.ts"
import { code } from "../src/files.ts"
import { edit, page } from "./code/genui-page-edit.ts"

// The drawing the character's edit adds, as the edit writes it.
const [op] = edit.ops
const block = op?.op === "add" ? op.value : undefined
const diagram = typeof block === "object" && block !== null && "diagram" in block ? block["diagram"] : undefined
const text = typeof diagram === "object" && diagram !== null && "text" in diagram &&
    typeof diagram["text"] === "string"
  ? diagram["text"]
  : undefined
if (text === undefined) throw new Error("genui-page-edit: the edit e1 on Getting started no longer adds a drawing")

export default Example.make({
  id: "genui-page-edit",
  title: "Edit the page as one Schema document",
  types: ["flowchart"],
  features: ["genui"],
  level: 3,
  source: {
    from: "own",
    cite:
      "the page document of Getting started (apps/docs/guides/getting-started.ts) and its character's edit e1 (apps/docs/tours/guides-getting-started.json)",
    at: "2026-12-06"
  },
  story:
    `The guide Getting started is one Schema document of ${page.blocks.length} blocks with ids. The character's edit is a JSON Patch of ${edit.ops.length} operation that adds this drawing after the one the guide draws from Mermaid text, to the reader's copy only: it is taken all or nothing (the policy, then the patch, a page that still decodes, and only diagrams the build checked), and undo applies the inverse patch. An edit outside the blocks, a block that does not decode, a diagram nobody checked or more than 20 operations is refused whole. The docs have no authors, so no edit goes to a draft.`,
  format: "mermaid",
  text,
  also: [{
    caption: "The drawing it follows on the guide as served (block draw-drawn), which the edit leaves alone",
    text: drawText
  }],
  code: code("genui-page-edit.ts")
})
