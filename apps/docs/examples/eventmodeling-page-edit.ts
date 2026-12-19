import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Result from "effect/Result"
import * as Example from "../src/Example.ts"
import tour from "../tours/guides-getting-started.json" with { type: "json" }
import { edit, page, undo, yours } from "./code/genui-page-edit.ts"

// The edit on Getting started as the character runs it (src/character/Commands.ts): a tour the reader presses reaches its
// edit step, the page lands the edit on the reader's copy through Document.apply (refused whole, or applied), the
// character draws the drawing it added, and undo applies the inverse patch. Its facts come from the edit itself.
if (Result.isFailure(yours)) {
  throw new Error(`eventmodeling-page-edit: the edit on Getting started no longer applies: ${yours.failure}`)
}
const played = Option.getOrUndefined(
  Array.findFirst(tour.tours, (t) => Array.some<{ readonly _tag: string }>(t.steps, Predicate.isTagged("edit")))
)
const [op] = edit.ops
const [back] = undo.ops
if (played === undefined || op === undefined || back === undefined) {
  throw new Error("eventmodeling-page-edit: no edit to model")
}
const added = Option.match(
  Array.findFirst(yours.success.blocks, (b) => !Array.some(page.blocks, (p) => p.id === b.id)),
  { onNone: () => "", onSome: (b) => b.id }
)

const frames = [
  ["01", "ui", "Page.Tours", `asked "${played.words[0]}"`],
  ["02", "command", "Tour.Play", `tour: ${played.id}`],
  ["03", "processor", "Tour.EditStep", "edit: e1"],
  ["04", "command", "Copy.Land", `${op.op} ${op.path}`],
  ["05", "event", "Copy.Landed", `${edit.ops.length} op, checked`],
  ["06", "readmodel", "Copy.Blocks", `${yours.success.blocks.length} blocks`],
  ["07", "ui", "Page.Drawn", `${added} drawn`],
  ["08", "command", "Copy.Undo", `${back.op} ${back.path}`],
  ["09", "event", "Copy.Undone", "inverse patch"],
  ["10", "readmodel", "Copy.Blocks", `${page.blocks.length} blocks`]
] as const

export default Example.make({
  id: "eventmodeling-page-edit",
  title: "A page edit, command to read model",
  types: ["eventmodeling"],
  features: ["genui"],
  level: 2,
  source: {
    from: "own",
    cite:
      "the docs' edit flow as the character on Getting started runs it (apps/docs/src/character/Commands.ts, Document.ts) on its edit e1 (apps/docs/tours/guides-getting-started.json)",
    at: "2026-12-06"
  },
  story:
    `The edit on Getting started, from the reader's question to the copy it changes. The reader presses the tour "${played.title}"; its edit step asks the page to land a JSON Patch, which Document.apply takes whole (the policy, the patch, a page that still decodes, only diagrams the build checked) or refuses whole; the reader's copy grows from ${page.blocks.length} blocks to ${yours.success.blocks.length} and the character draws the new one. Undo is the inverse patch. The docs have no authors, so nothing is saved as a draft: the copy is the reader's, for as long as the page is open.`,
  format: "json",
  text: Example.json({
    title: "The edit on Getting started, on the reader's copy",
    frames: Array.map(frames, ([id, kind, entity, data]) => ({ id, kind, entity, data }))
  })
})
