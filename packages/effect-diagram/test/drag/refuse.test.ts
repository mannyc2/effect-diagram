/**
 * A state the page refuses (contract C2, `Target.render` and `start`: a render that fails refuses the state it draws,
 * which the drag then never shows). Shown when its render fails, it gives way at once to the next nearest state, so a
 * drop never lands on it. A page's defect is never swallowed: a render that throws refuses its state as a failing one
 * does, and so does an `apply` that throws as the drag checks a state; the drag goes on, and the defect is logged with
 * its cause. An `apply` that throws at the drop ends the drag, the drop dying with the defect for its caller; so does
 * any other of the page's functions that throws in the drag's turn (`specAt` as a chain goes on, `keyOf` and `labelOf`
 * keying its states, a spec's own), the defect logged too.
 *
 * On the slider (`slider.ts`) between the stops 50, 150 and 250, pressed on the knob at 50, the pointer at 155: the
 * stop at 150 is nearest (5 px), shown, and its render refused; the next nearest is 250 (95 px; the start, 50, is 105).
 */
import { describe, expect, it } from "@effect/vitest"
import * as Drag from "effect-diagram/Drag"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Logger from "effect/Logger"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import { knobAt, pressAt, sample, sceneAt, type Slider, slider, stops } from "./slider.ts"

/** The defects a cause carries. */
const defectsOf = (cause: Cause.Cause<unknown>): ReadonlyArray<unknown> =>
  Array.flatMap(cause.reasons, (r) => (Cause.isDieReason(r) ? [r.defect] : []))

/** What an effect logs: each entry's level and the defects its cause carries. */
const logsOf = <A, E, R>(f: Effect.Effect<A, E, R>) =>
  Effect.gen(function*() {
    const seen: Array<{ readonly level: string; readonly defects: ReadonlyArray<unknown> }> = []
    const keep = Logger.layer([Logger.make((o) => void seen.push({ level: o.logLevel, defects: defectsOf(o.cause) }))])
    const out = yield* Effect.provide(f, keep)
    return [out, seen] as const
  })

/** Pressed at 50 and moved to 155, every render landed: the match there, and what a drop then lands on. */
const at155 = <R, E>(target: Drag.Target<Slider, Slider, R, E>) =>
  Effect.gen(function*() {
    const s = yield* Drag.start(target, pressAt(50))
    yield* s.move(sample(155, 1))
    const settled = yield* Stream.runHead(Stream.filter(s.previews, (p) => p.pointerSeq >= 1 && p.settled))
    return { matchId: Option.map(settled, (p) => p.matchId), drop: yield* s.drop }
  })

