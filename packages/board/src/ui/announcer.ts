/**
 * The page's announcer (curation/04's `A11y.layerUi`): an `A11y.Announcer` that speaks through live regions, one per
 * level (`aria-live` polite and assertive, `role` status and alert), visually hidden at the end of the document's
 * body, each announcement written as its region's text when it is said, and throttled per key by `A11y.make` (a key
 * says one thing every 250 ms, the latest of a burst when its window ends). The regions go with the layer.
 */
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as A11y from "../internal/board/a11y.ts"

/** Clipped to a pixel and out of the flow: read by a screen reader, never seen. */
const HIDDEN = "position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0,0,0,0);" +
  "white-space:nowrap;border:0"

/** A live region of `level`, appended to the body. */
const region = (document: Document, level: A11y.Level): HTMLElement => {
  const el = document.createElement("div")
  el.setAttribute("aria-live", level)
  el.setAttribute("role", level === "assertive" ? "alert" : "status")
  el.setAttribute("aria-atomic", "true")
  el.setAttribute("data-effect-diagram-announcer", level)
  el.setAttribute("style", HIDDEN)
  document.body.append(el)
  return el
}

/** An announcer over live regions in `document`, removed when the layer's scope closes. */
export const layerOn = (document: Document): Layer.Layer<A11y.Announcer> =>
  Layer.effect(
    A11y.Announcer,
    Effect.gen(function*() {
      const regions = yield* Effect.acquireRelease(
        Effect.sync(() => ({ polite: region(document, "polite"), assertive: region(document, "assertive") })),
        (r) =>
          Effect.sync(() => {
            r.polite.remove()
            r.assertive.remove()
          })
      )
      const say = (a: A11y.Announcement) =>
        Effect.sync(() => {
          regions[a.level].textContent = a.message
        })
      return A11y.Announcer.of(yield* A11y.make(say))
    })
  )

/** The announcer over live regions in the page's document, read as the layer is built; a build with none dies. */
export const layerUi: Layer.Layer<A11y.Announcer> = /*#__PURE__*/ Layer.unwrap(
  /*#__PURE__*/ Effect.suspend(() =>
    globalThis.document === undefined
      ? Effect.die("A11y.layerUi speaks through a page's live regions: it needs a document")
      : Effect.succeed(layerOn(globalThis.document))
  )
)
