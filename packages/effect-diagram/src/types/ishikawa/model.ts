/**
 * Ishikawa, part 1 of 4: the model Schema. An effect, and its causes as a flat list, each naming the cause it
 * explains; a cause with no parent is a category, a bone on the spine. Every cause is a part with an id, selectors,
 * patches and drags; causes keep their order in the list.
 *
 * @since 1.0.0
 */
import * as Schema from "effect/Schema"
import * as Diagram from "../../Diagram.ts"
import * as Part from "../../Part.ts"

export const Cause = /*#__PURE__*/ (() =>
  Schema.Struct({
    id: Part.Id,
    label: Schema.optionalKey(Schema.String),
    parent: Schema.optionalKey(Part.ref("causes", { parent: true }))
  }).annotate({ identifier: "IshikawaCause", description: "A cause of its parent; with no parent, a category" }))()

export const Model = /*#__PURE__*/ (() =>
  Schema.Struct({
    ...Diagram.fields,
    /** What the causes lead to, at the fish's head. */
    effect: Schema.optionalKey(Schema.String),
    causes: Part.collection(Cause, { role: "node", label: "label" })
  }).check(Part.acyclic("causes", "parent")).annotate({ identifier: "Ishikawa", title: "Ishikawa" }))()

export type Ishikawa = typeof Model.Type
