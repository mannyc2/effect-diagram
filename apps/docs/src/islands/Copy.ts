/**
 * The copy button beside an example's source: one press puts the exact text on the clipboard. An island: the server
 * renders it with its text as props, the browser hydrates it.
 */
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import { Command, Component, UiSchema } from "effect/ui"
import type { Renderer } from "effect/ui"
import { Html, HtmlHydrate, HtmlServer } from "effect/ui/html"

const CopyMessage = UiSchema.TaggedEnum({
  PressedCopy: {},
  SucceededCopy: {},
  FailedCopy: {}
})

/** The clipboard write: the one effect the button has, a browser capability. */
class WriteClipboard extends Command.Service<WriteClipboard>()("docs/WriteClipboard", {
  args: { text: Schema.String },
  success: CopyMessage
}) {
  static readonly layer = this.toLayer(Effect.succeed(({ text }: { readonly text: string }) =>
    Effect.tryPromise({ try: () => navigator.clipboard.writeText(text), catch: () => "refused" as const }).pipe(
      Effect.match({ onSuccess: () => CopyMessage.SucceededCopy(), onFailure: () => CopyMessage.FailedCopy() })
    )
  ))
}

export const Copy = Html.component({
  name: "Copy",
  props: Schema.Struct({ text: Schema.String, label: Schema.String }),
  model: Schema.Struct({ said: Schema.Literals(["", "Copied", "Not copied"]) }),
  message: CopyMessage
}).make({
  init: () => ({ said: "" as const }),
  update: {
    PressedCopy: ($) => $.evolve({ said: "" }).run(WriteClipboard.make({ text: $.props.text })),
    SucceededCopy: ($) => $.evolve({ said: "Copied" }),
    FailedCopy: ($) => $.evolve({ said: "Not copied" })
  },
  view: (h, model) =>
    h.span.attrs({ class: "copy" }).children(
      h.button.attrs({ type: "button", class: "btn" }).on("click", CopyMessage.PressedCopy()).children(h.props.label),
      h.span.attrs({ role: "status", class: "said" }).children(model.said)
    )
}).pipe(Component.provide(WriteClipboard.layer))

export const render = (key: string, props: { readonly text: string; readonly label: string }) =>
  HtmlServer.renderToHtml(Copy, props, { budget: 0, key, includeProps: true, static: true })

export const hydrate = (container: Element, state: Renderer.State): void => {
  Layer.launch(HtmlHydrate.hydrate(Copy, HtmlHydrate.decodeProps(Copy, state), container, state)).pipe(Effect.runFork)
}
