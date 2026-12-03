/**
 * Packet, part 3 of 4: the diagram type, the model Schema with the Schema-free `drawable` attached. Checks,
 * salvage, agents and the board import it; a page that only draws imports `draw.ts` instead.
 *
 * ```ts
 * import { Packet } from "effect-diagram/types/packet"
 * const model = { fields: [{ id: "src", label: "Source Port", bits: 16 }, { id: "dst", label: "Destination Port", bits: 16 }] }
 * const { scene } = yield* Diagram.draw(Packet)(model) // with Text.layerBuiltin, or your own TextMetrics
 * ```
 *
 * @since 1.0.0
 */
import * as Diagram from "../../Diagram.ts"
import { describe, drawable } from "./draw.ts"
import { Model } from "./model.ts"

export { Field, Model } from "./model.ts"
export type { Packet as Model_ } from "./model.ts"

export const Packet = /*#__PURE__*/ (() =>
  Diagram.make(Model, {
    ...drawable,
    describe,
    guide: {
      use: "The layout of a network or file header: its fields in order, each with its width in bits.",
      avoid: "Sizes without an order (use pie or treemap); a sequence of messages (use sequence).",
      example: {
        title: "UDP header",
        fields: [
          { id: "src", label: "Source Port", bits: 16 },
          { id: "dst", label: "Destination Port", bits: 16 },
          { id: "length", label: "Length", bits: 16 },
          { id: "checksum", label: "Checksum", bits: 16 }
        ]
      }
    }
  }))()
