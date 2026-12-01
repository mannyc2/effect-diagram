/** shadcn's label-list pie, on an Effect UI page. */
import { Html } from "@effect/ui/html"
import { Schema } from "effect"
import { Board } from "effect-diagram/ui"
import { LABEL_LIST, VISITORS } from "../frameworks/figures.ts"

const PieChart = Board.create(LABEL_LIST, { allow: [Board.pin], name: "LabelListBoard" })

export const LabelList = Html.component({ name: "LabelList", model: Schema.Null, message: Schema.Never }).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) => h.section(PieChart(h, { key: "visitors", props: { id: "visitors", state: VISITORS } }))
})
