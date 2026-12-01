/**
 * The Schemas of a card's size as a board measured it, apart from the rest of the board's (`BoardSchema.ts`), which
 * gives them under the same names, so a still's Message reads them with none of the others: a module that holds a
 * Schema costs every bundle that imports it, and a static board, Foldkit's when it was measured, weighed 1,477 bytes
 * less gzipped with these alone than with the board's.
 */
import { Schema } from "effect"

const Positive = /* @__PURE__ */ Schema.Finite.check(/* @__PURE__ */ Schema.isGreaterThan(0))

/**
 * The least size a card takes, as the board measured it: by mark id.
 *
 * @stability stable
 * @category schemas
 * @since 0.1.0
 */
export const Size = /* @__PURE__ */ Schema.Struct({ width: /* @__PURE__ */ Schema.optional(Positive), height: /* @__PURE__ */ Schema.optional(Positive) })
export type Size = typeof Size.Type

/**
 * Each card's measured size, by its mark's id.
 *
 * @stability stable
 * @category schemas
 * @since 0.1.0
 */
export const Sizes = /* @__PURE__ */ Schema.Record(Schema.String, Size)
export type Sizes = typeof Sizes.Type
