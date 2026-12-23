/**
 * The five engine bugs the audit found in p4's session (`v2/p4-drag`), each a check the actor passes and an engine
 * broken just so fails, in one test: the broken engine is the real one with the fault planted from outside
 * (`plant.ts`) or, where the bug was p4's concurrency rather than a rule, a small stand-in with p4's shape (`p4.ts`). On the slider (`slider.ts`), every answer worked by hand.
 *
 * 1. Memory shared across fibers: a drop or a rebase read the memory, waited, and acted while moves on other fibers
 *    went on changing it. Swept over interleavings, the actor's drop answers the last preview's choice and a rebase
 *    racing a move answers the last sample; p4's shape fails some interleaving.
 * 2. The awaitSettled latch race: the renderer let waiters go after a move had cleared the flag they wait on, so a
 *    waiter returned with the move's render still to run.
 * 3. A status write storm: every move wrote the status, waking every waiter to find nothing changed.
 * 4. A match per coalesced point: p4 matched each point a host merged into a move, so a move that ends near the start
 *    showed a state its coalesced points passed, and the audit took that for a bug. Law 12 (`rateInvariance`, spec 04
 *    §4.1) asks for it: a 60 Hz move matches as the 120 Hz samples it merges would. The engine matched a move at its
 *    own point alone till m2-diagnose's phase 4 (`diagnosed-rigs.test.ts` COALESCED); that engine is the mutant now.
 * 5. A stale pre-rebase scene: renders after a rebase drew from the press's scene.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Drag from "effect-diagram/Drag"
import type * as Scene from "effect-diagram/Scene"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as Fiber from "effect/Fiber"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Stream from "effect/Stream"
import * as TxRef from "effect/TxRef"
import { latched, shared, type Starter } from "./p4.ts"
import { start as planted } from "./plant.ts"
import { pressAt, sample, sceneAt, type Slider, slider, stampOf, STOPS, stops } from "./slider.ts"

/** The real engine, as every caller gets it. */
const real: Starter = (target, options) => Drag.start(target, options)
/** The real engine, whoever waits for it to settle woken by each move too, as a status written every turn would. */
const wakeful: Starter = (target, options) =>
  Effect.gen(function*() {
    const moves = yield* TxRef.make(0)
    const session = yield* Drag.start(target, options)
    return {
      ...session,
      move: (sample) => Effect.andThen(session.move(sample), TxRef.update(moves, Number.increment)),
      awaitSettled: Effect.tx(Effect.andThen(TxRef.get(moves), session.awaitSettled))
    }
  })
/** The real engine, each render drawn from the press's scene, whatever scene the drag says to draw from. */
const fromPress: Starter = (target, options) =>
  Drag.start({ ...target, render: (state) => target.render(state, options.scene) }, options)

const turns = (n: number) => Effect.forEach(Array.range(1, n), () => Effect.yieldNow, { concurrency: 1, discard: true })

/** The slider's stops about its value: 50, 150 and 250; 60 and 160 once an edit moves it to 60. */
const stopsOf = (state: Slider): ReadonlyArray<number> => (state.value === 60 ? [60, 160] : STOPS)
const byValue = slider({ spec: (state) => stops(stopsOf(state)) })

/** Every pair of delays (in turns) two racing fibers wait before acting. */
const DELAYS = Array.flatMap(Array.range(0, 3), (a) => Array.map(Array.range(0, 3), (b) => [a, b] as const))

/** The delays at which a check fails, each run in a scope of its own. */
const failing = (check: (a: number, b: number) => Effect.Effect<boolean>) =>
  Effect.map(
    Effect.forEach(DELAYS, ([a, b]) => Effect.map(check(a, b), (ok) => (ok ? [] : [[a, b]])), { concurrency: 1 }),
    Array.flatten
  )

/** The first preview that answers sample `seq` or a later one. */
const answered = (s: Drag.Session<Slider>, seq: number) =>
  Stream.runHead(Stream.filter(s.previews, (p) => p.pointerSeq >= seq))

