/**
 * The board's bounds, and what waits on them (`internal/board/actor.ts`, `live.ts`). The mailbox holds 256 messages:
 * an input past them waits for room, and one interrupted as it waits is forgotten, so the board still settles; what the
 * mailbox's own fiber sends (an input from inside the drop's `accept`) and what a commit sends it (a rebase of the drag
 * in hand) never waits for room. The outbox holds 256 entries: a commit past them waits for the store, and the close
 * keeps every entry. A write that changes nothing is told to no reader, and the board keeps, of the services it was
 * made with, only those it draws with.
 *
 * The mailbox's fiber is held in the page's `accept` of a drop, or in the page's announcer as a drag's first words are
 * said, till a gate opens; the numbers are the bound's, by hand.
 */
import { describe, expect, it } from "@effect/vitest"
import * as A11y from "effect-diagram/A11y"
import * as Board from "effect-diagram/Board"
import * as Drag from "effect-diagram/Drag"
import type * as Patch from "effect-diagram/Patch"
import type * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing/text"
import * as Array from "effect/Array"
import * as Context from "effect/Context"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as Option from "effect/Option"
import * as Queue from "effect/Queue"
import * as Ref from "effect/Ref"
import * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { statusOf } from "../../../board/src/internal/board/actor.ts"
import { heldOf } from "../../../board/src/internal/stage/hand.ts"
import { carry, handPath, type Made, made } from "./flow.ts"

const ROOM = 256

const titled = (n: number): Patch.Patch => [{ op: "add", path: "/title", value: `t${n}` }]

/** A move of a pointer that holds nothing. */
const hovering = (seq: number): Board.Input => ({
  _tag: "Move",
  sample: Drag.sample({ x: 1, y: 1 }, seq, 0),
  pointer: 9
})

/** `n` inputs sent one after another, each once the one before it is in the mailbox. */
const sending = (m: Made, n: number) =>
  Effect.forEach(Array.makeBy(n, hovering), m.board.input, { concurrency: 1, discard: true })

/** A press held on b's middle, and b dragged to where its drop lands. */
const dragged = (m: Made) =>
  Effect.flatMap(m.state, (s) => {
    const path = handPath(s.scene)
    return Effect.as(carry(m, path), Option.getOrElse(Array.last(path), (): Scene.Point => ({ x: 0, y: 0 })))
  })
const release = (m: Made, at: Scene.Point) =>
  m.board.input({ _tag: "Up", sample: Drag.sample(at, 10_000, 0), pointer: 1 })

describe("the board's mailbox", () => {
  it.effect("an input past its room waits, and one interrupted as it waits is forgotten", () =>
    Effect.gen(function*() {
      const asked = yield* Deferred.make<void>()
      const gate = yield* Deferred.make<void>()
      const accept = () =>
        Deferred.succeed(asked, undefined).pipe(Effect.andThen(Deferred.await(gate)), Effect.as(Board.accepted))
      const m = yield* made({ accept })
      const at = yield* dragged(m)
      yield* release(m, at)
      yield* Deferred.await(asked)
      yield* sending(m, ROOM)
      expect(yield* Queue.size(m.live.mailbox)).toBe(ROOM)
      const waiting = yield* Effect.forkChild(m.board.input(hovering(0)), { startImmediately: true })
      yield* Effect.yieldNow
      expect(waiting.pollUnsafe()).toBeUndefined()
      // The drop the fiber handles, those in the mailbox, and the one that waits.
      expect((yield* statusOf(m.live)).pending).toBe(1 + ROOM + 1)
      yield* Fiber.interrupt(waiting)
      expect((yield* statusOf(m.live)).pending).toBe(1 + ROOM)
      const settling = yield* Effect.forkChild(m.settle, { startImmediately: true })
      yield* Effect.yieldNow
      expect(settling.pollUnsafe()).toBeUndefined()
      yield* Deferred.succeed(gate, undefined)
      yield* Fiber.join(settling)
      expect([(yield* statusOf(m.live)).pending, (yield* m.state).version]).toEqual([0, 1])
    }).pipe(Effect.scoped, Effect.provide(Testing.TestTextMetrics.layer())))

  it.effect("an input the drop's own accept sends never waits for room", () =>
    Effect.gen(function*() {
      const board = yield* Deferred.make<Made>()
      const accept = () =>
        Deferred.await(board).pipe(Effect.flatMap((m) => sending(m, ROOM + 50)), Effect.as(Board.accepted))
      const m = yield* made({ accept })
      yield* Deferred.succeed(board, m)
      const at = yield* dragged(m)
      yield* release(m, at)
      yield* m.settle
      expect([(yield* statusOf(m.live)).pending, (yield* m.state).version]).toEqual([0, 1])
    }).pipe(Effect.scoped, Effect.provide(Testing.TestTextMetrics.layer())))

  it.effect("a change that lands under a drag asks its rebase without waiting for room", () =>
    Effect.gen(function*() {
      const asked = yield* Deferred.make<void>()
      const gate = yield* Deferred.make<void>()
      const announcer = A11y.Announcer.of({
        announce: (_, o) =>
          o?.key === "drag" ? Effect.andThen(Deferred.succeed(asked, undefined), Deferred.await(gate)) : Effect.void
      })
      const m = yield* Effect.provideService(made(), A11y.Announcer, announcer)
      const [from = { x: 0, y: 0 }, ...rest] = handPath((yield* m.state).scene)
      const pointer = (_tag: "Down" | "Move", p: Scene.Point, seq: number) =>
        m.board.input({ _tag, sample: Drag.sample(p, seq, 0), pointer: 1 })
      yield* pointer("Down", from, 1)
      yield* Effect.forEach(rest, (p, i) => pointer("Move", p, i + 2), { concurrency: 1, discard: true })
      yield* Deferred.await(asked)
      yield* sending(m, ROOM - (yield* Queue.size(m.live.mailbox)))
      expect(yield* m.board.edit(titled(1))).toBe(1)
      expect([(yield* heldOf(m.live))?.baseVersion, (yield* Ref.get(m.live.actor)).rebasing]).toEqual([0, true])
      yield* Deferred.succeed(gate, undefined)
      yield* m.settle
      expect([(yield* heldOf(m.live))?.baseVersion, (yield* Ref.get(m.live.actor)).rebasing]).toEqual([1, false])
      expect((yield* m.state).interaction._tag).toBe("Dragging")
    }).pipe(Effect.scoped, Effect.provide(Testing.TestTextMetrics.layer())))
})

