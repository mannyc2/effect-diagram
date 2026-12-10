/**
 * Info, part 1 of 4: the model Schema. Mermaid's way of asking which version drew a page: a title, a description, and
 * whether the text asked for the version with `showInfo`.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/info/model.ts), Copyright (c) 2026 kepano, MIT License; the
 * licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 1.0.0
 */
import * as M from "@effect-diagram/core/kit/Model"
import type * as Schema from "effect/Schema"

const _Model =
  /*#__PURE__*/ (() =>
    M.model({ showInfo: M.optBool("Whether the text asked for the version") }, { identifier: "Info", title: "Info" }))()

export interface Info extends M.Of<typeof _Model> {}
export const Model: Schema.Codec<Info, unknown> = _Model
