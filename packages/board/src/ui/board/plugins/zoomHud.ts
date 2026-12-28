/**
 * `plugins.zoomHud`: the board's zoom in the toolbar, in percent, between buttons that step it as the keys `-` and `+`
 * do and set it back to 1 as `0` does. The buttons send those keys to the board (`ViewAdapter.dispatch`), which zooms
 * its own camera through `Board.Options.camera`'s steps and bounds, about the middle, and says the new zoom
 * ("Zoomed to 150%."): through the page's announcer where the page gives one, else through its own, which the view's
 * live region shows (`seen.ts`).
 */
import * as Effect from "effect/Effect"
import * as AtomRegistry from "effect/reactivity/AtomRegistry"
import * as Schema from "effect/Schema"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import type { ViewAdapter } from "../../../internal/stage/stageTypes.ts"
import { memo } from "../../memo.ts"
import type { BoardPlugin } from "../definition.ts"
import { AdapterSchema, Seen } from "../seen.ts"

const Step = /*#__PURE__*/ Schema.Literals(["-", "+", "0"])

const Message = /*#__PURE__*/ UiSchema.TaggedEnum({ PressedStep: { key: Step } })

const stepFor = (adapter: ViewAdapter) =>
  Command.make(
    "effect-diagram/BoardView/zoomHud/Step",
    { args: { key: Step } },
    ({ key }) => Effect.as(adapter.dispatch({ _tag: "Key", key }), Component.noop)
  )
// Benign memo (PAT-19): a pure function of its key, so a copy or a proxy of the key only misses the cache and makes a
// Command that sends to the same board.
const steps = /*#__PURE__*/ new WeakMap<ViewAdapter, ReturnType<typeof stepFor>>()

/** A zoom in the toolbar's words: the camera's zoom in percent, rounded. */
export const zoomWords = (zoom: number): string => `${Math.round(zoom * 100)}%`

const ZoomHudDef = /*#__PURE__*/ Html.component({
  name: "BoardZoomHud",
  props: /*#__PURE__*/ Schema.Struct({ adapter: AdapterSchema }),
  model: Schema.Null,
  message: Message,
  reads: { board: { provider: Seen, select: (_model, props) => props.adapter } }
})

const ZoomHud = /*#__PURE__*/ Component.provide(
  /*#__PURE__*/ ZoomHudDef.make({
    init: () => null,
    update: {
      PressedStep: ($, { key }) => $.run(memo(steps, $.props.adapter, () => stepFor($.props.adapter)).make({ key }))
    },
    view: (h) => {
      const step = (key: typeof Step.Type, label: string, text: string) =>
        h.button.attrs({ type: "button", "aria-label": label, "data-ed-zoom": key })
          .on("click", Message.PressedStep({ key }))
          .children(text)
      return h.div.attrs({ class: "ed-zoom-hud", role: "group", "aria-label": "Zoom" }).children(
        step("-", "Zoom out", "−"),
        h.output.attrs({ "data-ed-zoom-level": "" }).children(zoomWords(h.reads.board.state.camera.zoom)),
        step("+", "Zoom in", "+"),
        step("0", "Reset zoom", "Reset")
      )
    }
  }),
  AtomRegistry.layer
)

// One for every call, so `zoomHud()` again is the same plugin to `BoardView.make`'s memo.
const toolbar = <Msg>(h: Html.H<Msg>, adapter: ViewAdapter) => ZoomHud(h, { props: { adapter } })

/**
 * The board's zoom in its toolbar, in percent, with buttons that zoom out, in and back to 1 as the keys `-`, `+` and
 * `0` do on the board.
 * @stability experimental
 */
export const zoomHud = (): BoardPlugin => ({ id: "zoomHud", toolbar })
