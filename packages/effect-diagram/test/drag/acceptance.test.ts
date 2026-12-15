/**
 * Pieces of spec 04 §5's first box that no test held at runtime till m2-diagnose's phase 4, each through the public
 * `Drag`, every answer worked by hand: `closest`'s `lockPast`; `whenFar`'s band, its background on past `gapOut` and
 * off only inside `gapIn`; a `between` whose targets are off a line, weighed in their Delaunay triangles inside the
 * hull and on its nearest edge outside; the velocity's window and rest; the feel a layer gives (`Drag.layerFeel`),
 * its distances read in screen px at any zoom; the `VarySolver` a drag is given, the one it solves by, so the feel
 * laws run under `layerCobyla` (`../laws/drag-feel-real.test.ts`) run COBYLA; and `custom`, an operator of one's own,
 * held to the feel laws as the built-in ones are. On the slider (`slider.ts`), and on a puck drawn by hand on a board.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Camera from "effect-diagram/Camera"
import * as Drag from "effect-diagram/Drag"
import * as DragTesting from "effect-diagram/DragTesting"
import * as Scene from "effect-diagram/Scene"
import * as Units from "effect-diagram/Units"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import { makeEngine } from "../../../drag/src/internal/drag/engine.ts"
import type { Driver } from "../../../drag/src/internal/drag/feel/driver.ts"
import { feelWith } from "../../../drag/src/internal/drag/feel/suite.ts"
import { laws } from "../../../drag/src/internal/drag/feel/types.ts"
import { defaultKernel } from "../../../drag/src/internal/drag/kernel.ts"
import { cases } from "../feel/stops.ts"
import type { Starter } from "./p4.ts"
import { continuous, knobAt, moveTo, pressAt, sample, type Slider, slider, STOPS, stops } from "./slider.ts"

/** The real engine, as every caller gets it. */
const real: Starter = (target, options) => Drag.start(target, options)

/** `next` sent, once a preview answers it. */
const answered = <S, A>(s: Drag.Session<S, A>, next: Drag.PointerSample) =>
  Effect.andThen(s.move(next), Stream.runHead(Stream.filter(s.previews, (p) => p.pointerSeq >= next.seq)))

describe("closest({ lockPast }): the stop shown holds outright while the pointer is within lockPast of it", () => {
  // Pressed at 100, between the stops 110 and 130 with no stickiness, then moved to 106, 121 and 126.
  const matchIds = (start: Starter, lockPast: number | undefined) =>
    Effect.scoped(Effect.gen(function*() {
      const spec = Drag.closest(
        Array.map([110, 130], (value) => Drag.state<Slider>({ value }, { guess: knobAt(value) })),
        { stickiness: 0, lockPast }
      )
      const s = yield* start(slider({ spec: () => spec }), pressAt(100))
      return yield* Effect.forEach([[106, 1], [121, 2], [126, 3]] as const, ([x, seq]) =>
        Effect.map(moveTo(s, x, 50, seq), (p) => p.matchId), { concurrency: 1 })
    }))

  it.effect("holds 110 at 121, 11 px off and 130 only 9, as lockPast is 15; lets it go at 126, 16 px off", () =>
    Effect.gen(function*() {
      // At 106, 110 is nearer (4 px against 24). At 121, 130 is nearer (9 against 11) and would win with no
      // stickiness, but 110 is within 15 px, so it holds. At 126, 110 is 16 px off, past lockPast: 130 (4 px) wins.
      expect(yield* matchIds(real, 15)).toEqual(["value=110", "value=110", "value=130"])
      // Without lockPast each pick is the nearer, and so with the match's hold dropped (the kernel's `hysteresis`).
      expect(yield* matchIds(real, undefined)).toEqual(["value=110", "value=130", "value=130"])
      const holdless = makeEngine({ ...defaultKernel, hysteresis: false })
      expect(yield* matchIds(holdless, 15)).toEqual(["value=110", "value=130", "value=130"])
    }))
})

