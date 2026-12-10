/**
 * The board's hydration state (step 12's gate, "hydration ships under 400 B of state"): Board.make on the flowchart
 * models packages/effect-diagram/test/ui/server.test.ts renders, Effect UI's server render of BoardView, and the length
 * of the serialized state the page ships for hydration. server.test.ts holds the 12-node board under 400 B in `ready`'s
 * tests; this prints the figures, the 100-node board's too, for bench/release.ts.
 *
 *   bun --conditions=@effect-diagram/source bench/hydration.ts
 */
// First: it stops the script, before any module of the library runs, without the source condition.
import "./lib/source.ts"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { Html, HtmlServer } from "effect/ui/html"
import * as Board from "../packages/effect-diagram/src/Board.ts"
import * as Text from "../packages/effect-diagram/src/Text.ts"
import { Flowchart } from "../packages/effect-diagram/src/types/flowchart/index.ts"
import type { Model_ } from "../packages/effect-diagram/src/types/flowchart/index.ts"
import { BoardView } from "../packages/effect-diagram/src/ui/BoardView.ts"
import { branching } from "../packages/effect-diagram/test/drag-models.ts"
import * as Host from "./lib/host.ts"
import * as Json from "./lib/json.ts"

const CASES: ReadonlyArray<{ readonly name: string; readonly nodes: number; readonly width?: number }> = [
  { name: "12 nodes at 640 px", nodes: 12, width: 640 },
  { name: "12 nodes, no width (every form)", nodes: 12 },
  { name: "100 nodes at 640 px", nodes: 100, width: 640 },
  { name: "100 nodes, no width (every form)", nodes: 100 }
]

const one = (nodes: number, width: number | undefined) =>
  Effect.gen(function*() {
    const board = yield* Board.make(Flowchart)(branching(nodes) as Model_, width === undefined ? {} : { width })
    const Page = Html.component({ name: "Page", model: Schema.Null, message: Schema.Never }).make({
      init: () => null,
      update: ($) => $.model,
      view: (h) => BoardView(h, board)
    })
    const result = yield* HtmlServer.renderToHtml(Page, {}, { budget: 0 })
    return { stateBytes: HtmlServer.serializeState(result.state).length, htmlChars: result.html.length }
  }).pipe(Effect.scoped, Effect.provide(Text.layerBuiltin))

Host.main(Effect.gen(function*() {
  const rows = yield* Effect.forEach(
    CASES,
    (c) => Effect.map(one(c.nodes, c.width), (figures) => ({ ...c, ...figures })),
    { concurrency: 1 }
  )
  yield* Console.log(yield* Json.line({ limitBytes: 400, rows }))
}))