describe("p4's session bugs, held off by the actor", () => {
  it.effect("1. memory shared across fibers: a drop lands on the last preview's choice, whatever moves race it", () =>
    Effect.gen(function*() {
      // Moves between 150 and 250 on one fiber, a drop on another: the drop's answer is the last preview's choice.
      const check = (start: Starter) => (a: number, b: number) =>
        Effect.scoped(Effect.gen(function*() {
          const s = yield* start(byValue, pressAt(50))
          const moves = Effect.forEach([150, 250, 150, 250], (x, i) =>
            Effect.andThen(s.move(sample(x, i + 1)), Effect.yieldNow), { concurrency: 1, discard: true })
          const [, dropped] = yield* Effect.all([Effect.andThen(turns(a), moves), Effect.andThen(turns(b), s.drop)], {
            concurrency: 2
          })
          return Equal.equals(dropped, (yield* s.latest).choice)
        }))
      expect(yield* failing(check(real))).toEqual([])
      expect(yield* failing(check(shared(stopsOf)))).not.toEqual([])
    }))

  it.effect("1. memory shared across fibers: a rebase racing a move answers the last sample on the new state", () =>
    Effect.gen(function*() {
      // From 150 the pointer moves to 70 as an edit moves the slider to 60: from 60, at 70, its start (10 px off) shows.
      const check = (start: Starter) => (a: number, b: number) =>
        Effect.scoped(Effect.gen(function*() {
          const s = yield* start(byValue, pressAt(50))
          yield* s.move(sample(150, 1))
          yield* s.awaitSettled
          yield* Effect.all([
            Effect.andThen(turns(a), s.move(sample(70, 2))),
            Effect.andThen(turns(b), s.rebase({ value: 60 }, sceneAt(60)))
          ], { concurrency: 2 })
          yield* s.awaitSettled
          const p = stampOf(yield* s.latest)
          return p.pointerSeq === 2 && p.epoch === 1 && p.matchId === ""
        }))
      expect(yield* failing(check(real))).toEqual([])
      expect(yield* failing(check(shared(stopsOf)))).not.toEqual([])
    }))

  it.effect("2. the awaitSettled latch race: a waiter returns only once the last move's render has landed", () =>
    Effect.gen(function*() {
      // Whenever the move comes, once awaitSettled returns 150 is drawn: its knob's box starts at 145.
      const check = (start: Starter) => (a: number) =>
        Effect.scoped(Effect.gen(function*() {
          const s = yield* start(byValue, pressAt(50))
          yield* turns(a)
          yield* s.move(sample(150, 1))
          yield* s.awaitSettled
          const p = yield* s.latest
          return stampOf(p).shown === 150 && Equal.equals(p.scene, sceneAt(150))
        }))
      const failingAt = (start: Starter) =>
        Effect.map(
          Effect.forEach(Array.range(0, 5), check(start), { concurrency: 1 }),
          (oks) => Array.filter(oks, (ok) => !ok)
        )
      expect(yield* failingAt(real)).toEqual([])
      expect(yield* failingAt(latched(stopsOf))).not.toEqual([])
    }))

  it.effect("3. a status write storm: a move that changes no status wakes no waiter", () =>
    Effect.gen(function*() {
      // A render of 150 held back keeps the drag busy through five moves near the start; then it lands.
      const runs = (start: Starter) =>
        Effect.scoped(Effect.gen(function*() {
          const started = yield* Deferred.make<void>()
          const gate = yield* Deferred.make<void>()
          const target = slider({
            spec: () => stops([50, 150]),
            render: (state) =>
              state.value === 150
                ? Effect.andThen(Deferred.succeed(started, undefined), Effect.as(Deferred.await(gate), sceneAt(150)))
                : Effect.succeed(sceneAt(state.value))
          })
          const s = yield* start(target, pressAt(50))
          yield* Deferred.await(started)
          let attempts = 0
          const waiter = yield* Effect.forkChild(Effect.tx(Effect.gen(function*() {
            attempts = (yield* Effect.Transaction).attempt
            yield* s.awaitSettled
          })))
          yield* turns(10)
          for (let seq = 1; seq <= 5; seq++) {
            yield* s.move(sample(50 + 4 * seq, seq))
            yield* answered(s, seq)
            // A waiter woken runs again before the next move.
            yield* turns(10)
          }
          yield* Deferred.succeed(gate, undefined)
          yield* Fiber.join(waiter)
          return attempts
        }))
      // Its first run found the drag busy; the render landing woke it once, and nothing else did.
      expect(yield* runs(real)).toBe(2)
      expect(yield* runs(wakeful)).toBeGreaterThan(2)
    }))

  it.effect("4. a match per coalesced point: a move is matched at each point a host merged into it, then at its own, as the samples would be; they feed the velocity too", () =>
    Effect.gen(function*() {
      const moved = (start: Starter) =>
        Effect.scoped(Effect.gen(function*() {
          const s = yield* start(slider({ spec: () => stops() }), pressAt(50))
          // The host merged the pointer's pass at 140 into a move that ends at 97, 8 ms later.
          yield* s.move({ at: { x: 97, y: 50 }, t: 32, seq: 1, coalesced: [{ at: { x: 140, y: 50 }, t: 24 }] })
          yield* s.awaitSettled
          const p = yield* s.latest
          // To a millionth of a px a ms, -0 read as 0.
          const v = (n: number) => Number.round(n, 6) || 0
          return { ...stampOf(p), velocity: { x: v(p.velocity.x), y: v(p.velocity.y) } }
        }))
      // Matched at 140 first, 150 shows from there (10 px off, the start's 90), and at 97 holds: 53 - 47 is under 8, as
      // the two samples sent apart show (law 12). The velocity is the slope at the newest of the parabola through the
      // press and the move's two points, x = 50 + 10.59375 t - 0.28515625 t² (50 at 0 ms, 140 at 24, 97 at 32):
      // 10.59375 - 0.5703125 × 32 px a ms.
      expect(yield* moved(real)).toEqual({
        pointerSeq: 1,
        epoch: 0,
        matchId: "value=150",
        choice: 150,
        shown: 150,
        velocity: { x: -7.65625, y: 0 }
      })
      // Matched at 97 alone, the move never sees the stop it passed: there the start's stop is 47 px off and 150's 53.
      // Its velocity is the line's through the press and 97: 47 px in 32 ms.
      expect(yield* moved(planted({ uncoalesced: true }))).toEqual({
        pointerSeq: 1,
        epoch: 0,
        matchId: "",
        velocity: { x: 1.46875, y: 0 }
      })
    }))

  it.effect("5. a stale pre-rebase scene: every render after a rebase draws from the rebase's scene", () =>
    Effect.gen(function*() {
      const drawn = (start: Starter) =>
        Effect.scoped(Effect.gen(function*() {
          const froms: Array<{ readonly value: number; readonly from: Scene.Scene }> = []
          const target = slider({
            spec: (state) => stops(stopsOf(state)),
            render: (state, from) => {
              froms.push({ value: state.value, from })
              return Effect.succeed(sceneAt(state.value))
            }
          })
          const s = yield* start(target, pressAt(50))
          yield* s.move(sample(150, 1))
          yield* s.awaitSettled
          const before = froms.length
          const edited = sceneAt(60)
          yield* s.rebase({ value: 60 }, edited)
          yield* s.awaitSettled
          const after = Array.drop(froms, before)
          return {
            values: Array.sort(Array.map(after, (r) => r.value), Order.Number),
            fromEdited: Array.every(after, (r) => r.from === edited)
          }
        }))
      // From 60 the only stop to draw is 160 (60 is the start, drawn already).
      expect(yield* drawn(real)).toEqual({ values: [160], fromEdited: true })
      expect(yield* drawn(fromPress)).toEqual({ values: [160], fromEdited: false })
    }))

  it.effect("a drag with no fault planted is the real one", () =>
    Effect.gen(function*() {
      const s = yield* planted({})(slider({ spec: () => stops() }), pressAt(50))
      yield* s.move(sample(140, 1))
      yield* s.awaitSettled
      expect(Option.map(Option.some(yield* s.latest), stampOf)).toEqual(
        Option.some({ pointerSeq: 1, epoch: 0, matchId: "value=150", choice: 150, shown: 150 })
      )
    }))
})