describe("whenFar({ gapIn, gapOut }): the background comes on past gapOut and goes off again only inside gapIn", () => {
  // Pressed at 100: the stop 150, with the start as the background past 40 px from it and till back within 20.
  const matchIds = (start: Starter) =>
    Effect.scoped(Effect.gen(function*() {
      const spec = Drag.state<Slider>({ value: 150 }, { guess: knobAt(150) }).pipe(
        Drag.whenFar(Drag.state<Slider>({ value: 100 }, { guess: knobAt(100) }), { gapIn: 20, gapOut: 40 })
      )
      const s = yield* start(slider({ spec: () => spec }), pressAt(100))
      return yield* Effect.forEach([[130, 1], [195, 2], [175, 3], [165, 4], [185, 5]] as const, ([x, seq]) =>
        Effect.map(moveTo(s, x, 50, seq), (p) => p.matchId), { concurrency: 1 })
    }))

  it.effect("shows the start from 45 px off the stop till back within 20, then the stop out to 40", () =>
    Effect.gen(function*() {
      // 150 is 20 px off at 130 (within gapOut: the stop), 45 at 195 (past it: the start, matched as ""), 25 at
      // 175 (outside gapIn: still the start), 15 at 165 (inside it: the stop) and 35 at 185 (within gapOut: still
      // the stop).
      expect(yield* matchIds(real)).toEqual(["value=150", "", "", "value=150", "value=150"])
      // With the match's hold dropped, the background turns at gapOut both ways: back at 175 already.
      const holdless = makeEngine({ ...defaultKernel, hysteresis: false })
      expect(yield* matchIds(holdless)).toEqual(["value=150", "", "value=150", "value=150", "value=150"])
    }))
})

/** A puck: a box on a board, where `at` says; a state a blend's join makes says what it mixed, and by how much. */
interface Puck {
  readonly at: Scene.Point
  readonly mix?: ReadonlyArray<readonly [string, number]> | undefined
}

const PUCK = "puck"

/** The puck drawn: a 10 × 10 box keyed `puck` centred on `at`, on a 400 × 400 board. */
const boardAt = (at: Scene.Point): Scene.Scene => ({
  ...Scene.empty(400, 400),
  marks: [{ _tag: "Rect", id: PUCK, role: "node", part: PUCK, x: at.x - 5, y: at.y - 5, width: 10, height: 10 }]
})

const nameOf = (at: Scene.Point): string => `${at.x},${at.y}`

/**
 * The four places a puck is blended between, each guessed where it is drawn: A (100, 100), B (300, 100), C (300, 200)
 * and D (100, 300). Their Delaunay triangles are ABC and ACD: the circle through A, B and C (about (200, 150), radius
 * 111.8) leaves D out, 180.3 from its centre, and the one through A, C and D (about (175, 200), radius 125) leaves B
 * out, 160.1 from it; the other diagonal fails, C lying 100 from the centre of the circle through A, B and D, inside
 * its radius of 141.4.
 */
const CORNERS: ReadonlyArray<Scene.Point> = [
  { x: 100, y: 100 },
  { x: 300, y: 100 },
  { x: 300, y: 200 },
  { x: 100, y: 300 }
]

/** A puck blended between the corners by a join that says what it mixed: the corners' weights, the puck between. */
const puck = Drag.target<Puck>({
  render: (state) => boardAt(state.at),
  specAt: () =>
    Drag.between(Array.map(CORNERS, (at) => Drag.state<Puck>({ at }, { guess: at })), {
      join: (_, weighted) => ({
        at: {
          x: Number.sumAll(Array.map(weighted, ([s, w]) => s.at.x * w)),
          y: Number.sumAll(Array.map(weighted, ([s, w]) => s.at.y * w))
        },
        mix: Array.map(weighted, ([s, w]) => [nameOf(s.at), w] as const)
      })
    }),
  keyOf: (state) => nameOf(state.at)
})

/** The pointer at (x, y) from the `seq`-th sample, then resting there ten more (160 ms, past `admitMs`): its mix. */
const mixAt = (s: Drag.Session<Puck>, x: number, y: number, seq: number) =>
  Effect.gen(function*() {
    yield* moveTo(s, x, y, seq)
    yield* Effect.forEach(
      Array.range(seq + 1, seq + 10),
      (k) => answered(s, Drag.sample({ x, y }, k, 16 * k)),
      { concurrency: 1, discard: true }
    )
    yield* s.awaitSettled
    return Option.getOrUndefined(Option.map((yield* s.latest).choice, (c) => c.mix))
  })

