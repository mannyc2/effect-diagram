// A page with a board on a flowchart: the type (its Schema checks each drop and edit), the headless session (veto,
// undo, redo, restyle, the drag behind the pointer) measuring with the built-in tables the server measured with, and
// BoardView hydrating the server's markup: the session rides in its props, and the state the page ships is a change
// counter. Given no width, the server wrote every form and the board takes the one for the box it measures.
import * as Board from "effect-diagram/Board"
import * as Text from "effect-diagram/Text"
import { Flowchart } from "effect-diagram/types/flowchart"
import type { Model_ } from "effect-diagram/types/flowchart"
import { BoardView } from "effect-diagram/ui"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import type { Renderer } from "effect/ui"
import { Html, HtmlHydrate } from "effect/ui/html"

/** Hydrates the server's board for the model in `container`, from the state the server embedded in the page. */
export const hydrate = (model: Model_, container: Element, state: Renderer.State) =>
  Effect.runFork(
    Effect.gen(function*() {
      const board = yield* Board.make(Flowchart)(model)
      const Page = Html.component({ name: "Page", model: Schema.Null, message: Schema.Never }).make({
        init: () => null,
        update: ($) => $.model,
        view: (h) => BoardView(h, board)
      })
      return yield* Layer.launch(HtmlHydrate.hydrate(Page, {}, container, state))
    }).pipe(Effect.scoped, Effect.provide(Text.layerBuiltin))
  )
