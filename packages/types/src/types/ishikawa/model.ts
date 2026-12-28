/**
 * Ishikawa, part 1 of 4: the model Schema. An effect, and its causes as a flat list, each naming the cause it
 * explains; a cause with no parent is a category, a bone on the spine. Every cause is a part with an id, selectors,
 * patches and drags; causes keep their order in the list.
 *
 * @since 1.0.0
 */
import * as M from "@effect-diagram/core/kit/Model"
import * as Part from "@effect-diagram/doc/Part"
import type * as Schema from "effect/Schema"

export const Cause =
  /*#__PURE__*/ (() => M.group("causes", "IshikawaCause", "A cause of its parent; with no parent, a category"))()

const _Model = /*#__PURE__*/ (() =>
  M.model({
    /** What the causes lead to, at the fish's head. */
    effect: M.str,
    causes: Part.collection(Cause, { role: "node", label: "label", order: true })
  }, { identifier: "Ishikawa", title: "Ishikawa" }).check(Part.acyclic("causes", "parent")))()

export interface Ishikawa extends M.Of<typeof _Model> {}
export type Cause = typeof Cause.Type
export const Model: Schema.Codec<Ishikawa, unknown> = _Model
