// A page's own components inside a diagram's parts. The page renders a card (an Effect UI component) in a node,
// measures it, and tells the board its size by part key; the board lays out again with every card at least that
// big, so the layout makes room instead of the card spilling over. `BoardView` measures and resizes in the
// browser; here `TestSession.resize` gives the size a page would have measured.
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import * as Text from "effect-diagram/Text"
import { Flowchart } from "effect-diagram/types/flowchart"
import { mermaid } from "effect-diagram/types/flowchart/mermaid"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as TestClock from "effect/testing/TestClock"
import render from "../flowchart-format-render.ts"

/** The card the page puts in the Scene node, as the page measured it. */
export const card = { part: "nodes/scene", width: 240, height: 160 }

const decodeMermaid = Schema.decodeEffect(mermaid.codec)

/** The scene before and after the page reports its card. */
export const session = Effect.gen(function*() {
  const model = yield* decodeMermaid(render.text)
  const board = yield* Testing.TestSession.make(Flowchart)(model, { animate: false, width: 1440 })
  const before = (yield* board.state).scene
  yield* board.resize(1440, { [card.part]: { width: card.width, height: card.height } })
  return { before, after: (yield* board.state).scene }
}).pipe(Effect.scoped, Effect.provideService(Text.TextMetrics, Text.metricsBuiltin), Effect.provide(TestClock.layer()))

/** A part's box in a scene. */
export const boxOf = (scene: Scene.Scene, part: string) =>
  Array.findFirst(Scene.parts(scene), (p) => p.part === part).pipe(Option.map((p) => p.box), Option.getOrUndefined)
