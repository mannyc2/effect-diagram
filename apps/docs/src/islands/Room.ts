/**
 * A type page's room: a slider sets the width of a box, and the type's one-liner inside it re-forms as the box
 * narrows past each form's edge. The forms are drawn at build time and shipped as SVG under container queries
 * (`Responsive`, views.ts's `room`), so the page carries no drawing code: the island is the slider alone, and it
 * sizes the box it sits beside with a style rule of its own (`#room-box`). It starts when a reader first touches the
 * slider (islands/load.ts); a width slid to before it was live is kept, and the box takes it once it is.
 *
 * The box cuts from form to form until the slider first moves. Then the morph loads (islands/RoomMorph.ts, bundled
 * on its own, and the page's forms from the file the props name), and from then on each change of form plays as a
 * morph. A reader who asks for less motion keeps the cut, and the morph does not load for them.
 */
import * as Effect from "effect/Effect"
import * as Url from "effect/http/Url"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import { UiSchema } from "effect/ui"
import type { Renderer } from "effect/ui"
import { Html, HtmlHydrate, HtmlServer } from "effect/ui/html"

const RoomMessage = UiSchema.TaggedEnum({ SlidWidth: { width: Schema.Finite } })

/**
 * `forms`: the URL of the page's forms, which the morph plays between (the build writes the file: src/build/typePages.ts); none when the
 * one-liner has one form, which never changes, so nothing plays.
 */
const Props = Schema.Struct({ width: Schema.Finite, label: Schema.String, forms: Schema.optionalKey(Schema.String) })
type Props = typeof Props.Type

/** The id of the box the room sizes: views.ts's `room` gives it. */
export const box = "room-box"

/** The morph's entry, which the build bundles on its own (src/build/islands.ts) from islands/RoomMorph.ts into assets/room-morph.js. */
export const morphEntry = "room-morph"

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

/**
 * Loads the morph and the page's forms when the slider first moves, and starts the morph in the box once both are
 * in, by plain DOM as islands/load.ts starts an island, so the island's chunk carries no more than this. The import's
 * URL is made at run time, so the bundler leaves it alone: the morph is bundled apart from the room. A move while the
 * reader asks for less motion loads nothing, and the next move without it loads the morph.
 */
const morphOnFirstMove = (place: HTMLElement, forms: string): void => {
  const moved = (): void => {
    if (globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true) return
    const url = Url.fromString(`/assets/${morphEntry}.js`, location.href)
    if (Result.isFailure(url)) return
    place.removeEventListener("input", moved)
    const morph: Promise<typeof import("./RoomMorph.ts")> = import(url.success.href)
    // @effect-diagnostics-next-line globalFetch:off -- a static file, fetched as islands/load.ts fetches a state
    const drawn = fetch(forms).then((r): Promise<unknown> => {
      if (!r.ok) throw new Error(`${r.status}`)
      return r.json()
    })
    void Promise.all([morph, drawn]).then(([m, f]) => {
      const el = document.getElementById(box)
      if (el !== null) m.start(el, f)
    }, () => place.addEventListener("input", moved))
  }
  place.addEventListener("input", moved)
}

/** Hydrates the room from its server state, calling `live` once it has adopted the page. */
export const start = (place: HTMLElement, state: unknown, live: () => void): void => {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- the server wrote it with serializeState
  const s = state as Renderer.State
  Effect.gen(function*() {
    const props = yield* HtmlHydrate.decodeProps(Room, s)
    if (props.forms !== undefined) morphOnFirstMove(place, props.forms)
    const root = yield* HtmlHydrate.hydrateEffect(Room, props, place, s)
    yield* root.adopted
    live()
    return yield* Effect.never
  }).pipe(Effect.scoped, Effect.runFork)
}
