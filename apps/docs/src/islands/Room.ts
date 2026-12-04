/**
 * A type page's room: a slider sets the width of a box, and the type's one-liner inside it re-forms as the box
 * narrows past each form's edge. The forms are drawn at build time and shipped as SVG under container queries
 * (`Responsive`, views.ts's `room`), so the page carries no drawing code: the island is the slider alone, and it
 * sizes the box it sits beside with a style rule of its own (`#room-box`). It starts when a reader first touches the
 * slider (islands/load.ts); a width slid to before it was live is kept, and the box takes it once it is.
 */
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { UiSchema } from "effect/ui"
import type { Renderer } from "effect/ui"
import { Html, HtmlHydrate, HtmlServer } from "effect/ui/html"

const RoomMessage = UiSchema.TaggedEnum({ SlidWidth: { width: Schema.Finite } })

const Props = Schema.Struct({ width: Schema.Finite, label: Schema.String })
type Props = typeof Props.Type

/** The id of the box the room sizes: views.ts's `room` gives it. */
export const box = "room-box"

export const Room = Html.component({
  name: "Room",
  props: Props,
  model: Schema.Struct({ width: Schema.Finite }),
  message: RoomMessage
}).make({
  init: ($) => ({ width: $.props.width }),
  update: { SlidWidth: ($, { width }) => $.evolve({ width }) },
  view: (h, { width }) =>
    h.label.attrs({ class: "room-control" }).children(
      h.span(h.props.label),
      h.input.attrs({ type: "range", min: "320", max: "1440", step: "10" }).value(String(width))
        .on("input", ({ value }) => RoomMessage.SlidWidth({ width: Number(value) })),
      h.output(`${width} px`),
      h.el("style").children(`#${box}{width:${width}px}`)
    )
})

export const render = (key: string, props: Props) =>
  HtmlServer.renderToHtml(Room, props, { budget: 0, key, includeProps: true, static: true })

/** Hydrates the room from its server state, calling `live` once it has adopted the page. */
export const start = (place: HTMLElement, state: unknown, live: () => void): void => {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- the server wrote it with serializeState
  const s = state as Renderer.State
  Effect.gen(function*() {
    const root = yield* HtmlHydrate.hydrateEffect(Room, HtmlHydrate.decodeProps(Room, s), place, s)
    yield* root.adopted
    live()
    return yield* Effect.never
  }).pipe(Effect.scoped, Effect.runFork)
}
