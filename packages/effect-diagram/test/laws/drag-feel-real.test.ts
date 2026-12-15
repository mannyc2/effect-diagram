/**
 * The black-box feel laws (specs/04 §4.1) on the drag every caller gets: `DragTesting.feel` over `Drag.start`, under
 * each solver. The targets are m2-drag's slider (`../drag/slider.ts`) dragged between its stops and continuously, and
 * dragged where admission shows (`../feel/stops.ts`): its stops blended, and its stops with the middle one unguessed;
 * each pressed at 50 and at 150. A law holds, having checked something, on every target it reaches, and says it
 * checked nothing on any other. A law that finds a bug in the engine is `it.fails` on the targets showing it, naming
 * the bug and its milestone; when the fix lands its entry goes, and the law runs on every target. Then a drop that
 * lands on nothing, planted at the session, which `reach` rejects; and the four kernel mutants planted through the
 * engine's seam (drag-semantics.md), each rejected by the laws aimed at it, which the real kernel passes. Seed 1, as
 * the gate runs (T1).
 */
import { describe, expect, it } from "@effect/vitest"
import * as Drag from "effect-diagram/Drag"
import * as DragTesting from "effect-diagram/DragTesting"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import type * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import { makeEngine } from "../../../drag/src/internal/drag/engine.ts"
import type { Driver } from "../../../drag/src/internal/drag/feel/driver.ts"
import { feelWith } from "../../../drag/src/internal/drag/feel/suite.ts"
import { laws } from "../../../drag/src/internal/drag/feel/types.ts"
import { defaultKernel, type Kernel } from "../../../drag/src/internal/drag/kernel.ts"
import { continuous, slider, stops } from "../drag/slider.ts"
import { blended, cases, swingCases, swinging, unguessed } from "../feel/stops.ts"

const TARGETS = {
  stops: slider({ spec: () => stops() }),
  continuous: slider({ spec: (state) => continuous(state) }),
  blended,
  unguessed
}

type Name = keyof typeof TARGETS

const ALL: ReadonlyArray<Name> = ["stops", "continuous", "blended", "unguessed"]

/**
 * The targets a law has something to check on: every one, but where the law reads continuous previews only (a vary's,
 * a between's), the far field, which only a between has, and the hysteresis bands, which lie only between stops.
 */
const reaches = (law: DragTesting.Law): ReadonlyArray<Name> => {
  switch (law) {
    case "follow":
    case "blend":
    case "betweenExactAtVertices":
      return ["continuous", "blended"]
    case "betweenFarField":
      return ["blended"]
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
    Effect.map(DragTesting.feel(TARGETS[name], cases, { laws: [law] }), ([result]) => {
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
  {
    name: "float matchIds",
    change: { varyId: (id, params) => `${id}:${Array.join(Array.map(params, (n) => `${n}`), ",")}` },
    rejects: [
      ["rateInvariance", "continuous", "one path matches differently at 120 Hz and at 60 Hz"],
      ["still", "continuous", "the match changed with the pointer at rest"],
      ["jitter", "continuous", "tremor changed the match"]
    ]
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
        const [result] = yield* feelWith(landsNothing(planted({})))(TARGETS[name], cases, { laws: ["reach"] })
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
          const [real] = yield* feelWith(planted({}))(TARGETS[name], cases, { laws: [law] })
          expect(real?.message).toBeUndefined()
          expect(real?.checked).toBeGreaterThan(0)
          const [result] = yield* feelWith(planted(mutant.change))(TARGETS[name], cases, { laws: [law] })
          expect(result?.ok, `${law} passed ${mutant.name}`).toBe(false)
          expect(result?.message).toMatch(new RegExp(`^${law} fails on case \\d, part knob, zoom [\\d.]+, seed 1: `))
          expect(result?.message).toContain(symptom)
        }))
    }
  }
})
