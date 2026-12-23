/**
 * A change interrupted anywhere (in the page's `accept`, in its draw, waiting at its commit, just after it) leaves the
 * board consistent and taking changes (contract C4, spec 04 §3.3): the state agrees with the document (its version,
 * model and undo), the edits told with the versions landed, the screen shows the committed drawing, and the next change,
 * made against the state's version, lands on it and undoes. Checked against `v2/p4-board`'s commit split so that an
 * interrupt can fall between the document and the state (the wedge the survey inferred at land.ts:183-189).
 */
import { describe, expect, it } from "@effect/vitest"
import * as Testing from "effect-diagram/testing"
import * as Text from "effect-diagram/Text"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as Scope from "effect/Scope"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as TxPubSub from "effect/TxPubSub"
import type { Commit } from "../../../board/src/internal/board/live.ts"
import {
  edits,
  gate,
  holding,
  justAfter,
  type Made,
  made,
  MOVE,
  move,
  named,
  once,
  retitle,
  split,
  within
} from "./kit.ts"

/**
 * What an interrupted change left: the version landed; whether the state agrees with the document; the edits told;
 * whether the screen shows the committed drawing; then the version the next change, made against the state's version,
 * lands at, and the card's title once that change is undone.
 */
const afterwards = (m: Made) =>
  Effect.gen(function*() {
    const s = yield* SubscriptionRef.get(m.board.state)
    const doc = m.live.committed.value.doc
    const left = {
      landed: doc.version,
      state: s.version === doc.version && s.model === doc.model && s.canUndo === doc.history.done.length > 0,
      told: edits(yield* m.told),
      screen: m.board.viewAdapter.onScreen() === m.live.committed.value.drawn.scene
    }
    const next = yield* m.board.edit(retitle("next"), { base: s.version })
    yield* m.board.undo
    return { ...left, next, undone: named(m.live.committed.value.doc.model).title }
  })

/** What the board is left as when nothing landed, or when the change landed at version 1. */
const NOTHING = { landed: 0, state: true, told: [], screen: true, next: 1, undone: "Write the docs" }
const LANDED = { landed: 1, state: true, told: [1], screen: true, next: 2, undone: "Write the docs" }

/** In the page's `accept`, which never answers. */
const inAccept = Effect.gen(function*() {
  const held = yield* gate
  const m = yield* made({ accept: holding({ [MOVE]: held }) })
  const change = yield* Effect.forkChild(m.board.edit(move("done")), { startImmediately: true })
  yield* Deferred.await(held.entered)
  yield* Fiber.interrupt(change)
  return yield* afterwards(m)
})

/** In its draw: the text service, once armed, never answers. */
const inDraw = Effect.gen(function*() {
  const drawing = yield* Deferred.make<void>()
  const armed = { on: false }
  const fixed = Testing.TestTextMetrics.make()
  const stalling = Text.TextMetrics.of({
    prepare: (fonts) =>
      armed.on ? Effect.andThen(Deferred.succeed(drawing, undefined), Effect.never) : fixed.prepare(fonts)
  })
  const m = yield* Effect.provideService(made(), Text.TextMetrics, stalling)
  armed.on = true
  const change = yield* Effect.forkChild(m.board.edit(move("done")), { startImmediately: true })
  yield* Deferred.await(drawing)
  yield* Fiber.interrupt(change)
  armed.on = false
  return yield* afterwards(m)
})

/**
 * Waiting at its commit: a reader of the events that never reads, its queue one event deep and filled by a re-form's
 * `Drawn`, holds the commit's transaction. Whether the change was held there, and what it left.
 */
const atCommit = Effect.gen(function*() {
  const m = yield* made({}, { capacity: 1 })
  const reader = yield* Scope.make()
  yield* Effect.provideService(TxPubSub.subscribe(m.live.bus), Scope.Scope, reader)
  yield* m.board.resize(800)
  const change = yield* Effect.forkChild(m.board.edit(move("done")))
  const held = !(yield* within(Fiber.join(change)))
  yield* Fiber.interrupt(change)
  yield* Scope.close(reader, Exit.void)
  return { held, ...(yield* afterwards(m)) }
})

/** Where `plant` makes the commit wait (`once`): the change interrupted there. */
const interruptedIn = (plant: (wait: Effect.Effect<void>) => Commit) =>
  Effect.gen(function*() {
    const reached = yield* Deferred.make<void>()
    const m = yield* made({}, { commit: plant(once(reached)) })
    const change = yield* Effect.forkChild(m.board.edit(move("done")), { startImmediately: true })
    yield* Deferred.await(reached)
    yield* Fiber.interrupt(change)
    return yield* afterwards(m)
  })

/** p4's commit split, the wait in its gap: the document landed, the event and the state not yet. */
const p4Gap = (wait: Effect.Effect<void>): Commit => split(() => wait)

/** The change interrupted after each number of turns of the scheduler up to `turns`, on a fresh board each time. */
const sweep = (commit: Commit | undefined, turns: number) =>
  Effect.forEach(
    Array.range(0, turns),
    (k) =>
      Effect.scoped(Effect.gen(function*() {
        const m = yield* made({}, commit === undefined ? {} : { commit })
        const change = yield* Effect.forkChild(m.board.edit(move("done")))
        for (let turn = 0; turn < k; turn++) yield* Effect.yieldNow
        yield* Fiber.interrupt(change)
        return yield* afterwards(m)
      })),
    { concurrency: 1 }
  )

type Left = Effect.Success<ReturnType<typeof afterwards>>
const consistent = (left: Left) =>
  left.state && left.screen && left.told.length === left.landed && left.next === left.landed + 1

const run = <A, E>(f: Effect.Effect<A, E, Scope.Scope | Text.TextMetrics>) =>
  f.pipe(Effect.scoped, Effect.provide(Testing.fixedText()))

describe("a change interrupted mid-commit", () => {
  it.effect("in the page's accept, in its draw, or waiting at its commit: nothing landed, the board takes changes", () =>
    Effect.gen(function*() {
      expect(yield* run(inAccept)).toEqual(NOTHING)
      expect(yield* run(inDraw)).toEqual(NOTHING)
      expect(yield* run(atCommit)).toEqual({ held: true, ...NOTHING })
    }))

  it.effect("just after its commit: it landed, the state, the event and the screen with it; p4's gap left them behind", () =>
    Effect.gen(function*() {
      expect(yield* run(interruptedIn(justAfter))).toEqual(LANDED)
      // The document landed at 1 and the screen caught up, but the state still says 0 and no edit was told.
      expect(yield* run(interruptedIn(p4Gap))).toEqual({ ...LANDED, state: false, told: [] })
    }))

  it.effect("after any number of turns: the board agrees with itself; p4's gap, a turn wide, is found", () =>
    Effect.gen(function*() {
      const own = yield* run(sweep(undefined, 40))
      expect(Array.every(own, consistent)).toBe(true)
      // The sweep reaches past the commit: some change was interrupted before it, and some landed.
      expect([Array.some(own, (l) => l.landed === 0), Array.some(own, (l) => l.landed === 1)]).toEqual([true, true])
      const p4 = yield* run(sweep(p4Gap(Effect.yieldNow), 40))
      expect(Array.some(p4, (l) => !consistent(l))).toBe(true)
    }))
})
