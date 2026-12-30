/**
 * Changes that meet. The page's `accept` holds one while another lands, or a drawing holds it: each change lands whole on
 * the document as it then is, or is refused; what is told and stored comes in version order; and a change interrupted
 * anywhere leaves a board that agrees with itself and takes the next one.
 */
import * as Board from "@effect-diagram/board/Board"
import * as Look from "@effect-diagram/scene/Look"
import * as Text from "@effect-diagram/text/Text"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Context from "effect/Context"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as Layer from "effect/Layer"
import * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import {
  edits,
  type Gate,
  gate,
  holding,
  isEdited,
  isRefused,
  kanban,
  MOVE,
  move,
  named,
  relook,
  RENAME,
  rename,
  RETITLE,
  retitle,
  run,
  START,
  within
} from "./changes.ts"
import { measured } from "./fixtures.ts"
import type { Kanban } from "./kanban.ts"

/** A change begun, and waiting in the gate it meets. */
const begun = <A, E>(change: Effect.Effect<A, E>, held: Gate) =>
  Effect.tap(Effect.forkChild(Effect.exit(change)), () => Deferred.await(held.entered))
const go = (held: Gate) => Deferred.succeed(held.release, undefined)

/** The counted measure, each drawing waiting in the first of `stops`, taken off it, while there is one. */
const stalling = Effect.gen(function*() {
  const inner = yield* Effect.provide(Text.TextMetrics, measured)
  const stops: Array<Gate> = []
  const service = Text.TextMetrics.of({
    prepare: (fonts) =>
      Effect.suspend(() => {
        const held = stops.shift()
        if (held === undefined) return inner.prepare(fonts)
        return Deferred.succeed(held.entered, undefined).pipe(
          Effect.andThen(Deferred.await(held.release)),
          Effect.andThen(inner.prepare(fonts))
        )
      })
  })
  /** The next drawing waits in the gate given back. */
  const stop = Effect.tap(gate, (held) => Effect.sync(() => stops.push(held)))
  return { service, stop }
})

