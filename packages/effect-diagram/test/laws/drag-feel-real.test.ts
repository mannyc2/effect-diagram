/**
 * The black-box feel laws (specs/04 §4.1) on the drag every caller gets: `DragTesting.feel` over `Drag.start`, under
 * each solver. The targets are m2-drag's slider (`../drag/slider.ts`) dragged between its stops and continuously, and
 * dragged where admission shows (`../feel/stops.ts`): its stops blended, and its stops with the middle one unguessed;
 * each pressed at 50 and at 150. And a two-link arm (`../feel/arm.ts`) pressed at rest: a vary of two numbers whose
 * grabbed point is not linear in them, so each solver solves more than a slider's one straight line (spec 04 §5, box
 * 2). A law holds, having checked something, on every target it reaches, and says it checked nothing on any other. A
 * law that finds a bug in the engine is `it.fails` on the targets showing it, naming the bug and its milestone; when
 * the fix lands its entry goes, and the law runs on every target. Then a drop that lands on nothing, planted at the
 * session, which `reach` rejects; the four kernel mutants planted through the engine's seam (drag-semantics.md's
 * table) and its `matched` seam's, each rejected by the laws aimed at it, which the real kernel passes; a solver
 * planted through `VarySolver` that moves a vary's first number alone, which the arm shows and the slider, with one
 * number, cannot; one that answers a vary's numbers in a new array (FRESH_NUMBERS), on which `order` holds since the
 * engine reads a solve's numbers by value; and `follow` on m2-diagnose's PAST_REACH slider, pressed at 250, at rest
 * past the track's end, which holds since the engine draws the knob where the numbers put it. Seed 1, as the gate runs
 * (T1).
 */
import { describe, expect, it } from "@effect/vitest"
import * as Drag from "effect-diagram/Drag"
import * as DragTesting from "effect-diagram/DragTesting"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import { makeEngine } from "../../../drag/src/internal/drag/engine.ts"
import type { Driver } from "../../../drag/src/internal/drag/feel/driver.ts"
import { feelWith } from "../../../drag/src/internal/drag/feel/suite.ts"
import { laws } from "../../../drag/src/internal/drag/feel/types.ts"
import { defaultKernel, type Kernel } from "../../../drag/src/internal/drag/kernel.ts"
import { levenbergMarquardt } from "../../../drag/src/internal/drag/services.ts"
import { continuous, moveTo, pressAt, sceneAt, slider, stops } from "../drag/slider.ts"
import { arm, armCases } from "../feel/arm.ts"
import { blended, cases, swingCases, swinging, unguessed } from "../feel/stops.ts"

/** The laws over an engine: the real one's (`DragTesting.feel`), or a planted one's (`feelWith`). */
type Suite = <S, A>(
  target: Drag.Target<S, A>,
  cases: ReadonlyArray<DragTesting.Case<S>>,
  options: { readonly laws: ReadonlyArray<DragTesting.Law> }
) => Effect.Effect<ReadonlyArray<DragTesting.Result>>

/** A target pressed in its cases, run on some laws by a suite. */
type Subject = (suite: Suite, laws: ReadonlyArray<DragTesting.Law>) => Effect.Effect<ReadonlyArray<DragTesting.Result>>

const subject =
  <S, A>(target: Drag.Target<S, A>, pressed: ReadonlyArray<DragTesting.Case<S>>): Subject => (suite, laws) =>
    suite(target, pressed, { laws })

const TARGETS = {
  stops: subject(slider({ spec: () => stops() }), cases),
  continuous: subject(slider({ spec: (state) => continuous(state) }), cases),
  blended: subject(blended, cases),
  unguessed: subject(unguessed, cases),
  arm: subject(arm, armCases)
}

type Name = keyof typeof TARGETS

const ALL: ReadonlyArray<Name> = ["stops", "continuous", "blended", "unguessed", "arm"]

/**
 * The targets a law has something to check on: every one, but where the law reads continuous previews only (a vary's,
 * a between's), the far field, and the hysteresis bands, which lie only between stops. The far field is a between's,
 * and the continuous slider's: a far point off the track draws its knob on the track, past the vary's reach
 * (drag-semantics §7), within what the nudges its spec lists draw. The arm's far points draw it outside its own.
 */
