/**
 * What a board takes back and does again: undo and redo, the steps it keeps, marks, and batches. Every step here names the
 * card docs (or the column Todo), so what stands is read off the model, and the steps kept are counted by undoing them
 * all: `undos` lists the card's name after each, so three steps a, b, c read "b, a, Write the docs".
 */
import * as Board from "@effect-diagram/board/Board"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as SubscriptionRef from "effect/SubscriptionRef"
import {
  accent,
  edits,
  gate,
  holding,
  isEdited,
  isRefused,
  isRestyled,
  kanban,
  move,
  named,
  paths,
  rename,
  RETITLE,
  retitle,
  run,
  START
} from "./changes.ts"
import type { Kanban } from "./kanban.ts"

type Kept = Board.Board<Kanban>
const stateOf = (board: Kept) => SubscriptionRef.get(board.state)
const shows = (board: Kept) => Effect.map(stateOf(board), (s) => named(s.model))
const titleOf = (board: Kept) => Effect.map(shows(board), (n) => n.title)

/** The card docs named each of `names`, one edit each. */
const name = (board: Kept, names: ReadonlyArray<string>) =>
  Effect.forEach(names, (n) => board.edit(retitle(n)), { concurrency: 1, discard: true })

/** The card's name after each undo, until there is nothing to undo. */
const undos = (board: Kept) =>
  Effect.gen(function*() {
    const out: Array<string | undefined> = []
    while ((yield* stateOf(board)).canUndo && out.length < 200) {
      yield* board.undo
      out.push(yield* titleOf(board))
    }
    return out
  })

describe("undo and redo", () => {
  it.effect("take the newest step back and land it again, each a change of its own by \"undo\"", () =>
    run(Effect.gen(function*() {
      const { board, events, state } = yield* kanban()
      const can = Effect.map(state, (s) => [named(s.model).title, s.version, s.canUndo, s.canRedo])
      yield* name(board, ["a", "b"])
      yield* board.undo
      expect(yield* can).toEqual(["a", 3, true, true])
      yield* board.undo
      expect(yield* can).toEqual(["Write the docs", 4, false, true])
      yield* board.redo
      expect(yield* can).toEqual(["a", 5, true, true])
      yield* board.redo
      expect(yield* can).toEqual(["b", 6, true, false])
      expect(yield* undos(board)).toEqual(["a", "Write the docs"])
      const told = Array.filter(yield* events, isEdited)
      expect(Array.map(told, (e) => [e.version, e.by, e.patch])).toEqual([
        [1, "user", retitle("a")],
        [2, "user", retitle("b")],
        [3, "undo", retitle("a")],
        [4, "undo", retitle("Write the docs")],
        [5, "undo", retitle("a")],
        [6, "undo", retitle("b")],
        [7, "undo", retitle("a")],
        [8, "undo", retitle("Write the docs")]
      ])
    })))

  it.effect("do nothing, and tell nothing, where there is no step", () =>
    run(Effect.gen(function*() {
      const { board, events, state } = yield* kanban()
      const before = yield* state
      yield* board.undo
      yield* board.redo
      expect(yield* state).toBe(before)
      expect(yield* events).toEqual([])
    })))

  it.effect("a new change forgets the steps undone", () =>
    run(Effect.gen(function*() {
      const { board, state } = yield* kanban()
      yield* name(board, ["a", "b"])
      yield* board.undo
      yield* name(board, ["c"])
      expect((yield* state).canRedo).toBe(false)
      yield* board.redo
      expect(yield* titleOf(board)).toBe("c")
      expect(yield* undos(board)).toEqual(["a", "Write the docs"])
    })))

  it.effect("a step the page refuses to take back, or to land again, stays where it was", () =>
    run(Effect.gen(function*() {
      const page = { says: true }
      const { board, events, state } = yield* kanban({
        accept: () => Effect.sync(() => Board.acceptWhen(page.says, "not now"))
      })
      const can = Effect.map(state, (s) => [named(s.model).title, s.version, s.canUndo, s.canRedo])
      yield* name(board, ["a", "b"])
      yield* board.undo
      page.says = false
      yield* board.undo
      expect(yield* can).toEqual(["a", 3, true, true])
      yield* board.redo
      expect(yield* can).toEqual(["a", 3, true, true])
      const refused = Array.filter(yield* events, isRefused)
      expect(Array.map(refused, (e) => [e.by, e.patch])).toEqual([
        ["undo", retitle("Write the docs")],
        ["undo", retitle("b")]
      ])
      page.says = true
      yield* board.redo
      expect(yield* can).toEqual(["b", 4, true, false])
    })))

  const kept: ReadonlyArray<readonly [string, number, ReadonlyArray<string>]> = [
    ["3 keeps the newest three", 3, ["d", "c", "b"]],
    ["2.7 keeps two", 2.7, ["d", "c"]],
    ["0 keeps none", 0, []],
    ["-4 keeps none", -4, []],
    ["not a number keeps the usual hundred", Number.NaN, ["d", "c", "b", "a", "Write the docs"]],
    ["no end keeps the usual hundred", Number.POSITIVE_INFINITY, ["d", "c", "b", "a", "Write the docs"]]
  ]
  for (const [says, history, left] of kept) {
    it.effect(`of five changes, a history of ${says}`, () =>
      run(Effect.gen(function*() {
        const { board, state } = yield* kanban({ history })
        yield* name(board, ["a", "b", "c", "d", "e"])
        expect((yield* state).canUndo).toBe(left.length > 0)
        expect(yield* undos(board)).toEqual(left)
      })))
  }

  it.effect("a hundred steps are kept where the page says nothing", () =>
    run(Effect.gen(function*() {
      const { board } = yield* kanban()
      yield* name(board, Array.makeBy(101, (i) => `n${i}`))
      const back = yield* undos(board)
      // The first of the 101, which named the card n0, is past the hundred kept.
      expect([back.length, back[99]]).toEqual([100, "n0"])
    })))
})

