/**
 * A type page's room: a slider sets the width of a box, and the type's one-liner drawn inside it as a `Figure`
 * re-forms (animating between forms) as the box narrows past each form's edge. The figure draws in the browser
 * with the bundled tables, as the server drew it, so hydration adopts the server's drawing.
 */
import type * as Diagram from "effect-diagram/Diagram"
import { Figure } from "effect-diagram/ui"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import { UiSchema } from "effect/ui"
import type { Renderer } from "effect/ui"
import { Html, HtmlHydrate, HtmlServer } from "effect/ui/html"

const RoomMessage = UiSchema.TaggedEnum({ SlidWidth: { width: Schema.Finite } })

const Props = Schema.Struct({ model: Schema.Unknown, width: Schema.Finite, label: Schema.String })
type Props = typeof Props.Type

const rooms = new WeakMap<Diagram.Any, ReturnType<typeof make>>()

const make = (diagram: Diagram.Any) =>
  Html.component({
    name: "Room",
    props: Props,
    model: Schema.Struct({ width: Schema.Finite }),
    message: RoomMessage
  }).make({
    init: ($) => ({ width: $.props.width }),
    update: { SlidWidth: ($, { width }) => $.evolve({ width }) },
    view: (h, { width }) =>
      h.div.attrs({ class: "room" }).children(
        h.label.attrs({ class: "room-control" }).children(
          h.span(h.props.label),
          h.input.attrs({ type: "range", min: "320", max: "1440", step: "10" }).value(String(width))
            .on("input", ({ value }) => RoomMessage.SlidWidth({ width: Number(value) })),
          h.output(`${width} px`)
        ),
        h.div.attrs({ class: "room-frame" }).children(
          h.div.attrs({ class: "room-box", style: `width:${width}px` }).children(
            Figure(h, diagram, h.props.model, { scheme: "auto" })
          )
        )
      )
  })

/** The room component for a type, one per type so each keeps its own figure cache. */
export const roomFor = (diagram: Diagram.Any) => {
  const known = rooms.get(diagram)
  if (known !== undefined) return known
  const room = make(diagram)
  rooms.set(diagram, room)
  return room
}

export const render = (key: string, diagram: Diagram.Any, props: Props) =>
  HtmlServer.renderToHtml(roomFor(diagram), props, { budget: 0, key, includeProps: true, static: true })

export const hydrate = (diagram: Diagram.Any) => (container: Element, state: Renderer.State): void => {
  const room = roomFor(diagram)
  Layer.launch(HtmlHydrate.hydrate(room, HtmlHydrate.decodeProps(room, state), container, state)).pipe(Effect.runFork)
}
