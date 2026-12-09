// The page as one Schema document: blocks with ids, which a JSON Patch edits. The character on Getting started adds
// a drawing to the reader's copy of the page (tours/guides-getting-started.json, edit e1). `Document.apply` takes an
// edit all or nothing: it decodes under the policy (add, remove and replace, every path under /blocks, at most 20
// operations), the patch applies, the page still decodes, and every diagram on it is one the build checked. The page
// served is a value no edit touches: the reader's copy is a new one, and undo is the inverse patch.
import * as Array from "effect/Array"
import * as JsonPatch from "effect/JsonPatch"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import { guide } from "../../guides/getting-started.ts"
import * as Document from "../../src/character/Document.ts"
import { prepare } from "../../src/draw.ts"
import { read } from "../../src/files.ts"
import * as Page from "../../src/Page.ts"
import { isKey } from "../../src/types.ts"
import tour from "../../tours/guides-getting-started.json" with { type: "json" }

/** Getting started as its page document, as the build makes it. */
export const page = guide.page(read)

/** The character's edit: a drawing after the one the guide draws from Mermaid text. */
export const edit = Result.getOrThrow(Schema.decodeUnknownResult(Document.Edit)(tour.edits.e1))

/** A diagram block that reads, and that salvage and the checks leave without an error. */
const checksClean = (b: Page.Block): boolean => {
  if (b._tag !== "diagram" && b._tag !== "example") return false
  const type = b.diagram.type !== undefined && isKey(b.diagram.type) ? b.diagram.type : undefined
  return Array.every(prepare(b.diagram.format, b.diagram.text, type).found, (p) => p.severity !== "error")
}

/** What the build checked: the page's own diagrams, and each diagram the edit adds that checks clean. */
const own = Array.flatMapNullishOr(page.blocks, Document.sourceKey)
const added = Array.filter(
  Result.getOrThrow(
    Schema.decodeUnknownResult(Page.Page)(
      JsonPatch.apply(edit.ops as JsonPatch.JsonPatch, page as unknown as Schema.Json)
    )
  ).blocks,
  (b) => !own.includes(Document.sourceKey(b) ?? "") && checksClean(b)
)
export const checked: ReadonlySet<string> = new Set([
  ...own,
  ...Array.flatMapNullishOr(added, Document.sourceKey)
])

/** The reader's copy after the edit, and after its undo. */
export const yours = Document.apply(page, edit, checked)
export const undo = Document.inverse(page, edit)

const drawing = (id: string, text: string) => ({ _tag: "diagram", id, diagram: { format: "mermaid", text } })

/** Edits the page refuses, each whole. */
export const refused = {
  outside: Document.apply(
    page,
    { words: "Renamed the page.", ops: [{ op: "replace", path: "/title", value: "x" }] },
    checked
  ),
  broken: Document.apply(page, {
    words: "Added a block.",
    ops: [{ op: "add", path: "/blocks/0", value: { _tag: "x" } }]
  }, checked),
  unchecked: Document.apply(
    page,
    {
      words: "Added a drawing.",
      ops: [{ op: "add", path: "/blocks/9", value: drawing("mine", "flowchart LR\n  a --> b") }]
    },
    checked
  ),
  long: Document.apply(
    page,
    {
      words: "Removed 21 blocks.",
      ops: Array.makeBy(21, () => ({ op: "remove" as const, path: "/blocks/0" }))
    },
    checked
  )
}
