/** shadcn's donut with text in the hole, on an Effect UI page. */
import { Html } from "@effect/ui/html"
import { Schema } from "effect"
import { Board } from "effect-diagram/ui"
import { DONUT_TEXT, VISITORS } from "../frameworks/figures.ts"

const PieChart = Board.create(DONUT_TEXT, { allow: [Board.pin], name: "DonutTextBoard" })

export const DonutText = Html.component({ name: "DonutText", model: Schema.Null, message: Schema.Never }).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) => h.section(PieChart(h, { key: "visitors", props: { id: "visitors", state: VISITORS } }))
})
