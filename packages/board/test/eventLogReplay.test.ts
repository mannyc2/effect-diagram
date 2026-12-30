/**
 * What a document's events leave on a board that opens it: replayed in the order of their times, from the newest snapshot
 * it can read, each asked of the page again; and where another replica's times put the board's own clock. The events are
 * put in the log by hand before the board syncs, so the board reads each once. The kanban of `two-boards.ts`: a, b and e
 * in Todo, c in Doing, d in Done.
 */
import * as Board from "@effect-diagram/board/Board"
import * as BoardEventLog from "@effect-diagram/board/EventLog"
import type * as Patch from "@effect-diagram/doc/Patch"
import * as Look from "@effect-diagram/scene/Look"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import type * as EventJournal from "effect/eventlog/EventJournal"
import type * as EventLog from "effect/eventlog/EventLog"
import * as Schema from "effect/Schema"
import * as TestClock from "effect/testing/TestClock"
import type { Kanban } from "./kanban.ts"
import {
  at,
  boardOn,
  inMemory,
  nameIn,
  put,
  rename,
  restyled,
  snapshot,
  stored,
  sync,
  timeOf,
  times,
  wrote
} from "./logs.ts"
import { accept, initial } from "./two-boards.ts"

type Write = Effect.Effect<void, EventJournal.EventJournalError, EventLog.EventLog>
/** Whether a time is one the log takes. */
const isHlc = /*#__PURE__*/ Schema.is(BoardEventLog.HlcSchema)

/** Board a, opened on a log that holds what `writes` put there, in that order. */
const opened = (writes: ReadonlyArray<Write>, options?: Board.Options<Kanban>) =>
  Effect.gen(function*() {
    const a = yield* boardOn("a", options)
    yield* Effect.orDie(Effect.forEach(writes, (write) => write, { concurrency: 1, discard: true }))
    yield* sync(a.board)
    return a
  })

const accent = (color: string): Patch.Patch => [{ op: "replace", path: "/light/accent", value: color }]

/** The kanban with other names: what a snapshot holds. */
const other = (name: string) => ({
  model: { ...initial, cards: Array.map(initial.cards, (c) => ({ ...c, name: `${c.id} ${name}` })) },
  look: Look.standard
})

describe("a board that opens a document", () => {
  const cases: ReadonlyArray<readonly [string, ReadonlyArray<Write>, readonly [string, string]]> = [
    [
      "has the edit of the later time, though the log took it first",
      [wrote(at("y", 0, 9), rename("c", "late")), wrote(at("z", 5, 4), rename("c", "early"))],
      ["late", "Ship v1"]
    ],
    [
      "has, of two in one ms, the edit of the higher count, whoever made it",
      [wrote(at("y", 3, 9), rename("c", "third")), wrote(at("z", 2, 9), rename("c", "second"))],
      ["third", "Ship v1"]
    ],
    [
      "has, of two at one count, the edit of the replica whose id comes later",
      [wrote(at("z", 2, 9), rename("c", "z's")), wrote(at("y", 2, 9), rename("c", "y's"))],
      ["z's", "Ship v1"]
    ],
    [
      "passes over an edit that names a card gone before it, and goes on",
      [
        wrote(at("z", 0, 1), [{ op: "remove", path: "/cards/c" }]),
        wrote(at("z", 0, 2), rename("c", "gone")),
        wrote(at("z", 0, 3), rename("d", "Dee"))
      ],
      ["none", "Dee"]
    ],
    [
      "starts from the snapshot, whatever was edited before it",
      [
        wrote(at("z", 0, 1), rename("c", "before")),
        snapshot(at("z", 0, 5), other("kept")),
        wrote(at("z", 0, 6), rename("d", "after"))
      ],
      ["c kept", "after"]
    ],
    [
      "starts from the newest of two snapshots, though the log took it first",
      [snapshot(at("z", 0, 7), other("newer")), snapshot(at("z", 0, 5), other("older"))],
      ["c newer", "d newer"]
    ],
    [
      "passes over a snapshot it can't read, to the one before it, and has every edit since that one",
      [
        snapshot(at("z", 0, 5), other("older")),
        wrote(at("z", 0, 6), rename("d", "after")),
        snapshot(at("z", 0, 7), { model: { cards: "none" }, look: Look.standard }),
        snapshot(at("z", 0, 8), "not a snapshot")
      ],
      ["c older", "after"]
    ],
    [
      "starts as it was made where it can read no snapshot",
      [wrote(at("z", 0, 1), rename("c", "Sea")), snapshot(at("z", 0, 7), "not a snapshot")],
      ["Sea", "Ship v1"]
    ]
  ]
  for (const [says, writes, [c, d]] of cases) {
    it.effect(says, () =>
      Effect.gen(function*() {
        const { model } = yield* (yield* opened(writes)).state
        expect([nameIn(model, "c") ?? "none", nameIn(model, "d")]).toEqual([c, d])
      }).pipe(Effect.scoped, Effect.provide(inMemory)))
  }

  it.effect("has a snapshot's look, and the looks patched since", () =>
    Effect.gen(function*() {
      const look = Look.merge(Look.standard, { light: { accent: "#aa0000", text: "#7a1fa2" } })
      const a = yield* opened([
        snapshot(at("z", 0, 5), { model: initial, look }),
        restyled(at("z", 0, 6), accent("#00aa00"))
      ])
      const { light } = (yield* a.state).look
      expect([light["accent"], light["text"], light["canvas"]]).toEqual([
        "#00aa00",
        "#7a1fa2",
        Look.standard.light["canvas"]
      ])
    }).pipe(Effect.scoped, Effect.provide(inMemory)))
})