describe("two changes at once", () => {
  it.effect("made against one version: the first to land stands, the other is refused, saying what landed", () =>
    run(Effect.gen(function*() {
      const slow = yield* gate
      const { board, events, state } = yield* kanban({ accept: holding({ [RENAME]: slow }) })
      const a = yield* begun(board.edit(rename("Doing"), { base: 0 }), slow)
      expect(yield* board.edit(move("done"), { base: 0 })).toBe(1)
      yield* go(slow)
      expect(Exit.isFailure(yield* Fiber.join(a))).toBe(true)
      expect(slow.asked).toBe(1)
      expect([named((yield* state).model), (yield* state).version]).toEqual([{ ...START, column: "done" }, 1])
      const told = yield* events
      expect(Array.map(told, (e) => e._tag)).toEqual(["Edited", "Drawn", "Refused"])
      expect(Array.flatMap(told, (e) => (isRefused(e) ? Array.map(e.problems, (p) => p.message) : []))).toEqual([
        "made against version 0; version 1 landed while it was checked"
      ])
    })))

  it.effect("made against the document as it is: both land, the second asked again on the first's", () =>
    run(Effect.gen(function*() {
      const slow = yield* gate
      const asked: Array<string | undefined> = []
      const { board, events, state } = yield* kanban({
        accept: (change) => {
          if (change.target === "model" && change.patch[0]?.path === RENAME) asked.push(named(change.next).column)
          return holding({ [RENAME]: slow })(change)
        }
      })
      const a = yield* begun(board.edit(rename("Doing")), slow)
      expect(yield* board.edit(move("done"))).toBe(1)
      yield* go(slow)
      expect(yield* Fiber.join(a)).toEqual(Exit.succeed(2))
      // Asked of a board with the card in Todo, then of one with it in Done.
      expect(asked).toEqual(["todo", "done"])
      expect(named((yield* state).model)).toEqual({ todo: "Doing", column: "done", title: "Write the docs" })
      expect(edits(yield* events)).toEqual(["1 user", "2 user"])
    })))

  it.effect("a function of the model is asked again for the model as it then is", () =>
    run(Effect.gen(function*() {
      const slow = yield* gate
      const { board, state } = yield* kanban({ accept: holding({ [RETITLE]: slow }) })
      const louder = (m: Kanban): Kanban => ({
        ...m,
        cards: Array.map(m.cards, (c) => (c.id === "docs" ? { ...c, name: `${c.name} in ${c.column}` } : c))
      })
      const a = yield* begun(board.update(louder), slow)
      yield* board.edit(move("done"))
      yield* go(slow)
      yield* Fiber.join(a)
      expect(named((yield* state).model).title).toBe("Write the docs in done")
    })))

  it.effect("an undo that waits as another change lands takes back that one, the newest", () =>
    run(Effect.gen(function*() {
      const slow = yield* gate
      const { board, state } = yield* kanban({
        accept: (change) => change.by === "undo" ? holding({ [RETITLE]: slow })(change) : Effect.succeed(Board.accepted)
      })
      yield* board.edit(retitle("a"))
      const undo = yield* begun(board.undo, slow)
      yield* board.edit(move("done"))
      yield* go(slow)
      yield* Fiber.join(undo)
      const s = yield* state
      expect([named(s.model), s.version]).toEqual([{ ...START, title: "a" }, 3])
    })))

  it.effect("a new width as a change waits: the change lands drawn for that width", () =>
    run(Effect.gen(function*() {
      const slow = yield* gate
      const { board, state } = yield* kanban({ accept: holding({ [RETITLE]: slow }) })
      const a = yield* begun(board.edit(retitle("a"), { base: 0 }), slow)
      yield* board.resize(300)
      yield* go(slow)
      expect(yield* Fiber.join(a)).toEqual(Exit.succeed(1))
      const s = yield* state
      const fresh = yield* kanban({ width: 300 }, s.model)
      expect([s.width, s.scene]).toEqual([300, (yield* fresh.state).scene])
    })))

  it.effect("a change as a new width is drawn: the drawing is of the change, at that width", () =>
    run(Effect.gen(function*() {
      const { service, stop } = yield* stalling
      const { board, events, state } = yield* kanban().pipe(Effect.provideService(Text.TextMetrics, service))
      const held = yield* stop
      const resized = yield* begun(board.resize(300), held)
      expect(yield* board.edit(retitle("a"))).toBe(1)
      expect((yield* state).width).toBe(640)
      yield* go(held)
      yield* Fiber.join(resized)
      const s = yield* state
      const fresh = yield* kanban({ width: 300 }, s.model)
      expect([named(s.model).title, s.version, s.width, s.scene]).toEqual(["a", 1, 300, (yield* fresh.state).scene])
      expect(Array.map(yield* events, (e) => e._tag)).toEqual(["Edited", "Drawn", "Drawn"])
    })))

  it.effect("a newer width ends the drawing of the one before", () =>
    run(Effect.gen(function*() {
      const { service, stop } = yield* stalling
      const { board, events, state } = yield* kanban().pipe(Effect.provideService(Text.TextMetrics, service))
      const older = yield* stop
      const first = yield* begun(board.resize(300), older)
      const newer = yield* stop
      const second = yield* begun(board.resize(400), newer)
      // The first is over though its drawing was never let go.
      expect(yield* within(Fiber.join(first))).toBe(true)
      yield* go(older)
      yield* go(newer)
      yield* Fiber.join(second)
      expect([(yield* state).width, Array.map(yield* events, (e) => e._tag)]).toEqual([400, ["Drawn"]])
    })))

  it.effect("a new theme as a change waits: the change lands drawn in it", () =>
    run(Effect.gen(function*() {
      const slow = yield* gate
      const theme = Context.get(yield* Layer.build(Look.layerTheme(Look.standard)), Look.ThemeService)
      const { board, settle, state } = yield* kanban({ accept: holding({ [RETITLE]: slow }) }).pipe(
        Effect.provideService(Look.ThemeService, theme)
      )
      const a = yield* begun(board.edit(retitle("a")), slow)
      yield* SubscriptionRef.set(theme.current, Look.print)
      yield* Stream.runHead(Stream.filter(SubscriptionRef.changes(board.state), (s) => s.look === Look.print))
      yield* go(slow)
      expect(yield* Fiber.join(a)).toEqual(Exit.succeed(1))
      yield* settle
      const s = yield* state
      const fresh = yield* kanban({ look: Look.print }, s.model)
      expect([named(s.model).title, s.look, s.scene]).toEqual(["a", Look.print, (yield* fresh.state).scene])
    })))
})

