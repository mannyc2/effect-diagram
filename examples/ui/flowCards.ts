/** React Flow's custom node, on an Effect UI page: each node is drawn with the page's own card in its measured box. */
import { Html } from "@effect/ui/html"
import { Schema } from "effect"
import { Board } from "effect-diagram/ui"
import type { Flowchart } from "effect-diagram/types"
import { FLOW, LABEL_FLOW, nodeOf } from "../frameworks/figures.ts"

const LabelFlow = Board.create(FLOW, { allow: [Board.pin], name: "FlowCardsBoard" })

const step: Board.Card<Flowchart.Model> = (mark, flow, look, h) => {
  const node = nodeOf(flow, mark.id)
  if (node === undefined) return undefined
  return h.div
    .class(look.isPinned ? "step pinned" : "step")
    .children(h.p(node.label), ...(node.note === undefined ? [] : [h.small(node.note)]))
}

export const FlowCards = Html.component({ name: "FlowCards", model: Schema.Null, message: Schema.Never }).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) => h.section(LabelFlow(h, { key: "label-flow", props: { id: "label-flow", state: LABEL_FLOW, card: step as Board.Card<unknown> } }))
})
