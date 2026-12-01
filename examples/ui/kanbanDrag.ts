/** Kibo UI's kanban, on an Effect UI page: Space/arrows/Enter or pointer drags a card and emits the new state. */
import { UiSchema } from "@effect/ui"
import { Html } from "@effect/ui/html"
import { Schema } from "effect"
import { Board } from "effect-diagram/ui"
import type { Kanban } from "effect-diagram/types"
import { columnsOf, DRAG, KANBAN, WORK } from "../frameworks/figures.ts"

const Work = Board.create(KANBAN, { allow: [Board.pin, DRAG], name: "KanbanDragBoard" })

const Message = UiSchema.TaggedEnum({ DroppedWork: { work: Schema.Any } })

export const KanbanDrag = Html.component({
  name: "KanbanDrag",
  model: Schema.Struct({ work: Schema.Any }),
  message: Message
}).make({
  init: () => ({ work: WORK }),
  update: {
    DroppedWork: ($, { work }) => $.evolve({ work: () => work })
  },
  view: (h, model) =>
    h.section(
      Work(h, {
        key: "work",
        props: { id: "work", state: model.work as Kanban.Model },
        onEmit: (event) => (event._tag === "Dropped" ? Message.DroppedWork({ work: event.state }) : undefined)
      }),
      h.output.class("state").children(columnsOf(model.work as Kanban.Model))
    )
})