describe("what is told and stored", () => {
  it.effect("a reader of the events hears each edit once, in version order, as two contend", () =>
    run(Effect.gen(function*() {
      const a = yield* gate
      const b = yield* gate
      const { board } = yield* kanban({ accept: holding({ [RENAME]: a, [MOVE]: b }) })
      const heard = yield* Effect.forkChild(
        board.events.pipe(Stream.filter(isEdited), Stream.take(2), Stream.runCollect),
        { startImmediately: true }
      )
      const first = yield* begun(board.edit(rename("Doing")), a)
      const second = yield* begun(board.edit(move("done")), b)
      yield* go(b)
      yield* Fiber.join(second)
      yield* go(a)
      yield* Fiber.join(first)
      expect(Array.map(yield* Fiber.join(heard), (e) => [e.version, e.patch])).toEqual([
        [1, move("done")],
        [2, rename("Doing")]
      ])
    })))

  it.effect("a reader's events end as the board closes", () =>
    run(Effect.gen(function*() {
      const scope = yield* Scope.make()
      const { board } = yield* kanban().pipe(Scope.provide(scope))
      const heard = yield* Effect.forkChild(Stream.runCollect(board.events), { startImmediately: true })
      yield* board.edit(retitle("a"))
      yield* Effect.yieldNow
      yield* Scope.close(scope, Exit.void)
      expect(Array.map(yield* Fiber.join(heard), (e) => e._tag)).toEqual(["Edited", "Drawn"])
    })))

  it.effect("a reader 256 events behind holds the next change back whole, till it reads on or goes", () =>
    run(Effect.gen(function*() {
      const { board, state } = yield* kanban()
      const reader = yield* Effect.forkChild(Stream.runForEach(board.events, () => Effect.never), {
        startImmediately: true
      })
      yield* Effect.yieldNow
      // Each change tells two events; the reader took the first, so 256 wait once the 129th tells its first.
      for (let i = 1; i <= 128; i++) yield* board.restyle(relook(`${i}`))
      const last = yield* Effect.forkChild(board.restyle(relook("129")))
      expect(yield* within(Fiber.join(last), 500)).toBe(false)
      const next = yield* Effect.forkChild(board.restyle(relook("130")))
      expect(yield* within(Fiber.join(next), 500)).toBe(false)
      expect([(yield* state).version, (yield* state).look.name]).toEqual([129, "129"])
      yield* Fiber.interrupt(next)
      expect((yield* board.snapshot).version).toBe(129)
      yield* Fiber.interrupt(reader)
      expect(yield* Fiber.join(last)).toBe(129)
      expect(yield* board.restyle(relook("131"))).toBe(130)
    })))

  /** A store that appends once `open` is let go, and what it has. */
  const store = Effect.gen(function*() {
    const open = yield* Deferred.make<void>()
    const kept: Array<Board.Entry> = []
    const service = Board.Persistence.of({
      append: (entry) => Effect.andThen(Deferred.await(open), Effect.sync(() => void kept.push(entry))),
      entries: Stream.empty
    })
    return { open, kept, service }
  })

  it.effect("a store gets each change that landed, with its clock, what it changed and by whom, and none refused", () =>
    run(Effect.gen(function*() {
      const { kept, open, service } = yield* store
      yield* Deferred.succeed(open, undefined)
      yield* Effect.scoped(Effect.gen(function*() {
        const { board } = yield* kanban({ replica: "r1" })
        yield* board.edit(rename("Doing"), { by: "agent:ada" })
        yield* Effect.flip(board.edit([{ op: "replace", path: "/cards/nobody/column", value: "done" }]))
        yield* board.restyle(relook("mine"))
        yield* board.undo
      })).pipe(Effect.provideService(Board.Persistence, service))
      const hlc = (logical: number) => ({ wallMs: 0, logical, replicaId: "r1" })
      expect(kept).toEqual([
        { hlc: hlc(1), patch: rename("Doing"), target: "model", by: "agent:ada" },
        { hlc: hlc(2), patch: relook("mine"), target: "look", by: "user" },
        { hlc: hlc(3), patch: relook(Look.standard.name), target: "look", by: "undo" }
      ])
    })))

  it.effect("a slow store holds no change back, and has every one, in order, once the board has closed", () =>
    run(Effect.gen(function*() {
      const { kept, open, service } = yield* store
      const scope = yield* Scope.make()
      const { board } = yield* kanban().pipe(Scope.provide(scope), Effect.provideService(Board.Persistence, service))
      for (const name of ["a", "b", "c"]) yield* board.edit(retitle(name))
      expect(kept).toEqual([])
      const closing = yield* Effect.forkChild(Scope.close(scope, Exit.void))
      expect(yield* within(Fiber.join(closing), 200)).toBe(false)
      yield* Deferred.succeed(open, undefined)
      yield* Fiber.join(closing)
      expect(Array.map(kept, (e) => e.patch)).toEqual([retitle("a"), retitle("b"), retitle("c")])
    })))

  it.effect("a store 256 changes behind holds the next one back till it has caught up", () =>
    run(Effect.gen(function*() {
      const { kept, open, service } = yield* store
      const { board, state } = yield* kanban().pipe(Effect.provideService(Board.Persistence, service))
      for (let i = 1; i <= 256; i++) yield* board.restyle(relook(`${i}`))
      const next = yield* Effect.forkChild(board.restyle(relook("257")))
      expect(yield* within(Fiber.join(next), 500)).toBe(false)
      expect((yield* state).version).toBe(256)
      yield* Deferred.succeed(open, undefined)
      expect(yield* Fiber.join(next)).toBe(257)
      expect(yield* within(Effect.repeat(Effect.yieldNow, { until: () => kept.length === 257 }))).toBe(true)
    })))
})