const reaches = (law: DragTesting.Law): ReadonlyArray<Name> => {
  switch (law) {
    case "follow":
    case "blend":
    case "betweenExactAtVertices":
      return ["continuous", "blended", "arm"]
    case "betweenFarField":
      return ["continuous", "blended"]
    case "zoomInvariance":
      return ["stops", "unguessed"]
    default:
      return ALL
  }
}

/** A bug in the engine that a law finds, on the targets that show it. */
interface Known {
  readonly law: DragTesting.Law
  readonly on: ReadonlyArray<Name>
  readonly bug: string
}

/**
 * `follow` found PAST_REACH (m2-diagnose's, `../drag/diagnosed.test.ts`) on the continuous drag: pressed 2.18 px left
 * of the knob's centre at 50 (case 0), at zoom 0.5 its walk rests 40 screen px past the anchors, at -20.09 (-40.18 in
 * the scene), where the solve stops at the track's start, value 0, and the preview drew the knob under the pointer,
 * 19.00 screen px from its render. Since m2-drag's sixth round draws a vary's part where the numbers shown put it, as
 * drag-semantics §7 asks (view.ts placedOf), it holds.
 */
const KNOWN: ReadonlyArray<Known> = []

const SOLVERS: ReadonlyArray<readonly [string, Layer.Layer<Drag.VarySolver>]> = [
  ["Levenberg-Marquardt", Drag.layerLevenbergMarquardt],
  ["COBYLA", Drag.layerCobyla]
]

/**
 * `law` on each of `names` under `solver`: where the law reaches the target it holds, having checked something;
 * elsewhere it says it checked nothing.
 */
const holdsOn = (law: DragTesting.Law, names: ReadonlyArray<Name>, solver: Layer.Layer<Drag.VarySolver>) =>
  Effect.forEach(names, (name) =>
    Effect.map(TARGETS[name](DragTesting.feel, [law]), ([result]) => {
      if (!reaches(law).includes(name)) {
        return expect(result?.message, `${law} on ${name}`).toBe(`${law} checked nothing: no case reached it`)
      }
      expect(result?.message, `${law} on ${name}`).toBeUndefined()
      expect(result?.ok, `${law} on ${name}`).toBe(true)
      expect(result?.checked, `${law} on ${name}`).toBeGreaterThan(0)
    }), { concurrency: 1, discard: true }).pipe(Effect.provide(solver))

describe.each(SOLVERS)("the feel laws on the real drag, by %s", (_, solver) => {
  for (const law of laws) {
    const known = Array.filter(KNOWN, (k) => k.law === law)
    const clean = Array.filter(ALL, (name) => !Array.some(known, (k) => k.on.includes(name)))
    if (Array.some(clean, (name) => reaches(law).includes(name))) {
      it.effect(`${law} holds on ${Array.join(clean, ", ")}`, () => holdsOn(law, clean, solver))
    }
    for (const k of known) {
      it.effect.fails(`${law} on ${Array.join(k.on, ", ")} fails: ${k.bug}`, () => holdsOn(law, k.on, solver))
    }
  }
})

/** The engine with `change` planted in its kernel, as the suite drives it. */
const planted = (change: Partial<Kernel>): Driver => ({
  start: makeEngine({ ...defaultKernel, ...change }),
  reach: Drag.reach,
  mainMarks: Drag.mainMarks,
  grabOf: Drag.grabOf,
  grabPoint: Drag.grabPoint,
  feel: Drag.Feel
})

/** A kernel mutant: its plant, and each law aimed at it with the target it shows on and the symptom the law reports. */
interface Mutant {
  readonly name: string
  readonly change: Partial<Kernel>
  readonly rejects: ReadonlyArray<readonly [DragTesting.Law, Name, string]>
}

