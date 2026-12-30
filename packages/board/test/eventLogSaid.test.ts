/**
 * What a sync says of its work to whoever watches it (`Observe`): the edits it writes first, what it reads of other
 * replicas and how far their clocks are from the board's, the times its clock refuses, each replay, each write and a
 * log's compaction. The board stands at 1,000 ms, the clock not moving, so each step takes 0 ms.
 */
import type * as Board from "@effect-diagram/board/Board"
import * as Observe from "@effect-diagram/doc/Observe"
import * as Look from "@effect-diagram/scene/Look"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as EventJournal from "effect/eventlog/EventJournal"
import * as EventLog from "effect/eventlog/EventLog"
import * as Layer from "effect/Layer"
import * as Order from "effect/Order"
import * as TestClock from "effect/testing/TestClock"
import type { Kanban } from "./kanban.ts"
import { at, boardOn, type Disk, inMemory, logOn, put, rename, snapshot, stored, sync, until, wrote } from "./logs.ts"
import { accept, initial } from "./two-boards.ts"

const isSync = /*#__PURE__*/ Data.taggedEnum<Observe.Event>().$is("EventLogSync")

/** A recorder in effect for a test, and what a sync has said to it: all of it, or one kind. */
const recorder = (mask = Observe.ALL) =>
  Effect.map(Observe.make({ mask, capacity: 10_000 }), (sink) => {
    const all = () => Array.filter(Array.map(sink.snapshot(), (e) => e.event), isSync)
    return { sink, all, of: (op: string) => Array.filter(all(), (e) => e.op === op) }
  })
const NOW = 1_000

