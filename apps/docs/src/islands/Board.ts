/**
 * An example drawn as a live board: its parts drag where the type's Schema allows, by pointer or keyboard. The page
 * passes its column's width, so the server ships the form for that column (PLAN.md's step 13 note: without it every
 * board re-formed when it first measured), and server and browser both measure with the bundled tables.
 */
import * as Board from "effect-diagram/Board"
import type * as Diagram from "effect-diagram/Diagram"
import type * as Drag from "effect-diagram/Drag"
import * as Text from "effect-diagram/Text"
import { BoardView } from "effect-diagram/ui"
import * as Effect from "effect/Effect"
import { pipe } from "effect/Function"
import * as Layer from "effect/Layer"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import type { Renderer } from "effect/ui"
import { Html, HtmlHydrate, HtmlServer } from "effect/ui/html"
import { each } from "./each.ts"

/** What the server and the browser both build the board from: it rides in `<script id="<place>-props">`. */
export const Props = Schema.Struct({ model: Schema.Unknown, width: Schema.Finite, label: Schema.String })
export type Props = typeof Props.Type
const decodeProps = Schema.decodeResult(Schema.fromJsonString(Props))

/** A page's own board (an example's board island): the model it starts from and the page's drags, from the props. */
export type Own = (props: Props) => { readonly props: Props; readonly drag: Drag.Override<any> }

const pageFor = (board: Board.Board<unknown>, label: string) =>
  Html.component({ name: "DocsBoard", model: Schema.Null, message: Schema.Never }).make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => BoardView(h, board, { label, scheme: "auto" })
  })

const boardOf = (diagram: Diagram.Any, props: Props, drag?: Drag.Override<any>) =>
  Board.make(diagram)(props.model, { width: props.width, drag }).pipe(
    Effect.provideService(Text.TextMetrics, Text.metricsBuiltin)
  )

export const render = (key: string, diagram: Diagram.Any, props: Props, drag?: Drag.Override<any>) =>
  Effect.gen(function*() {
    const board = yield* boardOf(diagram, props, drag)
    return yield* HtmlServer.renderToHtml(pageFor(board, props.label), {}, { budget: 0, key, static: true })
  }).pipe(Effect.scoped)

const encodePropsJson = Schema.encodeResult(Schema.fromJsonString(Props))

/** Encodes the props for their script, escaping `<` and JS line separators so `</script>` cannot break out. */
export const encodeProps = (props: Props): string =>
  pipe(
    Result.getOrThrow(encodePropsJson(props)),
    String.replace(/</g, "\\u003c"),
    String.replace(/\u2028/g, "\\u2028"),
    String.replace(/\u2029/g, "\\u2029")
  )

/** Hydrates every board on the page from its own props script; a page's own board through `own`. */
export const hydrateAll = (diagram: Diagram.Any, own?: Own): void =>
  each("Board", (place, state) => {
    const text = document.getElementById(`${place.id}-props`)?.textContent
    if (text === null || text === undefined) return
    const props = Result.getOrThrow(decodeProps(text))
    const mine = own?.(props)
    hydrate(diagram, mine?.props ?? props, mine?.drag)(place, state)
  })

export const hydrate =
  (diagram: Diagram.Any, props: Props, drag?: Drag.Override<any>) =>
  (container: Element, state: Renderer.State): void => {
    Effect.gen(function*() {
      const board = yield* boardOf(diagram, props, drag)
      return yield* Layer.launch(HtmlHydrate.hydrate(pageFor(board, props.label), {}, container, state))
    }).pipe(Effect.scoped, Effect.runFork)
  }
