/**
 * `TestBoard` with no DOM answers the gesture mount for a move as `./coalesced.test.ts` has it hear Chrome's: the
 * move at the TestClock's now, each merged point `before` ms before it, and the view taking it `late` ms on. The mount
 * reports a press with no time, so the view stamps it as it sends it.
 *
 * Worked by hand as there, with no hover: from TestClock `c`, a press on Write the docs at d = (128, 94),
 * the view's first sample, at `c`; at `c + 16` a move to d + (30, 0) with d + (10, 0) merged 10 ms before it and
 * d + (20, 0) 5 ms before, which the view takes at `c + 56`. Expected: its second sample, at d + (30, 0) and `c + 16`,
 * with the merged points d + (10, 0) at `c + 6` and d + (20, 0) at `c + 11`. Also run on the planted mutant that
 * gives each move's sample without its merged points.
 */
import { describe, expect, it } from "@effect/vitest"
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

/** The kanban board 640 px wide in its view, and the inputs the view gives it, rewritten by `rewrite`. */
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
      { _tag: "Down", pointer: 1, sample: { at: d, seq: 1, t: c } },
      {
        _tag: "Move",
        pointer: 1,
        sample: {
          at: { x: d.x + 30, y: d.y },
          seq: 2,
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

describe("TestBoard with no DOM: a move as the gesture mount reports it", () => {
  it.effect("a move reaches the board with its merged points, each at its time, and keeps its time taken late", () =>
    run(Effect.gen(function*() {
      yield* merges(yield* mounted())
      yield* rejects(merges(yield* mounted(unmerged)))
    })))
})
