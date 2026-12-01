/** shadcn's interactive pie, on an Effect UI page: a select picks the month and pins its slice, and pressing a slice sets the select. */
import { UiSchema } from "@effect/ui"
import { Html } from "@effect/ui/html"
import { Option, Schema } from "effect"
import { Board } from "effect-diagram/ui"
import { DONUT_PINNED, MONTHS, monthOf, sliceOf } from "../frameworks/figures.ts"

const PieChart = Board.create(DONUT_PINNED, { allow: [Board.pin], name: "PieInteractiveBoard" })

const Message = UiSchema.TaggedEnum({
  ChoseMonth: { month: Schema.String },
  PinnedSlice: { slice: Schema.Option(Schema.String) }
})

export const PieInteractive = Html.component({
  name: "PieInteractive",
  model: Schema.Struct({ month: Schema.String }),
  message: Message
}).make({
  init: () => ({ month: "January" }),
  update: {
    ChoseMonth: ($, { month }) => $.evolve({ month: () => month }),
    PinnedSlice: ($, { slice }) =>
      Option.match(slice, { onNone: () => $.model, onSome: (id) => $.evolve({ month: () => monthOf(id) }) })
  },
  view: (h, model) =>
    h.section(
      h.select
        .class("month")
        .attr("aria-label", "Month")
        .value(model.month)
        .on("change", ({ value }) => Message.ChoseMonth({ month: value }))
        .children(MONTHS.slices.map((slice) => h.option.key(slice.label).attr("value", slice.label).children(slice.label))),
      PieChart(h, {
        key: "months",
        props: { id: "months", state: MONTHS, pin: Option.some(sliceOf(model.month)) },
        onEmit: (event) => (event._tag === "ChangedPin" ? Message.PinnedSlice({ slice: event.pinned }) : undefined)
      })
    )
})