describe("the page, as a document is replayed", () => {
  it.effect("is asked of each edit in the order of their times, as its author's, with what it would leave", () =>
    Effect.gen(function*() {
      const asked: Array<Board.Change<Kanban>> = []
      const a = yield* opened([
        wrote(at("z", 0, 5), rename("d", "5"), "robot"),
        restyled(at("z", 0, 4), accent("#aa0000")),
        wrote(at("z", 0, 3), rename("d", "3"), "undo"),
        wrote(at("z", 0, 2), rename("d", "2"), "fix"),
        wrote(at("z", 0, 1), rename("d", "1"), "agent:ada"),
        wrote(at("z", 0, 6), rename("nobody", "6"))
      ], { accept: (change) => Effect.as(Effect.sync(() => asked.push(change)), Board.accepted) })
      const told = Array.map(asked, (c) => [
        c.target,
        c.by,
        c.target === "model" ? nameIn(c.next, "d") : c.next.light["accent"]
      ])
      // An author no board knows is the user; the last edit names no card, so there is nothing to ask.
      expect(told).toEqual([
        ["model", "agent:ada", "1"],
        ["model", "fix", "2"],
        ["model", "undo", "3"],
        ["look", "user", "#aa0000"],
        ["model", "user", "5"]
      ])
      expect(asked[1]?.patch).toEqual(rename("d", "2"))
      const { look, model } = yield* a.state
      expect([nameIn(model, "d"), look.light["accent"]]).toEqual(["5", "#aa0000"])
    }).pipe(Effect.scoped, Effect.provide(inMemory)))

  it.effect("has its no kept: the edit is passed over, and those after it are asked without it", () =>
    Effect.gen(function*() {
      // Doing holds two at most: c is there, a comes, b is one too many till c has left.
      const a = yield* opened([
        wrote(at("z", 0, 1), put("a", "doing")),
        wrote(at("z", 0, 2), put("b", "doing")),
        wrote(at("z", 0, 3), put("c", "done")),
        wrote(at("z", 0, 4), put("e", "doing"))
      ], { accept: (c) => Effect.succeed(accept(c)) })
      expect(Array.map((yield* a.state).model.cards, (c) => `${c.id} ${c.column}`)).toEqual([
        "a doing",
        "b todo",
        "e doing",
        "c done",
        "d done"
      ])
    }).pipe(Effect.scoped, Effect.provide(inMemory)))
})