describe("a mark", () => {
  it.effect("names the steps after it, whatever was trimmed before it: squashed, they are one", () =>
    run(Effect.gen(function*() {
      const { board, state } = yield* kanban({ history: 3 })
      yield* name(board, ["a", "b", "c"])
      yield* board.mark("m")
      // d and e trim a and b: the steps kept are c, d, e.
      yield* name(board, ["d", "e"])
      yield* board.squashToMark("m")
      expect([(yield* state).version, yield* titleOf(board)]).toEqual([5, "e"])
      yield* board.undo
      expect(yield* titleOf(board)).toBe("c")
      yield* board.redo
      expect(yield* titleOf(board)).toBe("e")
      expect(yield* undos(board)).toEqual(["c", "b"])
    })))

  it.effect("stays where it was when the steps before it are squashed", () =>
    run(Effect.gen(function*() {
      const { board } = yield* kanban()
      yield* board.mark("first")
      yield* name(board, ["a", "b"])
      yield* board.mark("second")
      yield* name(board, ["c"])
      yield* board.squashToMark("first")
      // a, b and c are one step, begun before the second mark, so only d is since that one.
      yield* name(board, ["d"])
      yield* board.bailToMark("second")
      expect(yield* titleOf(board)).toBe("c")
      expect(yield* undos(board)).toEqual(["Write the docs"])
    })))

  it.effect("set again names the newer place", () =>
    run(Effect.gen(function*() {
      const { board } = yield* kanban()
      yield* board.mark("m")
      yield* name(board, ["a"])
      yield* board.mark("m")
      yield* name(board, ["b", "c"])
      yield* board.squashToMark("m")
      expect(yield* undos(board)).toEqual(["a", "Write the docs"])
    })))

  it.effect("squashes each run of one target apart: a look between two model changes keeps them so", () =>
    run(Effect.gen(function*() {
      const { board, events, state } = yield* kanban()
      const was = (yield* state).look.light["accent"]
      const looks = Effect.map(state, (s) => [named(s.model).title, s.look.light["accent"]])
      yield* board.mark("m")
      yield* name(board, ["a", "b"])
      yield* board.restyle(accent("#aa0000"))
      yield* board.restyle(accent("#00aa00"))
      yield* name(board, ["c"])
      yield* board.squashToMark("m")
      const seen: Array<unknown> = []
      for (let i = 0; i < 3; i++) {
        yield* board.undo
        seen.push(yield* looks)
      }
      expect(seen).toEqual([["b", "#00aa00"], ["b", was], ["Write the docs", was]])
      expect((yield* state).canUndo).toBe(false)
      // The two looks came back in one change, the later put back first.
      const back = Array.filter(yield* events, isRestyled)
      expect(Array.map(back, (e) => [e.version, e.patch.length])).toEqual([[3, 1], [4, 1], [7, 2]])
    })))

  it.effect("no one set squashes nothing and bails out of nothing", () =>
    run(Effect.gen(function*() {
      const { board, state } = yield* kanban()
      yield* name(board, ["a", "b"])
      const before = yield* state
      yield* board.squashToMark("nowhere")
      yield* board.bailToMark("nowhere")
      expect(yield* state).toBe(before)
      expect(yield* undos(board)).toEqual(["a", "Write the docs"])
    })))
})

