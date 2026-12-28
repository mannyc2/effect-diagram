/**
 * Info, part 3 of 4: the diagram type, the model Schema with the Schema-free `drawable` attached.
 *
 * ```ts
 * import { Info } from "effect-diagram/types/info"
 * const { scene } = yield* Diagram.draw(Info, { showInfo: true }) // with Text.layerBuiltin, or your own TextMetrics
 * ```
 *
 * @since 1.0.0
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import { drawable } from "./draw.ts"
import { Model } from "./model.ts"

export { VERSION } from "./draw.ts"
export * from "./model.ts"

/** The model `Info` draws. */
export type Info = typeof Model.Type

export const Info = /*#__PURE__*/ Diagram.define(Model, drawable, {
  guide: {
    use: "Showing which version of the library draws a page.",
    avoid: "Anything with content to show: every other type.",
    example: { title: "About this page", showInfo: true }
  }
})