const MUTANTS: ReadonlyArray<Mutant> = [
  {
    name: "no admission cap",
    change: { admission: (moved) => moved },
    rejects: [["flick", "blended", "a frame paid more than a third of admitPx: "]]
  },
  {
    name: "no hysteresis",
    change: { hysteresis: false },
    rejects: [["small", "stops", "the match went "]]
  },
  {
    name: "a stale pointerSeq",
    change: { pointerSeq: (_, before) => before },
    rejects: [["fresh", "stops", "no preview answered sample "], ["flick", "stops", "no preview answered sample "]]
  },
  /**
   * Not `rateInvariance`: where a 60 Hz frame ends, the 120 Hz run shows the same numbers, so the same id. It took
   * this mutant only for the ids the 120 Hz run shows at the points a frame coalesces, which no 60 Hz run shows.
   */
  {
    name: "float matchIds",
    change: { varyId: (id, params) => `${id}:${Array.join(Array.map(params, (n) => `${n}`), ",")}` },
    rejects: [
      ["still", "continuous", "the match changed with the pointer at rest"],
      ["jitter", "continuous", "tremor changed the match"]
    ]
  },
  /**
   * The engine before COALESCED (drag-semantics §8): a move matched at its own point alone, what a host coalesced into
   * it feeding the velocity only. Pressed at 50 (case 0) at zoom 0.5, the stops' anchors lie 50 screen px apart on one
   * line; walking from the start's toward the others 3 px a sample, the pointer gives value=150 the match at its first
   * point more than 29 px along, where 150's anchor is 8 px nearer than the start's, the sample before holding the
   * start. The path sent again with the pointer back at that sample as the next frame's own, the point the match
   * changed at coalesced into it: at 120 Hz value=150 shows there and holds back a step, the start taking it back only
   * under 21 px along, and at 60 Hz, each coalesced point matched, it shows too. Matched at the frame's own point
   * alone, 150's anchor is never 8 px nearer, and value=150 never shows.
   */
  {
    name: "a move matched at its own point alone",
    change: { matched: (s) => [{ at: s.at, t: s.t }] },
    rejects: [[
      "rateInvariance",
      "stops",
      "a path crossing into value=150 at a coalesced point alone, and back, matches differently at 120 Hz and at 60 Hz"
    ]]
  }
]

/** The real engine behind a session whose drop lands on nothing, whatever is shown (m2-v1-out's plant in the actor). */
const landsNothing = (base: Driver): Driver => ({
  ...base,
  start: (target, options) =>
    Effect.map(base.start(target, options), (session) => ({ ...session, drop: Effect.as(session.drop, Option.none()) }))
})

describe("a drop that lands on nothing, whatever is shown", () => {
  for (const name of ["stops", "continuous"] as const) {
    it.effect(`reach on ${name} rejects it`, () =>
      Effect.gen(function*() {
        const [result] = yield* TARGETS[name](feelWith(landsNothing(planted({}))), ["reach"])
        expect(result?.message).toMatch(
          /^reach fails on case \d, part knob, zoom [\d.]+, seed 1: the drop is not the latest preview's choice$/
        )
      }))
  }
})

describe("blend on a blend without a join whose members are drawn far apart", () => {
  it.effect("holds by the real kernel: the needle moves with the weights, as glides bounds it, not with a fade", () =>
    Effect.map(feelWith(planted({}))(swinging, swingCases, { laws: ["blend"] }), ([result]) => {
      expect(result?.message).toBeUndefined()
      expect(result?.checked).toBeGreaterThan(0)
    }))
})

describe("the kernel mutants, each rejected by the laws aimed at it", () => {
  for (const mutant of MUTANTS) {
    for (const [law, name, symptom] of mutant.rejects) {
      it.effect(`${law} on ${name} rejects ${mutant.name}, as it passes the real kernel`, () =>
        Effect.gen(function*() {
          const [real] = yield* TARGETS[name](feelWith(planted({})), [law])
          expect(real?.message).toBeUndefined()
          expect(real?.checked).toBeGreaterThan(0)
          const [result] = yield* TARGETS[name](feelWith(planted(mutant.change)), [law])
          expect(result?.ok, `${law} passed ${mutant.name}`).toBe(false)
          expect(result?.message).toMatch(new RegExp(`^${law} fails on case \\d, part knob, zoom [\\d.]+, seed 1: `))
          expect(result?.message).toContain(symptom)
        }))
    }
  }
})

/**
 * A solver that moves a vary's first number alone, the rest held where they are: Levenberg-Marquardt on that one. It
 * answers the numbers it was given where the first stays put, as the real solvers do (drag-semantics §7: a sample where
 * the last one was asks for no render).
 */
const firstAlone = Layer.succeed(
  Drag.VarySolver,
  Drag.VarySolver.of({
    solve: (p) => {
      const rest = Array.drop(p.params, 1)
      const head = levenbergMarquardt.solve({
        params: Array.take(p.params, 1),
        scale: Array.take(p.scale, 1),
        residual: (q) => p.residual([...q, ...rest]),
        constraints: Array.map(p.constraints, (c) => (q: ReadonlyArray<number>) => c([...q, ...rest]))
      })
      return head[0] === p.params[0] ? p.params : [...head, ...rest]
    }
  })
)

