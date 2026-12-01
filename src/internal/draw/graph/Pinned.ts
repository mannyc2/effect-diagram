/**
 * Pinned, a graph's algorithm: each node at the center the layout gives it, its lines straight between them, as
 * layout/Pinned.ts places them.
 */
import type * as Algorithm from "../../../draw/Algorithm.ts"
import type { Layout as LayoutSpec, Pinned as PinnedLayout } from "../../../model/Diagram.ts"
import { placementOf } from "../Arrange.ts"
import { commonOf } from "../../layout/Layout.ts"
import { placed } from "../../layout/Pinned.ts"
import { withSizes } from "../../layout/Placed.ts"

/** The pinned layout as the diagram's data says it: its own where it names one, else one with no pins and the options every layout shares. */
const specOf = (layout: LayoutSpec | undefined): PinnedLayout => (layout?.type === "pinned" ? layout : { type: "pinned", at: {}, ...commonOf(layout) })

/** Pinned as an algorithm: each node at its pin, at its size or the least the drawing gives. */
export const algorithm: Algorithm.Graph = {
  family: "graph",
  name: "pinned",
  place: (checked, placing) => placementOf(placed(checked, withSizes(specOf(checked.diagram.layout), placing.sizes), placing.lines))
}