describe("between: barycentric in the Delaunay triangle the pointer falls in, on the hull's nearest edge outside it", () => {
  it.effect("mixes A, B and C at (250, 130) by 0.25, 0.45 and 0.3, D by nothing; A and B at (150, 60), 0.75 and 0.25", () =>
    Effect.scoped(Effect.gen(function*() {
      const s = yield* Drag.start(puck, {
        state: { at: { x: 200, y: 160 } },
        scene: boardAt({ x: 200, y: 160 }),
        part: PUCK,
        pointer: Drag.sample({ x: 200, y: 160 }, 0, 0)
      })
      // (250, 130) lies in ABC: 250 = 100a + 300(b + c) and 130 = 100(a + b) + 200c give a = 0.25 and c = 0.3, so
      // b = 0.45. The other diagonal would weigh it in ABD (0.1, 0.75 and D 0.15); natural neighbours would give D
      // a share, the point inside the circle through A, C and D (102.6 from its centre); inverse distance, all four.
      const inside = yield* mixAt(s, 250, 130, 1)
      // (150, 60) lies 40 px above AB: its nearest point on the hull is (150, 100), a quarter of the way from A to B.
      const outside = yield* mixAt(s, 150, 60, 12)
      expect({ inside, outside }).toEqual({
        inside: [["100,100", 0.25], ["300,100", 0.45], ["300,200", 0.3]],
        outside: [["100,100", 0.75], ["300,100", 0.25]]
      })
    })))
})

describe("the pointer's velocity: a fit over its last 100 ms, and still after a 40 ms rest", () => {
  it.effect("reads the last 100 ms of a move that slows, and nothing once the pointer has rested past 40 ms", () =>
    Effect.scoped(Effect.gen(function*() {
      const s = yield* Drag.start(slider({ spec: () => stops() }), pressAt(50))
      // From 50 at 0 ms, 2 px a ms to 250 at 100 ms, then 0.5 px a ms, a sample every 10 ms.
      const xAt = (t: number) => (t <= 100 ? 50 + 2 * t : 250 + 0.5 * (t - 100))
      const velocityAt = (t: number, seq: number) =>
        Effect.gen(function*() {
          yield* answered(s, sample(xAt(t), seq, 50, t))
          const v = (yield* s.latest).velocity
          return { x: Number.round(v.x, 6) || 0, y: Number.round(v.y, 6) || 0 }
        })
      yield* Effect.forEach(Array.range(1, 19), (k) => answered(s, sample(xAt(10 * k), k, 50, 10 * k)), {
        concurrency: 1,
        discard: true
      })
      // At 200 ms the fit reads 100 to 200 ms, all on the slower line: 0.5 px a ms. Read back past the window (the last
      // 20 samples, 10 to 200 ms), the parabola bends with the turn at 100 ms and gives -0.1457 px a ms.
      const windowed = yield* velocityAt(200, 20)
      // At 240 ms, 40 ms on and on the same line: no rest yet, still 0.5. At 281 ms, 41 ms on: the pointer had rested.
      const atRest = [yield* velocityAt(240, 21), yield* velocityAt(281, 22)]
      expect({ windowed, atRest }).toEqual({ windowed: { x: 0.5, y: 0 }, atRest: [{ x: 0.5, y: 0 }, { x: 0, y: 0 }] })
    })))
})

describe("Drag.Feel: a drag reads the feel its context gives, its distances in screen px", () => {
  // Pressed on the stop at 50, then moved to 100, 106, 108 and 112, every render landed: 150 shows once it is the
  // stickiness nearer than 50. By the default 8 px it shows from 106 (56 px from 50, 44 from 150); by 20 px only at
  // 112 (62 against 38), 108 being 16 px nearer. At zoom 2 the slider is drawn half as large, so the path is the same
  // in screen px, and 20 screen px are 10 of the scene's.
  const idsAlong = (scale: number, zoom: number) =>
    Effect.scoped(Effect.gen(function*() {
      const s = yield* Drag.start(slider({ spec: () => stops(STOPS, scale), scale }), {
        ...pressAt(50, { scale, at: knobAt(50) }),
        camera: Camera.make({ zoom })
      })
      const idAt = (x: number, i: number) => Effect.map(moveTo(s, x, 50, i + 1), (p) => p.matchId)
      return yield* Effect.forEach([100, 106, 108, 112], idAt, { concurrency: 1 })
    }))
  const sticky = Drag.layerFeel({ stickinessPx: Units.ScreenPx.set(20) })

  it.effect("holds the start till 150 is 20 px nearer under layerFeel({ stickinessPx: 20 }), at zoom 1 and at 2", () =>
    Effect.gen(function*() {
      expect(yield* idsAlong(1, 1)).toEqual(["", "value=150", "value=150", "value=150"])
      const layered = [yield* Effect.provide(idsAlong(1, 1), sticky), yield* Effect.provide(idsAlong(0.5, 2), sticky)]
      expect(layered).toEqual([["", "", "", "value=150"], ["", "", "", "value=150"]])
    }))
})

