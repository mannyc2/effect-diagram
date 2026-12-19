// Reconnect an edge by dragging its end. The flowchart's Schema makes an edge's `to` a ref to a node, so a drag of an
// arrow's end can reach every other node. Each state is drawn as it would be, laid out again, and the pointer picks
// the state whose end it is nearest in that drawing. The page checks each drop before it lands (`accept`): here, a
// decision's answers must lead to different steps, so a drop that sends both to one is refused.
import * as Board from "effect-diagram/Board"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import * as Text from "effect-diagram/Text"
import { Flowchart } from "effect-diagram/types/flowchart"
import { mermaid } from "effect-diagram/types/flowchart/mermaid"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as TestClock from "effect/testing/TestClock"
import cache from "../flowchart-http-cache-reuse.ts"

export const model = Result.getOrThrow(Schema.decodeResult(mermaid.codec)(cache.text))
type Model = typeof model

/** The page's check: every decision's answers lead to different steps. */
export const branches = (m: Model): boolean =>
  Array.every(Array.filter(m.nodes, (n) => n.shape === "diamond"), (d) => {
    const to = Array.map(Array.filter(m.edges, (e) => e.from === d.id), (e) => e.to)
    return new Set(to).size === to.length
  })

/** Whether the pointer is dragging a part, the drag offering a state to drop on. */
const isDragging = Data.taggedEnum<Board.Interaction>().$is("Dragging")

/** The board's events, told apart by tag. */
const { $is: isEvent } = Data.taggedEnum<Board.Event>()
/** What the board told of a drop: the edit it made, or the edit it refused. */
const isTold = Predicate.or(isEvent("Edited"), isEvent("Refused"))

/** Holds the end of an edge's arrow, carries it to where the drag offers `choice`, and lets go there. */
export const reconnect = (edge: string, choice: string) =>
  Effect.gen(function*() {
    const s = yield* Testing.TestSession.make(Flowchart)(model, {
      animate: false,
      width: 960,
      accept: (change) =>
        Effect.succeed(
          change.target === "model"
            ? Board.acceptWhen(branches(change.next), "a decision's answers lead to one step")
            : Board.accepted
        )
    })
    const { scene } = yield* s.state
    const line = Array.findFirst(scene.marks, (m) => m.id === edge)
    if (Option.isNone(line)) return yield* Effect.die(new Error(`no line ${edge}`))
    const outline = Scene.outline(line.value)
    const end = Scene.pointAt(outline, { distance: Scene.length(outline) - 12 }).point
    // Held, the end is offered each state where its end lands in that state's drawing: find the choice's place.
    yield* s.drag(end, end, { release: false, steps: 1 })
    let place: Scene.Point | undefined
    for (let y = 0; y < scene.height && place === undefined; y += 16) {
      for (let x = 0; x < scene.width && place === undefined; x += 16) {
        yield* s.move({ x, y })
        const { interaction } = yield* s.state
        if (isDragging(interaction) && Option.getOrUndefined(interaction.preview.choice)?.key === choice) {
          place = { x, y }
        }
      }
    }
    if (place === undefined) return yield* Effect.die(new Error(`the drag offers no ${choice}`))
    yield* s.release(place)
    const after = yield* s.state
    const told = Array.filter(yield* s.events, isTold)
    return {
      version: after.version,
      told,
      from: Array.filter(after.model.edges, (e) => e.from === "stale")
    }
  }).pipe(
    Effect.scoped,
    Effect.provideService(Text.TextMetrics, Text.metricsBuiltin),
    Effect.provide(TestClock.layer())
  )
