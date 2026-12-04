/**
 * An example drawn as a live board: its parts drag where the type's Schema allows, by pointer or keyboard. The page
 * passes its column's width, so the server ships the form for that column (PLAN.md's step 13 note: without it every
 * board re-formed when it first measured), and server and browser both measure with the bundled tables.
 */
import * as Board from "effect-diagram/Board"
import type * as Diagram from "effect-diagram/Diagram"
import * as Text from "effect-diagram/Text"
import { BoardView } from "effect-diagram/ui"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import type { Renderer } from "effect/ui"
import { Html, HtmlHydrate, HtmlServer } from "effect/ui/html"
import { each } from "./each.ts"

/** What the server and the browser both build the board from: it rides in `<script id="<place>-props">`. */
export const Props = Schema.Struct({ model: Schema.Unknown, width: Schema.Finite, label: Schema.String })
export type Props = typeof Props.Type
const decodeProps = Schema.decodeUnknownSync(Schema.fromJsonString(Props))

const pageFor = (board: Board.Board<unknown>, label: string) =>
  Html.component({ name: "DocsBoard", model: Schema.Null, message: Schema.Never }).make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => BoardView(h, board, { label, scheme: "auto" })
  })

const boardOf = (diagram: Diagram.Any, props: Props) =>
  Board.make(diagram)(props.model, { width: props.width }).pipe(
    Effect.provideService(Text.TextMetrics, Text.metricsBuiltin)
  )

export const render = (key: string, diagram: Diagram.Any, props: Props) =>
  Effect.gen(function*() {
    const board = yield* boardOf(diagram, props)
    return yield* HtmlServer.renderToHtml(pageFor(board, props.label), {}, { budget: 0, key, static: true })
  }).pipe(Effect.scoped)

/** Encodes the props for their script: a board's state can't carry them, as its component has no props Schema. */
export const encodeProps = Schema.encodeSync(Schema.fromJsonString(Props))

/** Hydrates every board on the page from its own props script. */
export const hydrateAll = (diagram: Diagram.Any): void =>
  each("Board", (place, state) => {
    const text = document.getElementById(`${place.id}-props`)?.textContent
    if (text !== null && text !== undefined) hydrate(diagram, decodeProps(text))(place, state)
  })

export const hydrate = (diagram: Diagram.Any, props: Props) => (container: Element, state: Renderer.State): void => {
  Effect.gen(function*() {
    const board = yield* boardOf(diagram, props)
    return yield* Layer.launch(HtmlHydrate.hydrate(pageFor(board, props.label), {}, container, state))
  }).pipe(Effect.scoped, Effect.runFork)
}