describe("a solver that moves a vary's first number alone", () => {
  /**
   * The arm's listed states nudge each angle 0.05 each way. An elbow's nudge puts the knob 13 px across the forearm,
   * 9.1 px nearer the shoulder: off the circle the shoulder alone swings the hand round, so no shoulder angle draws the
   * arm there. At that anchor `betweenExactAtVertices` finds the arm drawn off its render. The slider has one number,
   * which this solver solves as Levenberg-Marquardt does: there it holds.
   */
  it.effect("betweenExactAtVertices rejects it on the arm, at an elbow's nudge, and holds it on the slider", () =>
    Effect.gen(function*() {
      const [slid] = yield* TARGETS.continuous(DragTesting.feel, ["betweenExactAtVertices"])
      const [result] = yield* TARGETS.arm(DragTesting.feel, ["betweenExactAtVertices"])
      expect(slid?.message).toBeUndefined()
      expect(slid?.checked).toBeGreaterThan(0)
      expect(result?.ok).toBe(false)
      expect(result?.message).toMatch(
        /^betweenExactAtVertices fails on case 0, part knob, zoom [\d.]+, seed 1: at a listed state's anchor, mark links is [\d.]+ px off its render$/
      )
    }).pipe(Effect.provide(firstAlone)))
})

/** Levenberg-Marquardt's numbers in a new array each time, as a solver written with `Array.map` answers them. */
const copied = Layer.succeed(
  Drag.VarySolver,
  Drag.VarySolver.of({ solve: (p) => [...levenbergMarquardt.solve(p)] })
)

describe("a solver that answers a vary's numbers in a new array each time (m2-diagnose's FRESH_NUMBERS)", () => {
  /**
   * `order` holds the renders from the press till the pointer is at an anchor, then lets one through there and sends a
   * sample there, till none waits. The engine read a solve's numbers as new by reference, so with this solver the
   * slider's continuous drag asked for a render at every sample, at rest too (`../drag/diagnosed.test.ts`): one always
   * waited, and `order` failed once `2 · admitMs` of samples at the anchor, 29 at 120 Hz, had each asked another.
   * Since m2-drag's sixth round reads a solve's numbers by value (`sameNumbers`), a sample at rest asks for none, and
   * `order` holds.
   */
  it.effect(
    "order holds on the slider's vary, no render asked at rest whatever array the solver answers",
    () =>
      Effect.map(TARGETS.continuous(DragTesting.feel, ["order"]), ([result]) => {
        expect(result?.message).toBeUndefined()
        expect(result?.ok).toBe(true)
        expect(result?.checked).toBeGreaterThan(0)
      }).pipe(Effect.provide(copied)),
    30_000
  )
})

describe("follow on m2-diagnose's PAST_REACH slider", () => {
  const pressed = [{ state: { value: 250 }, scene: sceneAt(250) }]
  /**
   * The slider's continuous drag pressed at 250, 2.18 px left of the knob's centre (the suite's grip for case 0): at
   * zoom 0.5 the pointer finds the values 242 and 258 at 119.91 and 127.91 px on the screen, and `follow`'s walk rests
   * 40 px past the last, at 167.91 (335.82 in the scene). The solve stops at the track's end, value 300, whose render
   * centres the knob at 300. The preview drew the knob under the pointer less the grip's offset, centred at 338.00: 38
   * scene px, 19.00 screen px off. Since m2-drag's sixth round draws it at 300 (view.ts placedOf), `follow` holds here.
   */
  it.effect("at rest past the track's end, the knob is drawn where the value shown draws it (PAST_REACH)", () =>
    Effect.map(
      DragTesting.feel(slider({ spec: (state) => continuous(state) }), pressed, { laws: ["follow"] }),
      ([result]) => {
        expect(result?.message).toBeUndefined()
        expect(result?.ok).toBe(true)
        expect(result?.checked).toBeGreaterThan(0)
      }
    ))

  /**
   * The same drag under `Drag.withFloating`: the knob is drawn on the pointer wherever it goes, past the track's end
   * too, so at rest at 167.91 its grabbed point is on the pointer, the knob centred at 338.00, while the track and all
   * else are where the render of 300 draws them. The engine says the knob floats (`Driver.floats`), so `follow` holds
   * its grabbed point to the pointer and every other mark to the render.
   */
  it.effect("floating, the knob on the pointer past the track's end: follow holds, having checked something", () =>
    Effect.map(
      DragTesting.feel(slider({ spec: (state) => Drag.withFloating(continuous(state)) }), pressed, {
        laws: ["follow"]
      }),
      ([result]) => {
        expect(result?.message).toBeUndefined()
        expect(result?.ok).toBe(true)
        expect(result?.checked).toBeGreaterThan(0)
      }
    ))
})

