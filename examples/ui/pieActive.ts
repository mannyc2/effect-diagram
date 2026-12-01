/** shadcn's active-sector donut, on an Effect UI page. */
import { Html } from "@effect/ui/html"
import { Schema } from "effect"
import { Board } from "effect-diagram/ui"
import { DONUT_ACTIVE, VISITORS } from "../frameworks/figures.ts"

const PieChart = Board.create(DONUT_ACTIVE, { allow: [Board.pin], name: "DonutActiveBoard" })

export const DonutActive = Html.component({ name: "DonutActive", model: Schema.Null, message: Schema.Never }).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) => h.section(PieChart(h, { key: "visitors", props: { id: "visitors", state: VISITORS } }))
})