describe("VarySolver: a drag solves a vary by the solver its context gives", () => {
  // The slider's continuous drag pressed at 100, moved to 150: the value its solve puts the knob at.
  const solvedBy = (solver: Layer.Layer<Drag.VarySolver>) =>
    Effect.scoped(Effect.gen(function*() {
      const s = yield* Drag.start(slider({ spec: (state) => continuous(state) }), pressAt(100))
      const p = yield* moveTo(s, 150, 50, 1)
      return Option.getOrUndefined(Option.map(p.choice, (c) => Number.round(c.value, 6)))
    })).pipe(Effect.provide(solver))

  it.effect("each layer's answer is the drag's: Levenberg-Marquardt and COBYLA put the knob under the pointer", () =>
    Effect.gen(function*() {
      // The knob's centre is guessed at (value, 50), so the pointer at (150, 50) is reached at 150, inside 0 to 300.
      const answers = {
        levenbergMarquardt: yield* solvedBy(Drag.layerLevenbergMarquardt),
        cobyla: yield* solvedBy(Drag.layerCobyla),
        // A solver of one's own that answers 123 whatever is asked: the drag goes there.
        fixed: yield* solvedBy(Layer.succeed(Drag.VarySolver, Drag.VarySolver.of({ solve: () => [123] })))
      }
      expect(answers).toEqual({ levenbergMarquardt: 150, cobyla: 150, fixed: 123 })
    }))
})

/**
 * An operator of one's own over the slider's stops: the nearest, the one shown holding till another is 8 px nearer
 * (as `closest` holds by the feel's stickiness); with no `hold`, the nearest outright.
 */
const nearest = (hold: boolean) =>
  Drag.custom<Slider, Slider>({
    name: "nearest",
    specs: Array.map(STOPS, (value) => Drag.state<Slider>({ value }, { guess: knobAt(value) })),
    choose: ({ distancesPx: d, shown }) => {
      const best = Array.reduce(d, -1, (b, px, i) => (px < (d[b] ?? Infinity) ? i : b))
      if (best < 0) return Option.none()
      const kept = Option.filter(shown, (i) => hold && (d[i] ?? Infinity) - (d[best] ?? Infinity) < 8)
      return Option.orElse(kept, () => Option.some(best))
    }
  })

/** The laws that read only a continuous preview (a vary's, a between's), which a drag between stops never shows. */
const CONTINUOUS: ReadonlyArray<DragTesting.Law> = ["follow", "blend", "betweenExactAtVertices", "betweenFarField"]

/** The suite's driver over the engine with the match's hold dropped (the kernel's `hysteresis`), as a law's mutant. */
const holdless: Driver = {
  start: makeEngine({ ...defaultKernel, hysteresis: false }),
  reach: Drag.reach,
  mainMarks: Drag.mainMarks,
  grabOf: Drag.grabOf,
  grabPoint: Drag.grabPoint,
  feel: Drag.Feel
}

describe("custom: an operator of one's own is held to the feel laws as the built-in ones are", () => {
  it.effect("the nearest stop, holding the one shown, keeps every law a drag between stops reaches; small rejects it unheld on an engine that holds nothing", () =>
    Effect.gen(function*() {
      const results = yield* DragTesting.feel(slider({ spec: () => nearest(true) }), cases, { laws })
      expect(Array.map(results, (r) => ({ law: r.law, ok: r.ok, checked: r.checked > 0, message: r.message }))).toEqual(
        Array.map(laws, (law) =>
          CONTINUOUS.includes(law)
            ? { law, ok: false, checked: false, message: `${law} checked nothing: no case reached it` }
            : { law, ok: true, checked: true, message: undefined })
      )
      // With no hold in the operator nor in the engine, swaying across the switch between two stops turns the match
      // back within less than the stickiness.
      const [small] = yield* feelWith(holdless)(slider({ spec: () => nearest(false) }), cases, { laws: ["small"] })
      expect(small?.ok).toBe(false)
      expect(small?.message).toContain("the match went ")
    }))
})
