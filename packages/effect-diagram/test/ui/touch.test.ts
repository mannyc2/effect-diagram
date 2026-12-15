// @vitest-environment happy-dom
/**
 * A touch's press waits in the view's gesture mount until it is known (spec 04 §3.3, decided in M2): the mount sends
 * it at the touch's release, a tap, or at a move the page can't take, the touch having landed on a part that moves,
 * which the view draws with `touch-action:none`; each sample at its own point and time. Where the page takes the touch
 * for its scroll (Chrome's `pointercancel`), or a second finger lands first, it sends nothing of it. A mouse's press
 * goes through at once, and once the board has a press it shows the selection the press makes at once.
 *
 * Found in Chrome 151 (m2's `ui-events.md`, rows 6 and 15): with Share link selected, a touch on the drawing's empty
 * corner that the page took for its scroll cleared the selection for 64 ms, four frames, till its cancel put it back;
 * a pinch's first finger selected In progress till the second landed.
 *
 * Worked by hand on the kanban guide's board, 640 px wide, through `TestBoard`'s hands, which fire a touch's events as
 * Chrome fires them, its press at what the view drew under the finger. Write the docs, Todo's first card (192 x 56 at
 * (32, 76)), moves, so the view draws it with `touch-action:none`: d = (128, 94) is on it. The drawing (468 x 172) is
 * drawn with nothing at its corner (6, 166), left of the lanes, so the page may take a touch there. The board's
 * selection is read at every state it publishes (`board.state`), not only between the hands' steps.
 *
 * - A touch the page takes, with Write the docs selected by the mouse first: it lands on the empty corner and moves
 *   20 px up, and the page's scroll takes it there, Chrome cancelling the pointer; the finger then lifts, which Chrome
 *   no longer fires. The board is given nothing, and its selection is Write the docs at every state.
 * - A pinch about (128, 144): its first finger lands on d, its second 100 px below; the second lands before the first
 *   moves. The board is given the pinches alone, and selects nothing at any state.
 * - A tap on d: after the finger lands the board has been given nothing and selects nothing; at its lift it is given
 *   the press and the release, and selects Write the docs, and says so.
 * - A touch drag of d, the page's clock held still so an event is 0 ms old as the mount hears it: the finger lands at
 *   TestClock `c`; at `c + 16` it moves 30 px right. Nothing is given at the landing; at the move, the press at d and
 *   `c`, its own point and time, the view's first sample, then the move at d + (30, 0) and `c + 16`.
 * - A mouse's press on d: the board is given it at once, and shows Write the docs selected before the release.
 *
 * Shown failing on the mount before the touch's press waited (it sent every press at once), and on mutants of its
 * hold planted in `gestures.ts` for the check (not kept): the press sent at its first move's point and time, the
 * touch drag's check fails; a touch on a part held till its release, the same; the page's cancel sending the press
 * and then cancelling it, the scroll's check; only a touch the page may take held, the pinch's, the tap's and the touch
 * drag's (and the hands' pinch); a second finger sending the held press and then cancelling it, or the pinch's
 * fingers heard again once it ends, the pinch's.
 */
import { describe, expect, it, vi } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import * as BoardView from "effect-diagram/BoardView"
import * as Text from "effect-diagram/Text"
import { Kanban } from "effect-diagram/types/kanban"
import type { Model_ as KanbanModel } from "effect-diagram/types/kanban"
import * as TestBoard from "effect-diagram/ui/testing"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import type * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { TestAnimationFrames } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"

type Needs = TestHost.TestHost | TestAnimationFrames.TestAnimationFrames | Scope.Scope | Text.TextMetrics
const run = <A, E>(f: Effect.Effect<A, E, Needs>) =>
  f.pipe(Effect.scoped, Effect.provide(Layer.mergeAll(TestHost.layer(), TestAnimationFrames.layer, Text.layerBuiltin)))

const kanban = Kanban.guide.example as KanbanModel

/** Write the docs, Todo's first card (192 x 56 at (32, 76)): a point on it, its middle across, 18 px down. */
const d = { x: 128, y: 94 }
/** The drawing's empty corner, left of the lanes, where nothing is drawn. */
const corner = { x: 6, y: 166 }

