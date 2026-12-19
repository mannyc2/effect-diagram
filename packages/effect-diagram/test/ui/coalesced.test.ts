// @vitest-environment happy-dom
/**
 * The view gives the board each pointer sample at its event's time, and a move's sample with the points the browser
 * merged into the move (`getCoalescedEvents`), each at its own time: the engine matches each merged point in turn and
 * feeds them to the velocity (spec 04 §3.1, law 12). A sample's time is its event's, on the Effect `Clock`: the
 * Clock's now as the gesture mount hears the event, less the event's age (`performance.now() - timeStamp`). So a move
 * the view takes late, its page busy, keeps its event's time.
 *
 * Worked by hand. The page's clock (`performance.now()`) is held still, so an event fired now is 0 ms old as the mount
 * hears it, and a point merged `before` ms before it is `before` ms old. happy-dom lays nothing out, so a point of the
 * page is the view's own. From TestClock `c`, TestBoard's hands press Write the docs at d = (128, 94): the
 * mouse comes to it, a hover and the view's first sample, then presses, its second, each at `c`. At `c + 16` the mouse
 * moves on to d + (30, 0), and the browser merged two points into the move: d + (10, 0), 10 ms before it, and
 * d + (20, 0), 5 ms before. Chrome lists the move's own point last, as the move, so it is the sample's point and not a
 * merged one. The view takes the move 40 ms late, at `c + 56`. Expected: its third sample, at d + (30, 0) and
 * `c + 16`, with the merged points d + (10, 0) at `c + 6` and d + (20, 0) at `c + 11`.
 *
 * The check is also run on a planted mutant, which it must reject, made by rewriting what the view gives the board:
 * each move's sample without its merged points.
 */
import { describe, expect, it, vi } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import * as BoardView from "effect-diagram/BoardView"
import * as Text from "effect-diagram/Text"
import { Kanban } from "effect-diagram/types/kanban"
import type { Model_ as KanbanModel } from "effect-diagram/types/kanban"
import * as TestBoard from "effect-diagram/ui/testing"
import * as Clock from "effect/Clock"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Layer from "effect/Layer"
import type * as Scope from "effect/Scope"
import { TestAnimationFrames } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import type { ByTag } from "../../../board/src/internal/stage/stageTypes.ts"

/** Whether an input moves a pointer. */
const isMove = /*#__PURE__*/ Data.taggedEnum<ByTag<Board.Input>>().$is("Move")

type Needs = TestHost.TestHost | TestAnimationFrames.TestAnimationFrames | Scope.Scope | Text.TextMetrics
const run = <A, E>(f: Effect.Effect<A, E, Needs>) =>
  f.pipe(Effect.scoped, Effect.provide(Layer.mergeAll(TestHost.layer(), TestAnimationFrames.layer, Text.layerBuiltin)))

const kanban = Kanban.guide.example as KanbanModel

/** What the view gives the board, as a planted mutant rewrites it on the way. */
type Rewrite = (input: Board.Input) => ReadonlyArray<Board.Input>

/** The kanban board 640 px wide in its view, for `TestBoard`'s hands, and the inputs the view gives it, rewritten. */
const mounted = (rewrite: Rewrite = (input) => [input]) =>
  Effect.gen(function*() {
    const recorded = yield* Board.makeRecorded(Kanban)(kanban, { width: 640 })
    const adapter = recorded.board.viewAdapter
    const given: Array<Board.Input> = []
    const recording: Board.ViewAdapter<KanbanModel> = {
      ...adapter,
      dispatch: (input) =>
        Effect.forEach(
          rewrite(input),
          (i) => Effect.andThen(Effect.sync(() => given.push(i)), adapter.dispatch(i)),
          { concurrency: 1, discard: true }
        )
    }
    return { t: yield* TestBoard.mount(recorded, BoardView.make(recording)), given }
  })

/** The page's clock, `performance.now()`, held at 1000 ms for the scope's life. */
const pageClockHeld = Effect.acquireRelease(
  Effect.sync(() => vi.spyOn(performance, "now").mockReturnValue(1000)),
  (held) => Effect.sync(() => held.mockRestore())
)

/** Write the docs, Todo's first card (192 x 56 at (32, 76)): a point on it, its middle across, 18 px down. */
const d = { x: 128, y: 94 }

/** The press, and the move with two points merged into it that the view takes 40 ms late, as worked above. */
const merges = (m: { readonly t: TestBoard.TestBoard<KanbanModel>; readonly given: Array<Board.Input> }) =>
  Effect.gen(function*() {
    const c = yield* Clock.currentTimeMillis
    yield* m.t.down(d)
    yield* m.t.frame(16)
    const merged = [{ at: { x: d.x + 10, y: d.y }, before: 10 }, { at: { x: d.x + 20, y: d.y }, before: 5 }]
    yield* m.t.move({ x: d.x + 30, y: d.y }, { merged, late: 40 })
    // A copy: the view's end gives the board more, a cancel of the press it holds, as the scope closes.
    expect([...m.given]).toEqual([
      { _tag: "Move", pointer: 1, sample: { at: d, seq: 1, t: c } },
      { _tag: "Down", pointer: 1, sample: { at: d, seq: 2, t: c } },
      {
        _tag: "Move",
        pointer: 1,
        sample: {
          at: { x: d.x + 30, y: d.y },
          seq: 3,
          t: c + 16,
          coalesced: [{ at: { x: d.x + 10, y: d.y }, t: c + 6 }, { at: { x: d.x + 20, y: d.y }, t: c + 11 }]
        }
      }
    ])
  })

/** Mutant: each move's sample given without its merged points. */
const unmerged: Rewrite = (input) =>
  isMove(input)
    ? [{
      _tag: "Move",
      pointer: input.pointer,
      sample: { at: input.sample.at, seq: input.sample.seq, t: input.sample.t }
    }]
    : [input]

/** A check that must fail: on a planted mutant, its assertions. */
const rejects = <A, E, R>(check: Effect.Effect<A, E, R>) =>
  Effect.map(Effect.exit(check), (exit) => expect(Exit.isFailure(exit)).toBe(true))

describe("the view's pointer samples, at their events' times", () => {
  it.effect(
    "a move reaches the board as one sample with the points the browser merged into it, each at its event's time, and keeps its time when the view takes it late",
    () =>
      run(Effect.gen(function*() {
        yield* pageClockHeld
        yield* merges(yield* mounted())
        yield* rejects(merges(yield* mounted(unmerged)))
      }))
  )
})