describe("rateInvariance on stops nearer each other than a 60 Hz frame travels", () => {
  /**
   * The slider between stops at 100, 115 and 130, each guessed where its knob is drawn, pressed on the knob at 100,
   * and the pointer out at 120 Hz: 104, 108, 114, 128. A stop takes the match once it is 8 px (the stickiness) nearer
   * than the one that holds it: 115 from 100 at 111.5 on ((x - 100) - (115 - x) = 8), and 130 from 115 at 126.5 on.
   * So the start holds at 104 and 108, 115 takes it at 114 (13 px nearer) and 130 at 128 (11 px nearer): "",
   * value=115, value=130. At 60 Hz, 104 is coalesced into 108 and 114 into 128. Each coalesced point is matched in
   * turn (drag-semantics §8), so 115 takes the match at 114 and 130 takes it from 115 at 128, and the frame shows what
   * its end shows: "", value=130, the 120 Hz matches at 108 and 128. No engine shows value=115 at 60 Hz: two frames
   * show two matches. Matched at its own point alone the frame ends the same here: 130 is 26 px nearer than the start.
   */
  it.effect("a stop entered at a coalesced point and left by the frame's end is not shown at 60 Hz", () =>
    Effect.gen(function*() {
      const path = [104, 108, 114, 128]
      const target = slider({ spec: () => stops([100, 115, 130]) })
      const fast = yield* Drag.start(target, pressAt(100))
      const at120 = [(yield* fast.latest).matchId]
      for (const [i, x] of path.entries()) at120.push((yield* moveTo(fast, x, 50, i + 1)).matchId)
      const slow = yield* Drag.start(target, pressAt(100))
      const at60 = [(yield* slow.latest).matchId]
      for (let i = 1; i < path.length; i += 2) {
        const merged = path[i - 1] ?? 0
        const x = path[i] ?? 0
        const seq = i + 1
        yield* slow.move({
          ...Drag.sample({ x, y: 50 }, seq, 16 * seq),
          coalesced: [{ at: { x: merged, y: 50 }, t: 16 * i }]
        })
        yield* Stream.runHead(Stream.filter(slow.previews, (p) => p.pointerSeq >= seq))
        yield* slow.awaitSettled
        at60.push((yield* slow.latest).matchId)
      }
      expect(at120).toEqual(["", "", "", "value=115", "value=130"])
      expect(at60).toEqual(["", "", "value=130"])
      expect(Array.filter(at120, (_, i) => i % 2 === 0)).toEqual(at60)
    }).pipe(Effect.scoped))

  /**
   * Eleven stops 30 px apart, 0 to 300, pressed at 30: at zoom 0.5 they lie 15 px apart on the screen, and the law's
   * path ends in a run that speeds up to 38.44 px a 120 Hz point, so one of its last 60 Hz frames enters a stop at
   * the point it coalesces and leaves it by its end. The law held the 60 Hz run to every match the 120 Hz run showed,
   * that stop's too, which no engine can show; it holds it to the matches the 120 Hz run shows where a frame ends.
   * Three zooms, the path and the path back a step at each: 6 checks.
   */
  it.effect("holds on a slider of eleven stops 30 px apart, as on stops far apart", () =>
    Effect.map(
      DragTesting.feel(
        slider({ spec: () => stops(Array.makeBy(11, (i) => 30 * i)) }),
        [{ state: { value: 30 }, scene: sceneAt(30) }],
        { laws: ["rateInvariance"] }
      ),
      ([result]) => {
        expect(result?.message).toBeUndefined()
        expect(result?.ok).toBe(true)
        expect(result?.checked).toBe(6)
      }
    ))
})