describe("the board's outbox", () => {
  it.effect("a commit past its room waits for the store, and the close keeps every entry", () =>
    Effect.gen(function*() {
      const gate = yield* Deferred.make<void>()
      const kept = yield* Ref.make<ReadonlyArray<Patch.Patch>>([])
      const store = Board.Persistence.of({
        append: (entry) => Effect.andThen(Deferred.await(gate), Ref.update(kept, (all) => [...all, entry.patch])),
        entries: Stream.empty
      })
      const scope = yield* Scope.make()
      const m = yield* made().pipe(Effect.provideService(Board.Persistence, store), Scope.provide(scope))
      const patches = Array.makeBy(ROOM + 3, titled)
      yield* Effect.forEach(Array.take(patches, ROOM), (p) => m.board.edit(p), { concurrency: 1, discard: true })
      const late = yield* Effect.forkChild(
        Effect.forEach(Array.drop(patches, ROOM), (p) => m.board.edit(p), { concurrency: 1 }),
        { startImmediately: true }
      )
      yield* Effect.yieldNow
      expect([late.pollUnsafe(), (yield* m.state).version]).toEqual([undefined, ROOM])
      yield* Deferred.succeed(gate, undefined)
      expect(yield* Fiber.join(late)).toEqual([ROOM + 1, ROOM + 2, ROOM + 3])
      yield* Scope.close(scope, Exit.void)
      expect(yield* Ref.get(kept)).toEqual(patches)
    }).pipe(Effect.provide(Testing.TestTextMetrics.layer())))
})

describe("the board's state", () => {
  it.effect("a write that changes nothing is told to no reader", () =>
    Effect.gen(function*() {
      const m = yield* made()
      const seen: Array<ReadonlyArray<string>> = []
      yield* Effect.forkChild(
        Stream.runForEach(SubscriptionRef.changes(m.board.state), (s) => Effect.sync(() => seen.push(s.selection))),
        { startImmediately: true }
      )
      yield* m.settle
      for (const selection of [["nodes/b"], ["nodes/b"], [], []]) yield* m.board.select(selection)
      yield* m.settle
      expect(seen).toEqual([[], ["nodes/b"], []])
    }).pipe(Effect.scoped, Effect.provide(Testing.TestTextMetrics.layer())))

  it.effect("the board draws with the services it names, and keeps no other", () =>
    Effect.gen(function*() {
      const store = Board.Persistence.of({ append: () => Effect.void, entries: Stream.empty })
      const feel = { ...(yield* Drag.Feel) }
      const m = yield* made().pipe(
        Effect.provideService(Board.Persistence, store),
        Effect.provideService(Drag.Feel, feel)
      )
      expect(Context.getOption(m.live.services, Board.Persistence)).toEqual(Option.none())
      expect(Context.get(m.live.services, Drag.Feel)).toBe(feel)
    }).pipe(Effect.scoped, Effect.provide(Testing.TestTextMetrics.layer())))
})