describe("a bail to a mark", () => {
  it.effect("undoes each step since it, newest first, through the page, and leaves nothing to do again", () =>
    run(Effect.gen(function*() {
      const asked: Array<string> = []
      const { board, events, state } = yield* kanban({
        accept: (change) =>
          Effect.sync(() => {
            asked.push(`${change.by} ${change.target === "model" ? named(change.next).title : "look"}`)
            return Board.accepted
          })
      })
      yield* name(board, ["a"])
      yield* board.mark("m")
      yield* name(board, ["b", "c"])
      yield* board.bailToMark("m")
      expect(asked).toEqual(["user a", "user b", "user c", "undo b", "undo a"])
      const s = yield* state
      expect([named(s.model).title, s.version, s.canUndo, s.canRedo]).toEqual(["a", 5, true, false])
      expect(edits(yield* events)).toEqual(["1 user", "2 user", "3 user", "4 undo", "5 undo"])
    })))

  it.effect("undoes no more than the steps since it, though older ones were trimmed", () =>
    run(Effect.gen(function*() {
      const { board } = yield* kanban({ history: 3 })
      yield* name(board, ["a", "b", "c"])
      yield* board.mark("m")
      // d and e trim a and b: the steps kept are c, d, e.
      yield* name(board, ["d", "e"])
      yield* board.bailToMark("m")
      expect(yield* titleOf(board)).toBe("c")
      expect(yield* undos(board)).toEqual(["b"])
    })))

  it.effect("forgets the mark", () =>
    run(Effect.gen(function*() {
      const { board } = yield* kanban()
      yield* board.mark("m")
      yield* name(board, ["a"])
      yield* board.bailToMark("m")
      yield* name(board, ["b"])
      yield* board.bailToMark("m")
      expect(yield* titleOf(board)).toBe("b")
    })))

  it.effect("forgets what was undone since the mark, and keeps what was undone before it", () =>
    run(Effect.gen(function*() {
      const { board, state } = yield* kanban()
      yield* name(board, ["a", "b"])
      yield* board.undo
      yield* board.mark("after")
      yield* board.bailToMark("after")
      expect((yield* state).canRedo).toBe(true)
      yield* board.redo
      expect(yield* titleOf(board)).toBe("b")
      yield* board.mark("before")
      yield* name(board, ["c"])
      yield* board.undo
      yield* board.bailToMark("before")
      expect([yield* titleOf(board), (yield* state).canRedo]).toEqual(["b", false])
    })))

  it.effect("stops at a step the page refuses and keeps the mark, so it can go on later", () =>
    run(Effect.gen(function*() {
      const page = { keeps: "a" as string | undefined }
      const { board, state } = yield* kanban({
        accept: (change) =>
          Effect.sync(() =>
            Board.acceptWhen(
              change.by !== "undo" || change.target !== "model" || named(change.next).title !== page.keeps,
              "a is not to come back"
            )
          )
      })
      yield* board.mark("m")
      yield* name(board, ["a", "b", "c"])
      yield* board.bailToMark("m")
      expect([yield* titleOf(board), (yield* state).version]).toEqual(["b", 4])
      page.keeps = undefined
      yield* board.bailToMark("m")
      const s = yield* state
      expect([named(s.model).title, s.version, s.canUndo, s.canRedo]).toEqual(["Write the docs", 6, false, false])
    })))
})

