// @vitest-environment happy-dom
/**
 * Several boards on one page, put there by one program. Effect's page runtime works in slices of 5 ms (`HtmlScheduler`),
 * and a view mounted when its slice is used up gets its own layers a turn later. Drawing the first board takes longer
 * than a slice, so the second and the third are mounted late, and are to show as the first does.
 */
import { expect, it } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import * as BoardView from "effect-diagram/BoardView"
import * as Layers from "effect-diagram/Layers"
import { Flowchart } from "effect-diagram/types/flowchart"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import { BrowserHost, Html } from "effect/ui/html"

it.live("shows each board of a page, one mounted after the other", () =>
  Effect.gen(function*() {
    const boxes = yield* Effect.forEach(["one", "two", "three"], (id) =>
      Effect.gen(function*() {
        const at = document.body.appendChild(document.createElement("div"))
        const board = yield* Board.make(Flowchart, { nodes: [{ id, label: id }], edges: [] })
        const view = BoardView.make(board, { label: id })
        const Page = Html.component({ name: "Page", model: Schema.Null, message: Schema.Never }).make({
          init: () => null,
          update: ($) => $.model,
          view: (h) => view(h)
        })
        yield* BrowserHost.mountEffect(Page, {}, at, { key: id })
        return at
      }), { concurrency: 1 })
    yield* Effect.sleep("50 millis")
    expect(Array.map(boxes, (at) => at.querySelectorAll("svg [data-mark]").length > 0)).toEqual([true, true, true])
  }).pipe(Effect.scoped, Effect.provide(Layer.merge(Layers.browser, BrowserHost.layer()))))