/** The kanban board 640 px wide in its view, for `TestBoard`'s hands, and the inputs the view gives it. */
const mounted = Effect.gen(function*() {
  const recorded = yield* Board.makeRecorded(Kanban)(kanban, { width: 640 })
  const adapter = recorded.board.viewAdapter
  const given: Array<Board.Input> = []
  const recording: Board.ViewAdapter<KanbanModel> = {
    ...adapter,
    dispatch: (input) => Effect.andThen(Effect.sync(() => given.push(input)), adapter.dispatch(input))
  }
  return { t: yield* TestBoard.mount(recorded, BoardView.make(recording)), given }
})

/**
 * Every selection the board's state holds from now on, its parts joined by commas: the one now, then each it
 * publishes, as a fiber following the state hears them.
 */
const selections = <M>(t: TestBoard.TestBoard<M>) =>
  Effect.gen(function*() {
    const seen: Array<string> = []
    yield* Effect.forkScoped(
      Stream.runForEach(
        SubscriptionRef.changes(t.board.state),
        (s) => Effect.sync(() => void seen.push(Array.join(s.selection, ",")))
      ),
      { startImmediately: true }
    )
    return seen
  })

/** The selections a fiber following the state has heard so far, each once, in the order first heard. */
const heard = (seen: ReadonlyArray<string>) => Effect.map(Effect.yieldNow, () => Array.dedupe(seen))

/** The page's clock, `performance.now()`, held at 1000 ms for the scope's life. */
const pageClockHeld = Effect.acquireRelease(
  Effect.sync(() => vi.spyOn(performance, "now").mockReturnValue(1000)),
  (held) => Effect.sync(() => held.mockRestore())
)

/** A pointer input as a test reads it: its tag and pointer. */
const named = (input: Board.Input) => "pointer" in input ? `${input._tag} ${input.pointer}` : input._tag

describe("a touch's press waits until it is known", () => {
  it.effect("a touch the page takes for its scroll gives the board nothing, and leaves the selection at every state", () =>
    run(Effect.gen(function*() {
      const { t, given } = yield* mounted
      yield* t.press(d)
      const from = given.length
      const seen = yield* selections(t)
      yield* t.touchDown(corner)
      yield* t.touchMove({ x: corner.x, y: corner.y - 20 })
      yield* t.touchUp({ x: corner.x, y: corner.y - 20 })
      expect(yield* heard(seen)).toEqual(["cards/docs"])
      expect(Array.map(Array.drop(given, from), named)).toEqual([])
    })))

  it.effect("a pinch whose first finger lands on a card gives the board the pinches alone, and selects nothing", () =>
    run(Effect.gen(function*() {
      const { t, given } = yield* mounted
      const seen = yield* selections(t)
      yield* t.pinch({ x: d.x, y: d.y + 50 }, 1.5)
      expect(yield* heard(seen)).toEqual([""])
      expect(Array.map(given, named)).toEqual(Array.replicate("Pinch", 8))
    })))

  it.effect("a tap on a card gives the board its press at the release, and selects the card then", () =>
    run(Effect.gen(function*() {
      const { t, given } = yield* mounted
      const selection = Effect.map(SubscriptionRef.get(t.board.state), (s) => s.selection)
      const said = t.said()
      yield* t.touchDown(d)
      expect([Array.map(given, named), yield* selection, t.said()]).toEqual([[], [], said])
      yield* t.touchUp(d)
      expect([Array.map(given, named), yield* selection, t.said()]).toEqual([
        ["Down 2", "Up 2", "Cancel 2"],
        ["cards/docs"],
        "Write the docs selected. Space picks it up."
      ])
    })))

  it.effect("a touch drag of a card gives the board its press at its own point and time at its first move, then the move", () =>
    run(Effect.gen(function*() {
      yield* pageClockHeld
      const { t, given } = yield* mounted
      const c = yield* Clock.currentTimeMillis
      yield* t.touchDown(d)
      expect([...given]).toEqual([])
      yield* t.frame(16)
      yield* t.touchMove({ x: d.x + 30, y: d.y })
      expect([...given]).toEqual([
        { _tag: "Down", pointer: 2, sample: { at: d, seq: 1, t: c } },
        { _tag: "Move", pointer: 2, sample: { at: { x: d.x + 30, y: d.y }, seq: 2, t: c + 16 } }
      ])
    })))

  it.effect("a mouse's press reaches the board at once, and shows its selection before its release", () =>
    run(Effect.gen(function*() {
      const { t, given } = yield* mounted
      yield* t.down(d)
      expect(Array.map(given, named)).toEqual(["Move 1", "Down 1"])
      expect((yield* SubscriptionRef.get(t.board.state)).selection).toEqual(["cards/docs"])
    })))
})