describe("a change interrupted", () => {
  /**
   * What it left: the version, the edits told, and whether the state agrees with the document and the screen with both;
   * then the version of the next change, made against the state's, and the card's name once that is undone.
   */
  const left = ({ board, events, state }: Effect.Success<ReturnType<typeof kanban>>) =>
    Effect.gen(function*() {
      const s = yield* state
      const { model, version } = yield* board.snapshot
      const agrees = version === s.version && model === s.model && s.canUndo === s.version > 0 &&
        board.viewAdapter.onScreen() === s.scene
      const told = edits(yield* events)
      const next = yield* board.edit(retitle("next"), { base: s.version })
      yield* board.undo
      return {
        landed: s.version,
        agrees,
        told,
        column: named(s.model).column,
        next,
        title: named((yield* state).model).title
      }
    })
  const NOTHING = { landed: 0, agrees: true, told: [], column: "todo", next: 1, title: "Write the docs" }
  const LANDED = { landed: 1, agrees: true, told: ["1 user"], column: "done", next: 2, title: "Write the docs" }

  it.effect("as the page is asked leaves nothing", () =>
    run(Effect.gen(function*() {
      const held = yield* gate
      const s = yield* kanban({ accept: holding({ [MOVE]: held }) })
      yield* Fiber.interrupt(yield* begun(s.board.edit(move("done")), held))
      expect(yield* left(s)).toEqual(NOTHING)
    })))

  it.effect("as it is drawn leaves nothing", () =>
    run(Effect.gen(function*() {
      const { service, stop } = yield* stalling
      const s = yield* kanban().pipe(Effect.provideService(Text.TextMetrics, service))
      const held = yield* stop
      yield* Fiber.interrupt(yield* begun(s.board.edit(move("done")), held))
      expect(yield* left(s)).toEqual(NOTHING)
    })))

  it.effect("after any number of turns leaves nothing, or all of it, stored too", () =>
    Effect.gen(function*() {
      const seen: Array<number> = []
      for (let turns = 0; turns <= 40; turns++) {
        yield* run(Effect.gen(function*() {
          const kept: Array<Board.Entry> = []
          const service = Board.Persistence.of({
            append: (entry) => Effect.sync(() => void kept.push(entry)),
            entries: Stream.empty
          })
          const was = yield* Effect.scoped(Effect.gen(function*() {
            const s = yield* kanban()
            const change = yield* Effect.forkChild(s.board.edit(move("done")))
            for (let turn = 0; turn < turns; turn++) yield* Effect.yieldNow
            yield* Fiber.interrupt(change)
            return yield* left(s)
          })).pipe(Effect.provideService(Board.Persistence, service))
          expect(was, `after ${turns} turns`).toEqual(was.landed === 0 ? NOTHING : LANDED)
          // The change if it landed, the next one and its undo.
          expect(kept.length, `after ${turns} turns`).toBe(was.landed + 2)
          seen.push(was.landed)
        }))
      }
      // The turns reach from before the change lands to after.
      expect(Array.dedupe(seen)).toEqual([0, 1])
    }))
})
