/**
 * What a board says of each change to whoever watches it (`Observe`): how the change came out, how many times it was made,
 * what it met on the way, how often the page's rules answered it, and what landed. One `BoardCommit` for a change that
 * landed or was refused, and one wide event, `board/commit`, for every change.
 */
import * as Board from "@effect-diagram/board/Board"
import * as Observe from "@effect-diagram/doc/Observe"
import type * as Problem from "@effect-diagram/doc/Problem"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Option from "effect/Option"
import { accent, gate, holding, kanban, move, named, rename, RETITLE, retitle, run } from "./changes.ts"
import type { Kanban } from "./kanban.ts"

const { $is: eventIs } = /*#__PURE__*/ Data.taggedEnum<Observe.Event>()
const isCommit = /*#__PURE__*/ eventIs("BoardCommit")
const isWide = /*#__PURE__*/ eventIs("WideEvent")

type Change = Effect.Effect<unknown, Problem.DiagramError>
type Kept = Board.Board<Kanban>

/** What is said of `change`: the outcomes of its `BoardCommit`s, and each wide event's fields, its `ok` with them. */
const said = (change: Change) =>
  Effect.gen(function*() {
    const recorder = yield* Observe.make({ mask: Observe.ALL, capacity: 1000 })
    yield* Effect.exit(Observe.withSink(change, recorder))
    const events = Array.map(recorder.snapshot(), (e) => e.event)
    return {
      commits: Array.flatMap(events, (e) => (isCommit(e) ? [e.outcome] : [])),
      wide: Array.flatMap(events, (e) => isWide(e) && e.unit === "board/commit" ? [{ ok: e.ok, ...e.fields }] : [])
    }
  })

/** A change made once that met nothing. */
const once = { request: "Do", attempt: 1, retries: 0, conflicts: 0, rounds: 0 }
const landed = (version: number) => ({ ops: 1, target: "model", by: "user", version })

/** Two answers, one after the other: a title in Done is "x", and a card named "x" is nobody's. */
const chained: ReadonlyArray<Board.Binding<Kanban>> = [
  (m) => named(m).column === "done" && named(m).title !== "x" ? Option.some(retitle("x")) : Option.none(),
  (m) =>
    named(m).title === "x" && m.cards[0]?.assigned !== "nobody"
      ? Option.some([{ op: "replace", path: "/cards/docs/assigned", value: "nobody" }])
      : Option.none()
]

interface Case {
  readonly says: string
  readonly options?: Board.Options<Kanban>
  /** What landed before it. */
  readonly before?: (board: Kept) => Change
  readonly change: (board: Kept) => Change
  readonly commits: ReadonlyArray<string>
  readonly wide: object
}
const cases: ReadonlyArray<Case> = [
  {
    says: "that lands is committed",
    change: (board) => board.edit([...retitle("a"), ...rename("b")], { by: "agent:ada" }),
    commits: ["committed"],
    wide: { ok: true, ...once, outcome: "committed", ...landed(1), ops: 2, by: "agent:ada" }
  },
  {
    says: "of the look is told as one",
    change: (board) => board.restyle(accent("#aa0000")),
    commits: ["committed"],
    wide: { ok: true, ...once, outcome: "committed", ...landed(1), target: "look" }
  },
  {
    says: "taken back is an undo",
    before: (board) => board.edit(retitle("a")),
    change: (board) => board.undo,
    commits: ["committed"],
    wide: { ok: true, ...once, request: "Undo", outcome: "committed", ...landed(2), by: "undo" }
  },
  {
    says: "the page's rules answer twice has two rounds",
    options: { bindings: chained },
    change: (board) => board.edit(move("done")),
    commits: ["committed"],
    wide: { ok: true, ...once, outcome: "committed", rounds: 2, ...landed(1), ops: 3 }
  },
  {
    says: "moved past another since its version is rebased",
    before: (board) => board.edit([{ op: "add", path: "/cards/0", value: { id: "z", name: "Z", column: "done" } }]),
    change: (board) => board.edit([{ op: "replace", path: "/cards/1/name", value: "x" }], { base: 0 }),
    commits: ["rebased"],
    wide: { ok: true, ...once, outcome: "rebased", ...landed(2) }
  },
  {
    says: "of a part gone since its version is a conflict",
    before: (board) => board.edit([{ op: "remove", path: "/cards/1" }]),
    change: (board) => board.edit([{ op: "replace", path: "/cards/1/name", value: "x" }], { base: 0 }),
    commits: ["conflict"],
    wide: {
      ok: false,
      ...once,
      outcome: "conflict",
      conflicts: 1,
      reason: "removed by a change since its version"
    }
  },
  {
    says: "of a version not reached is refused, and no conflict",
    change: (board) => board.edit(retitle("a"), { base: 4 }),
    commits: ["refused"],
    wide: { ok: false, ...once, outcome: "refused", reason: "made against version 4, past the board's 0" }
  },
  {
    says: "the page says no to is refused, with its reason",
    options: { accept: () => Effect.succeed(Board.rejected("no")) },
    change: (board) => board.edit(retitle("a")),
    commits: ["refused"],
    wide: { ok: false, ...once, outcome: "refused", reason: "the page refused the change: no" }
  },
  {
    says: "of nothing is unchanged, and no commit",
    change: (board) => board.update((m) => m),
    commits: [],
    wide: { ok: true, ...once, outcome: "unchanged" }
  }
]

describe("a change", () => {
  for (const { before, change, commits, options, says, wide } of cases) {
    it.effect(says, () =>
      run(Effect.gen(function*() {
        const { board } = yield* kanban(options)
        if (before !== undefined) yield* before(board)
        expect(yield* said(change(board))).toEqual({ commits, wide: [wide] })
      })))
  }

  /** The card renamed, held in the page's `accept` while the column is; then let go. */
  const met = (options?: { readonly base?: number }) =>
    Effect.gen(function*() {
      const held = yield* gate
      const { board } = yield* kanban({ accept: holding({ [RETITLE]: held }) })
      const telling = yield* Effect.forkChild(said(board.edit(retitle("a"), options)))
      yield* Deferred.await(held.entered)
      yield* board.edit(rename("Doing"))
      yield* Deferred.succeed(held.release, undefined)
      return yield* Fiber.join(telling)
    })

  it.effect("that another overtakes as the page is asked is made twice, and rebased", () =>
    run(Effect.gen(function*() {
      expect(yield* met()).toEqual({
        commits: ["rebased"],
        wide: [{ ok: true, ...once, outcome: "rebased", attempt: 2, conflicts: 1, ...landed(2) }]
      })
    })))

  it.effect("of one version that another overtakes is a conflict", () =>
    run(Effect.gen(function*() {
      expect(yield* met({ base: 0 })).toEqual({
        commits: ["conflict"],
        wide: [{
          ok: false,
          ...once,
          outcome: "conflict",
          conflicts: 1,
          reason: "made against version 0; version 1 landed while it was checked",
          ops: 1,
          target: "model",
          by: "user"
        }]
      })
    })))

  it.effect("whose loose end a rule mends has that round counted", () =>
    run(Effect.gen(function*() {
      const follows: Board.Binding<Kanban> = (m) =>
        m.columns.length === 1 && m.cards.length === 2
          ? Option.some([{ op: "remove", path: "/cards/docs" }])
          : Option.none()
      const { board } = yield* kanban({ bindings: [follows] })
      const { wide } = yield* said(board.edit([{ op: "remove", path: "/columns/todo" }]))
      expect(wide).toEqual([{ ok: true, ...once, outcome: "committed", rounds: 1, ...landed(1), ops: 2 }])
    })))
})