describe("Drag session: a state the page refuses", () => {
  it.effect("whose render fails gives way to the next nearest at once, and a drop never lands on it", () =>
    Effect.gen(function*() {
      // The render of 150 runs till the gate opens, then fails: the pointer is at 155 by then, 150 shown.
      const gate = yield* Deferred.make<void>()
      const target = slider({
        spec: () => stops(),
        render: (state) =>
          state.value === 150
            ? Effect.andThen(Deferred.await(gate), Effect.fail("150 is not drawn"))
            : Effect.succeed(sceneAt(state.value))
      })
      const s = yield* Drag.start(target, pressAt(50))
      yield* s.move(sample(155, 1))
      const shown = yield* Stream.runHead(Stream.filter(s.previews, (p) => p.pointerSeq >= 1))
      yield* Deferred.succeed(gate, undefined)
      const settled = yield* Stream.runHead(Stream.filter(s.previews, (p) => p.settled))
      expect({
        shown: Option.map(shown, (p) => p.matchId),
        settled: Option.map(settled, (p) => p.matchId),
        drop: yield* s.drop
      }).toEqual({
        shown: Option.some("value=150"),
        settled: Option.some("value=250"),
        drop: Option.some({ value: 250 })
      })
    }))

  it.effect("alone at its spec's root, whose render fails, is never shown nor dropped on", () =>
    Effect.gen(function*() {
      // The spec is the stop at 150 alone, guessed where its knob is drawn. Its render fails, first asked at the press;
      // then the pointer goes to 150 and rests there. Nothing shows, the start's scene stays, and a drop lands nothing.
      const target = slider({
        spec: () => Drag.state<Slider>({ value: 150 }, { guess: knobAt(150) }),
        render: (
          state
        ) => (state.value === 150 ? Effect.fail("150 is not drawn") : Effect.succeed(sceneAt(state.value)))
      })
      const s = yield* Drag.start(target, pressAt(50))
      yield* s.awaitSettled
      yield* s.move(sample(150, 1))
      yield* s.awaitSettled
      const p = yield* s.latest
      expect({ matchId: p.matchId, choice: p.choice, scene: p.scene, drop: yield* s.drop }).toEqual({
        matchId: "",
        choice: Option.none(),
        scene: sceneAt(50),
        drop: Option.none()
      })
    }))

  it.effect("whose render throws is refused as a failing one is, the drag going on, the defect logged", () =>
    Effect.gen(function*() {
      // The render of 150 throws when it is asked, before it is an effect: first asked as the nearest to the press
      // after the start, so refused before the pointer reaches 155.
      const thrown = new Error("150 throws")
      const target = slider({
        spec: () => stops(),
        render: (state) => {
          if (state.value === 150) throw thrown
          return Effect.succeed(sceneAt(state.value))
        }
      })
      const [out, logs] = yield* logsOf(at155(target))
      expect({ out, logs }).toEqual({
        out: { matchId: Option.some("value=250"), drop: Option.some({ value: 250 }) },
        logs: [{ level: "Error", defects: [thrown] }]
      })
    }))

  it.effect("whose apply throws as the drag checks it is refused, the drag going on, the defect logged", () =>
    Effect.gen(function*() {
      // apply throws for 150: first checked as the nearest to the press after the start, so refused before the
      // pointer reaches 155.
      const thrown = new Error("150 does not apply")
      const target = slider({
        spec: () => stops(),
        apply: (_state, action) => {
          if (action.value === 150) throw thrown
          return Option.some(action)
        }
      })
      const [out, logs] = yield* logsOf(at155(target))
      expect({ out, logs }).toEqual({
        out: { matchId: Option.some("value=250"), drop: Option.some({ value: 250 }) },
        logs: [{ level: "Error", defects: [thrown] }]
      })
    }))

  it.effect("whose apply throws at the drop ends the drag, the drop dying with the defect", () =>
    Effect.gen(function*() {
      // apply holds till the drop, then throws: at 155 the stop at 150 shows, and the drop checks it.
      let dropping = false
      const thrown = new Error("the drop does not apply")
      const target = slider({
        spec: () => stops(),
        apply: (_state, action) => {
          if (dropping) throw thrown
          return Option.some(action)
        }
      })
      const s = yield* Drag.start(target, pressAt(50))
      yield* s.move(sample(155, 1))
      yield* Stream.runHead(Stream.filter(s.previews, (p) => p.pointerSeq >= 1 && p.settled))
      dropping = true
      const dropped = Exit.match(yield* Effect.exit(s.drop), {
        onSuccess: (choice) => ({ choice }),
        onFailure: (cause) => ({ defects: defectsOf(cause) })
      })
      expect(dropped).toEqual({ defects: [thrown] })
    }))

  it.effect("whose spec throws as a chain goes on from it ends the drag, logged, the drop dying with the defect", () =>
    Effect.gen(function*() {
      // The stops chained: at 150 the drag goes on from 150, asking its spec, which throws.
      const thrown = new Error("no spec at 150")
      const target = slider({
        spec: (state) => {
          if (state.value === 150) throw thrown
          return Drag.withChaining(stops())
        }
      })
      const [dropped, logs] = yield* logsOf(Effect.gen(function*() {
        const s = yield* Drag.start(target, pressAt(50))
        yield* s.move(sample(150, 1))
        // The previews end with the drag.
        yield* Stream.runDrain(s.previews)
        return Exit.match(yield* Effect.exit(s.drop), {
          onSuccess: (choice) => ({ choice }),
          onFailure: (cause) => ({ defects: defectsOf(cause) })
        })
      }))
      expect({ dropped, logs }).toEqual({
        dropped: { defects: [thrown] },
        logs: [{ level: "Error", defects: [thrown] }]
      })
    }))
})
