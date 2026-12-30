/**
 * What a drag tells a recorder of each move, each drawing and its end (`Observe`), counted by hand.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Drag from "@effect-diagram/drag/Drag"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import type * as Scope from "effect/Scope"
import * as TestClock from "effect/testing/TestClock"
import { down, drawn, HELD, HOME, moved, near, nearest, placeDown, press, tray, walked } from "./places.ts"

const { $is: isEvent } = Data.taggedEnum<Observe.Event>()
const isDragFrame = isEvent("DragFrame")
const isEngineRound = isEvent("EngineRound")
const isWideEvent = isEvent("WideEvent")

const DESK = placeDown("desk", 100)
const SHED = placeDown("shed", 200)

/** Everything a drag told, from its press till its scope closed. */
const told = (drag: Effect.Effect<unknown, never, Scope.Scope>) =>
  Effect.gen(function*() {
    const recorder = yield* Observe.make({ mask: Observe.ALL })
    yield* Effect.scoped(drag).pipe(Observe.withSink(recorder))
    const events = Array.map(recorder.snapshot(), (entry) => entry.event)
    return {
      frames: Array.flatMap(events, (e) => isDragFrame(e) ? [[e.phase, near(e.x), near(e.y), e.state]] : []),
      rounds: Array.flatMap(events, (e) => isEngineRound(e) ? [[e.engine, e.phase, e.round, near(e.value)]] : []),
      ends: Array.flatMap(events, (e): ReadonlyArray<Record<string, unknown>> =>
        isWideEvent(e) ? [{ ok: e.ok, ms: e.ms, ...e.fields }] : [])
    }
  })

/** The desk takes 20 ms to draw, the shed 40. */
const slow = tray(() => nearest([HOME, DESK, SHED], { stickiness: 11 }), {
  render: (place) => Effect.as(Effect.sleep(place.at === "desk" ? 20 : 40), drawn(place))
})

describe("what a drag tells", () => {
  it.effect("whether each move started, switched, held or only trembled, and where", () =>
    Effect.gen(function*() {
      const { ends, frames, rounds } = yield* told(Effect.gen(function*() {
        const s = yield* Drag.start(tray(() => nearest([HOME, DESK], { stickiness: 11 })), press())
        yield* walked(s, [down(1), down(60), down(61), down(70)])
        yield* s.move({ ...Drag.sample(HELD, 5, 80), coalesced: [{ at: down(30), t: 72 }] })
        yield* s.drop
      }))
      expect(frames).toEqual([
        ["press", 106, 50, "start"],
        ["move", 106.8, 50.6, "start"],
        ["move", 154, 86, "switch"],
        ["move", 154.8, 86.6, "tremor"],
        ["move", 162, 92, "hold"],
        ["move", 106, 50, "switch"],
        ["drop", 106, 50, "none"]
      ])
      // Each switch is held by the stickiness of what switched.
      expect(Array.filter(rounds, ([engine]) => engine === "drag/feel")).toEqual([
        ["drag/feel", "switch", 2, 11],
        ["drag/feel", "switch", 5, 11]
      ])
      // Six batches, one of them of two points.
      expect(ends).toMatchObject([{ ok: true, outcome: "dropped", frames: 6, samples: 7, drops: 1, cancels: 0 }])
    }))

  it.effect("what a drawing costs, the newest counting three tenths", () =>
    Effect.gen(function*() {
      const { ends, rounds } = yield* told(Effect.andThen(Drag.start(slow, press()), TestClock.adjust(100)))
      expect(Array.filter(rounds, ([engine]) => engine === "drag/ewma")).toEqual([
        ["drag/ewma", "landed", 0, 20],
        ["drag/ewma", "landed", 1, 26]
      ])
      expect(ends).toMatchObject([{
        outcome: "closed",
        ms: 100,
        renders: 2,
        landed: 2,
        ewmaMs: 26,
        epoch: 0,
        budgetMs: 100
      }])
    }))

  it.effect("a drawing that failed, and one the end cut off", () =>
    Effect.gen(function*() {
      const target = tray(() => nearest([HOME, DESK, SHED]), {
        render: (place): Effect.Effect<ReturnType<typeof drawn>, string> =>
          place.at === "desk" ? Effect.fail("no room") : Effect.never
      })
      const { ends } = yield* told(Effect.andThen(Drag.start(target, press()), TestClock.adjust(10)))
      expect(ends).toMatchObject([{ renders: 2, landed: 0, refused: 1, abandoned: 1, preempted: 0, discarded: 0 }])
    }))

  it.effect("what was decided of an edit, into which epoch, of how many choices", () =>
    Effect.gen(function*() {
      const after = (decision: Drag.RebaseDecision) =>
        Effect.map(
          told(Effect.gen(function*() {
            const s = yield* Drag.start(tray(() => nearest([HOME, DESK, SHED])), press())
            yield* moved(s, down(90))
            yield* s.rebase(HOME, drawn(HOME), { decide: () => decision })
            yield* s.awaitSettled
          })),
          ({ ends, rounds }) => [
            ...Array.filter(rounds, ([engine]) => engine === "drag/rebase"),
            ...Array.map(ends, (end) => [end["ok"], end["outcome"], end["rebases"]])
          ]
        )
      expect(yield* after({ _tag: "Rebase", keep: [0, 1] })).toEqual([
        ["drag/rebase", "rebase", 1, 3],
        [true, "closed", 1]
      ])
      expect(yield* after({ _tag: "Regenerate" })).toEqual([["drag/rebase", "regenerate", 1, 3], [true, "closed", 1]])
      expect(yield* after({ _tag: "Abort" })).toEqual([["drag/rebase", "abort", 0, 3], [true, "aborted", 1]])
    }))
})
