/**
 * Info, part 1 of 4: the model Schema. Mermaid's way of asking which version drew a page: a title, a description, and
 * whether the text asked for the version with `showInfo`.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/info/model.ts), Copyright (c) 2026 kepano, MIT License; the
 * licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 1.0.0
 */
import * as Schema from "effect/Schema"
import * as Diagram from "../../Diagram.ts"

export const Model = /*#__PURE__*/ (() =>
  Schema.Struct({
    ...Diagram.fields,
    showInfo: Schema.optionalKey(Schema.Boolean.annotate({ description: "Whether the text asked for the version" }))
  }).annotate({ identifier: "Info", title: "Info" }))()

export type Info = typeof Model.Type