describe("a document's events compacted", () => {
  const edit = (hlc: Board.Hlc): BoardEventLog.DiagramEvent => ({
    _tag: "ModelPatched",
    payload: { documentId: "kanban", hlc, patch: [] }
  })
  const shot = (hlc: Board.Hlc): BoardEventLog.DiagramEvent => ({
    _tag: "SnapshotCompacted",
    payload: { documentId: "kanban", hlc, snapshot: null }
  })
  const cases: ReadonlyArray<
    readonly [string, ReadonlyArray<BoardEventLog.DiagramEvent>, ReadonlyArray<string>]
  > = [
    ["none are none", [], []],
    [
      "with no snapshot are all of them, by ms, then count, then replica",
      [edit(at("a", 1, 7)), edit(at("c", 0, 7)), edit(at("b", 9, 3)), edit(at("b", 0, 7))],
      ["b9@3", "b0@7", "c0@7", "a1@7"]
    ],
    [
      "are the newest snapshot and what came after it",
      [edit(at("a", 0, 9)), shot(at("b", 1, 7)), edit(at("c", 1, 7)), shot(at("a", 0, 3)), edit(at("a", 1, 7))],
      ["b1@7", "c1@7", "a0@9"]
    ],
    ["are the snapshot alone where nothing came after it", [shot(at("a", 0, 9)), edit(at("a", 5, 8))], ["a0@9"]]
  ]
  for (const [says, events, left] of cases) {
    it(says, () => expect(times(BoardEventLog.compact(events))).toEqual(left))
  }
})

describe("a board's clock, once it hears of another replica's time", () => {
  /** So many edits of the board's own at a ms, the first at count 0; then z's time; then the board's next edit, at `now`. */
  const cases: ReadonlyArray<
    readonly [string, readonly [ms: number, edits: number], Board.Hlc, number, string]
  > = [
    // The board stands at a0@5; hearing z4@9 puts it at a5@9, and the edit after it is one on.
    ["later than its own is past that", [5, 1], at("z", 4, 9), 6, "a6@9"],
    ["of its own ms and a higher count is past that count", [7, 2], at("z", 40, 7), 7, "a42@7"],
    ["of its own ms and a lower count is past its own", [7, 4], at("z", 1, 7), 7, "a5@7"],
    ["before its own is past its own", [8, 3], at("z", 9, 7), 8, "a4@8"],
    // Hearing puts it at a0@9, the wall's own time.
    ["as the wall has passed both is at the wall's", [5, 2], at("z", 3, 6), 9, "a1@9"],
    ["a minute ahead of the wall is past that", [900, 1], at("z", 4, 61_000), 1_000, "a6@61000"],
    ["more than a minute ahead stays at the wall's", [900, 1], at("z", 4, 61_001), 1_000, "a0@1000"],
    ["at a count of 65534 is past that", [900, 1], at("z", 65_534, 1_000), 1_000, "a65536@1000"],
    ["at a count of 65535 stays at the wall's", [900, 1], at("z", 65_535, 1_000), 1_000, "a0@1000"]
  ]
  for (const [says, [ms, edits], theirs, now, next] of cases) {
    it.effect(says, () =>
      Effect.gen(function*() {
        const a = yield* boardOn("a")
        yield* TestClock.adjust(ms)
        for (let i = 0; i < edits; i++) yield* a.board.edit(rename("a", `${i}`))
        yield* stored(a, edits)
        // Nothing changes, so that the board makes no commit of its own as it pulls.
        yield* wrote(theirs, [])
        yield* TestClock.adjust(now - ms)
        yield* sync(a.board)
        yield* a.board.edit(rename("a", "next"))
        expect(timeOf((yield* a.state).hlc)).toBe(next)
      }).pipe(Effect.scoped, Effect.provide(inMemory)))
  }

  it("a time in the log is no earlier than the epoch, its count a safe whole number", () => {
    const max = Number.MAX_SAFE_INTEGER
    const seen = Array.map(
      [
        at("a", 0, 0),
        at("a", max, 0),
        at("a", 0, 0.5),
        at("a", 0, -1),
        at("a", -1, 0),
        at("a", max + 1, 0),
        at("a", 0.5, 0)
      ],
      isHlc
    )
    expect(seen).toEqual([true, true, true, false, false, false, false])
  })
})
