// @vitest-environment happy-dom
/**
 * A camera change publishes one state, the hover read once (M2's audit, `board.ts`'s follower and `live.ts`'s
 * `rehover`). A zoom key moved the camera and re-hovered in one write, and the camera's follower, woken by the move,
 * re-hovered a second time: a second hit test, and a second state the same as the first. A framing (the drawing grew,
 * the camera following it home) was published again the same way; and where two framings came before the follower
 * woke, it took the first for the page's own move (`camera === live.framed` held only the last), and re-hovered there.
 *
 * Worked by hand on the kanban guide's board, 640 px wide, through `TestBoard`'s hands, the mouse resting on Write the
 * docs' middle p = (128, 104) (`pageScrollHover.test.ts`). Each count is of the states published after the mouse
 * came to rest:
 * - `+` once: 1, the docs hovered at 150%; `+` and `-` back: 2, the docs at 150% and at 100%.
 * - The page sets the camera (`board.camera`, as a minimap does) to zoom 2 about the same point: 1, the docs still
 *   hovered, since p shows the scene's (181, 95) at zoom 2 (`pageScrollHover.test.ts`), inside the docs.
 * - Two edits back to back, each a card added to Todo, both before the follower wakes: one state per edit, 2, and the
 *   hover still the docs, the first card, which neither edit moves. A one-line card is its 20 px line and 8 px above
 *   and below it, 36 px, and 8 px apart from the next: the drawing grows 44 px down with each, 172 to 216 to 260, and
 *   the camera follows it home, to its middle, 86 to 108 to 130 down, 234 across throughout.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import * as BoardView from "effect-diagram/BoardView"
import * as Text from "effect-diagram/Text"
import { Kanban } from "effect-diagram/types/kanban"
import type { Model_ as KanbanModel } from "effect-diagram/types/kanban"
import * as TestBoard from "effect-diagram/ui/testing"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import type * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { TestAnimationFrames } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"

/** Whether the board's pointer hovers a part. */
const isHover = /*#__PURE__*/ Data.taggedEnum<Board.Interaction>().$is("Hover")

type Needs = TestHost.TestHost | TestAnimationFrames.TestAnimationFrames | Scope.Scope | Text.TextMetrics
const run = <A, E>(f: Effect.Effect<A, E, Needs>) =>
  f.pipe(Effect.scoped, Effect.provide(Layer.mergeAll(TestHost.layer(), TestAnimationFrames.layer, Text.layerBuiltin)))

const kanban = Kanban.guide.example as KanbanModel
type State = Board.State<KanbanModel>

const p = { x: 128, y: 104 }

/** The board, the mouse resting on p, and every state it publishes from then on, the one now not counted. */
const resting = Effect.gen(function*() {
  const recorded = yield* Board.makeRecorded(Kanban)(kanban, { width: 640 })
  const t = yield* TestBoard.mount(recorded, BoardView.make(recorded.board.viewAdapter))
  yield* t.hover(p)
  yield* TestHost.settle
  const seen: Array<State> = []
  yield* Effect.forkScoped(
    Stream.runForEach(
      Stream.drop(SubscriptionRef.changes(t.board.state), 1),
      (s) => Effect.sync(() => void seen.push(s))
    ),
    { startImmediately: true }
  )
  return { t, seen }
})

const shown = (seen: ReadonlyArray<State>) =>
  Array.map(
    seen,
    (s) => `${Math.round(s.camera.zoom * 100)}% ${isHover(s.interaction) ? s.interaction.part : "-"}`
  )

const card = (id: string) => [{ op: "add" as const, path: "/cards/-", value: { id, name: id, column: "todo" } }]

describe("a camera change publishes one state, the hover read once", () => {
  it.effect("a zoom key: one state each", () =>
    run(Effect.gen(function*() {
      const { t, seen } = yield* resting
      yield* t.zoomKey("+")
      yield* TestHost.settle
      expect(shown(seen)).toEqual(["150% cards/docs"])
      yield* t.zoomKey("-")
      yield* TestHost.settle
      expect(shown(seen)).toEqual(["150% cards/docs", "100% cards/docs"])
    })))

  it.effect("the page's camera: one state, re-hovered there", () =>
    run(Effect.gen(function*() {
      const { t, seen } = yield* resting
      const c = yield* SubscriptionRef.get(t.board.camera)
      yield* SubscriptionRef.set(t.board.camera, { ...c, zoom: 2 })
      yield* TestHost.settle
      expect(shown(seen)).toEqual(["200% cards/docs"])
    })))

  it.effect("two framings back to back: one state each, the hover kept", () =>
    run(Effect.gen(function*() {
      const { t, seen } = yield* resting
      yield* Effect.all([t.board.edit(card("x")), t.board.edit(card("y"))], { concurrency: 2 })
      yield* TestHost.settle
      expect(shown(seen)).toEqual(["100% cards/docs", "100% cards/docs"])
      expect(Array.map(seen, (s) => [s.camera.x, s.camera.y])).toEqual([[234, 108], [234, 130]])
    })))
})