describe("a sync says", () => {
  it.effect("the edits it writes first, as one push and a write each; nothing where none is held", () =>
    Effect.gen(function*() {
      const { all, of, sink } = yield* recorder()
      const a = yield* boardOn("a")
      const b = yield* boardOn("b")
      yield* a.board.edit(rename("a", "one"))
      yield* a.board.edit(rename("a", "two"))
      yield* stored(a, 2)
      yield* Observe.withSink(sync(a.board), sink)
      expect(of("write")).toEqual(Array.replicate({ _tag: "EventLogSync", op: "write", entries: 1, ms: 0 }, 2))
      expect(of("push")).toEqual([{ _tag: "EventLogSync", op: "push", entries: 2, ms: 0 }])
      const said = all().length
      yield* Observe.withSink(sync(b.board), sink)
      expect(Array.map(Array.drop(all(), said), (e) => e.op)).toEqual(["pull", "replay"])
    }).pipe(Effect.scoped, Effect.provide(inMemory)))

  it.effect("what others wrote: how many, how old the newest, and how far their journal's clock is ahead", () =>
    Effect.gen(function*() {
      const { of, sink } = yield* recorder()
      const a = yield* boardOn("a")
      yield* TestClock.adjust(NOW)
      yield* a.board.edit(rename("a", "own"))
      yield* stored(a, 1)
      // The newest is neither the first nor the last the log took; its own edit, the newest of all, is none of them.
      for (const wallMs of [400, 900, 700]) yield* wrote(at("z", 0, wallMs), rename("c", `${wallMs}`))
      const journal = yield* (yield* EventLog.EventLog).entries
      const written = Array.map(journal, (e) => EventJournal.entryIdMillis(e.id))
      yield* Observe.withSink(sync(a.board), sink)
      // The board's clock stands at 1,000 ms as it reads them.
      const skewMs = Array.max(Array.isArrayNonEmpty(written) ? written : [globalThis.Number.NaN], Order.Number) - NOW
      expect(of("pull")).toEqual([{ _tag: "EventLogSync", op: "pull", entries: 3, lagMs: 100, skewMs }])
      expect(of("reject")).toEqual([])
    }).pipe(Effect.scoped, Effect.provide(inMemory)))

  const minute = 60_000
  const refused: ReadonlyArray<readonly [string, ReadonlyArray<Board.Hlc>, object | undefined]> = [
    ["none where one is a minute ahead", [at("z", 0, NOW + minute)], undefined],
    ["how many, and how far the furthest is ahead of the wall", [
      at("z", 0, NOW + minute + 1),
      at("y", 0, NOW + minute + 30),
      at("x", 0, NOW + minute + 7),
      at("z", 1, 5)
    ], { entries: 3, skewMs: minute + 30 }],
    ["one for its count alone, with no distance to say", [at("z", 0xffff, 5), at("y", 0xfffe, 5)], { entries: 1 }]
  ]
  for (const [says, times, said] of refused) {
    it.effect(`the times its clock refuses: ${says}`, () =>
      Effect.gen(function*() {
        const { of, sink } = yield* recorder()
        const a = yield* boardOn("a")
        yield* TestClock.adjust(NOW)
        for (const time of times) yield* wrote(time, [])
        yield* Observe.withSink(sync(a.board), sink)
        expect(of("reject")).toEqual(said === undefined ? [] : [{ _tag: "EventLogSync", op: "reject", ...said }])
        expect(Array.map(of("pull"), (e) => e.entries)).toEqual([times.length])
      }).pipe(Effect.scoped, Effect.provide(inMemory)))
  }

  it.effect("each replay: the edits it did again, and those passed over", () =>
    Effect.gen(function*() {
      const { of, sink } = yield* recorder()
      const options: Board.Options<Kanban> = { accept: (c) => Effect.succeed(accept(c)) }
      const a = yield* boardOn("a", options)
      // One before the snapshot, which is no edit; then one that lands, one the page refuses and one that names nobody.
      yield* wrote(at("z", 0, 1), rename("c", "before"))
      yield* snapshot(at("z", 0, 2), { model: initial, look: Look.standard })
      yield* wrote(at("z", 0, 3), put("a", "doing"))
      yield* wrote(at("z", 0, 4), put("b", "doing"))
      yield* wrote(at("z", 0, 5), rename("nobody", "x"))
      yield* wrote(at("z", 0, 6), rename("d", "Dee"))
      yield* Observe.withSink(sync(a.board), sink)
      expect(of("replay")).toEqual([{ _tag: "EventLogSync", op: "replay", entries: 4, conflicts: 2, ms: 0 }])
    }).pipe(Effect.scoped, Effect.provide(inMemory)))

  it.effect("a write the log refused, and no write", () => {
    const disk: Disk = { does: "refuse" }
    return Effect.gen(function*() {
      const { of, sink } = yield* recorder()
      const a = yield* boardOn("a")
      yield* a.board.edit(rename("a", "one"))
      yield* stored(a, 1)
      yield* Observe.withSink(sync(a.board), sink)
      expect([of("write"), of("reject")]).toEqual([[], [{ _tag: "EventLogSync", op: "reject", entries: 1, ms: 0 }]])
      expect(yield* until(Effect.map(a.state, (s) => s.model.cards[0]?.name === initial.cards[0]?.name))).toBe(true)
    }).pipe(Effect.scoped, Effect.provide(Layer.unwrap(Effect.sync(() => logOn(disk)))))
  })

  it.effect("what a compaction keeps of the document: the newest snapshot and the edits after it", () =>
    Effect.gen(function*() {
      const { of, sink } = yield* recorder()
      yield* boardOn("a")
      for (const wallMs of [1, 2, 3]) yield* wrote(at("z", 0, wallMs), rename("c", `${wallMs}`))
      yield* snapshot(at("z", 0, 4), { model: initial, look: Look.standard })
      yield* wrote(at("z", 0, 5), rename("d", "5"))
      const log = yield* EventLog.EventLog
      yield* Observe.withSink(log.replay(), sink)
      expect(of("compact")).toEqual([{ _tag: "EventLogSync", op: "compact", entries: 2, ms: 0 }])
    }).pipe(Effect.scoped, Effect.provide(inMemory)))

  it.effect("nothing to one who asks for wide events alone", () =>
    Effect.gen(function*() {
      const { all, sink } = yield* recorder(Observe.WIDE)
      const a = yield* boardOn("a")
      yield* a.board.edit(rename("a", "one"))
      yield* stored(a, 1)
      yield* wrote(at("z", 0, 9), rename("c", "Sea"))
      yield* Observe.withSink(sync(a.board), sink)
      expect([all(), sink.snapshot().length > 0]).toEqual([[], true])
    }).pipe(Effect.scoped, Effect.provide(inMemory)))
})