describe("a batch", () => {
  const ways: ReadonlyArray<readonly [string, Board.BatchOptions, ReadonlyArray<string>]> = [
    ["record keeps each change a step", { history: "record" }, ["b", "a", "z", "Write the docs"]],
    ["squash keeps them as one step", { history: "squash" }, ["z", "Write the docs"]],
    // The step before them is still there to undo: it puts back what it found.
    ["ignore keeps none", { history: "ignore" }, ["Write the docs"]]
  ]
  for (const [says, options, left] of ways) {
    it.effect(`${says}, and gives what its effect gives`, () =>
      run(Effect.gen(function*() {
        const { board, state } = yield* kanban()
        yield* name(board, ["z"])
        expect(yield* Board.batch(board, Effect.as(name(board, ["a", "b", "c"]), 7), options)).toBe(7)
        expect([(yield* state).version, yield* titleOf(board)]).toEqual([4, "c"])
        expect(yield* undos(board)).toEqual(left)
      })))
  }

  it.effect("sets its mark before its effect, on the history as it stands", () =>
    run(Effect.gen(function*() {
      const { board } = yield* kanban()
      yield* name(board, ["a"])
      yield* board.batch(name(board, ["b", "c"]), { history: "record", mark: "m" })
      yield* board.bailToMark("m")
      expect(yield* titleOf(board)).toBe("a")
    })))

  it.effect("ends with its effect: a change after it is a step of its own, one of the next batch too", () =>
    run(Effect.gen(function*() {
      const { board } = yield* kanban()
      yield* board.batch(name(board, ["a", "b"]), { history: "squash" })
      yield* name(board, ["c"])
      yield* board.batch(name(board, ["d", "e"]), { history: "squash" })
      expect(yield* undos(board)).toEqual(["c", "b", "Write the docs"])
    })))

  it.effect("inside another keeps its own way", () =>
    run(Effect.gen(function*() {
      const { board } = yield* kanban()
      const inner = board.batch(name(board, ["b", "c"]), { history: "record" })
      yield* board.batch(Effect.andThen(name(board, ["a"]), inner), { history: "squash" })
      expect(yield* undos(board)).toEqual(["b", "a", "Write the docs"])
    })))

  it.effect("is its board's: another board's changes in it are each a step", () =>
    run(Effect.gen(function*() {
      const { board } = yield* kanban()
      const other = (yield* kanban()).board
      const both = Effect.andThen(name(other, ["a", "b"]), name(board, ["c", "d"]))
      yield* board.batch(both, { history: "squash" })
      expect(yield* undos(other)).toEqual(["a", "Write the docs"])
      expect(yield* undos(board)).toEqual(["Write the docs"])
    })))

  it.effect("squashes a look and a model change apart", () =>
    run(Effect.gen(function*() {
      const { board, state } = yield* kanban()
      const was = (yield* state).look.light["accent"]
      yield* board.batch(
        Effect.gen(function*() {
          yield* board.edit(rename("Doing"))
          yield* board.restyle(accent("#aa0000"))
        }),
        { history: "squash" }
      )
      yield* board.undo
      const s = yield* state
      expect([named(s.model).todo, s.look.light["accent"], s.canUndo]).toEqual(["Doing", was, true])
    })))

  it.effect("a change merged into the batch's step forgets what another fiber undid meanwhile", () =>
    run(Effect.gen(function*() {
      const { board, state } = yield* kanban()
      const go = yield* Deferred.make<void>()
      // Forked before the batch begins, so its changes are none of the batch's.
      const other = yield* Effect.forkChild(Effect.andThen(
        Deferred.await(go),
        Effect.andThen(board.edit(rename("Doing")), board.undo)
      ))
      yield* board.batch(
        Effect.gen(function*() {
          yield* name(board, ["a"])
          yield* Deferred.succeed(go, undefined)
          yield* Fiber.join(other)
          expect((yield* state).canRedo).toBe(true)
          yield* name(board, ["b"])
        }),
        { history: "squash" }
      )
      expect((yield* state).canRedo).toBe(false)
      expect(yield* undos(board)).toEqual(["Write the docs"])
    })))

  it.effect("is its fiber's: what another fiber changes meanwhile stays its own step", () =>
    run(Effect.gen(function*() {
      const { board } = yield* kanban()
      const half = yield* Deferred.make<void>()
      const rest = yield* Deferred.make<void>()
      const batched = yield* Effect.forkChild(board.batch(
        Effect.gen(function*() {
          yield* board.edit(retitle("a"))
          yield* board.edit(move("done"))
          yield* Deferred.succeed(half, undefined)
          yield* Deferred.await(rest)
          yield* board.edit(retitle("b"))
        }),
        { history: "squash" }
      ))
      yield* Deferred.await(half)
      yield* board.edit(rename("Doing"))
      yield* Deferred.succeed(rest, undefined)
      yield* Fiber.join(batched)
      const seen = [yield* shows(board)]
      for (let i = 0; i < 3; i++) {
        yield* board.undo
        seen.push(yield* shows(board))
      }
      expect(seen).toEqual([
        { todo: "Doing", column: "done", title: "b" },
        { todo: "Doing", column: "done", title: "a" },
        { todo: "Todo", column: "done", title: "a" },
        START
      ])
    })))
})

describe("the history as something else happens", () => {
  it.effect("a mark set while a change waits in accept names it as since", () =>
    run(Effect.gen(function*() {
      const held = yield* gate
      const { board } = yield* kanban({ accept: holding({ [RETITLE]: held }) })
      yield* board.edit(rename("Doing"))
      const change = yield* Effect.forkChild(board.edit(retitle("a")))
      yield* Deferred.await(held.entered)
      yield* board.mark("m")
      yield* Deferred.succeed(held.release, undefined)
      expect(yield* Fiber.join(change)).toBe(2)
      // The mark moved no version: the change was asked once.
      expect(held.asked).toBe(1)
      yield* board.bailToMark("m")
      expect(yield* shows(board)).toEqual({ ...START, todo: "Doing" })
    })))

  it.effect("an undo whose step is squashed while it waits in accept takes back the squashed one", () =>
    run(Effect.gen(function*() {
      const held = yield* gate
      const asked: Array<ReadonlyArray<string>> = []
      const { board, state } = yield* kanban({
        accept: (change) => {
          if (change.by !== "undo") return Effect.succeed(Board.accepted)
          asked.push(paths(change.patch))
          return Effect.gen(function*() {
            yield* Deferred.succeed(held.entered, undefined)
            yield* Deferred.await(held.release)
            return Board.accepted
          })
        }
      })
      yield* board.mark("m")
      yield* board.edit(retitle("a"))
      yield* board.edit(rename("Doing"))
      const undo = yield* Effect.forkChild(board.undo)
      yield* Deferred.await(held.entered)
      yield* board.squashToMark("m")
      yield* Deferred.succeed(held.release, undefined)
      yield* Fiber.join(undo)
      expect(asked).toEqual([["/columns/todo/name"], ["/columns/todo/name", RETITLE]])
      expect([yield* shows(board), (yield* state).canUndo]).toEqual([START, false])
    })))

  it.effect("a batch that fails keeps what it changed, as one step", () =>
    run(Effect.gen(function*() {
      const { board } = yield* kanban()
      const fails = Effect.andThen(name(board, ["a", "b"]), Effect.fail("enough"))
      const exit = yield* Effect.exit(Board.batch(fails, { history: "squash" })(board))
      expect(exit).toEqual(Exit.fail("enough"))
      expect(yield* titleOf(board)).toBe("b")
      expect(yield* undos(board)).toEqual(["Write the docs"])
    })))

  it.effect("mark, squash and bail read the same with the board last", () =>
    run(Effect.gen(function*() {
      const { board } = yield* kanban()
      yield* board.pipe(Board.mark("m"))
      yield* name(board, ["a", "b"])
      yield* board.pipe(Board.squashToMark("m"))
      yield* Board.mark(board, "n")
      yield* name(board, ["c", "d"])
      yield* Board.squashToMark(board, "n")
      yield* board.undo
      expect(yield* titleOf(board)).toBe("b")
      yield* name(board, ["e"])
      yield* board.pipe(Board.bailToMark("n"))
      expect(yield* titleOf(board)).toBe("b")
      yield* Board.bailToMark(board, "m")
      expect(yield* titleOf(board)).toBe("Write the docs")
    })))
})
