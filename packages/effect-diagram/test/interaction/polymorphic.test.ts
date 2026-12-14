/**
 * Suite 1 of the interaction laws (`InteractionLaws.dragPolymorphicLaw`, spec 04 §4.2): an app's own drag target, a
 * knob over a state of its own with no diagram (`./app.ts`), passes every feel law on the drag every caller gets, in
 * each of its modes, the blended knob's included (m2-drag's fixes emptied `test/laws/drag-feel-real.test.ts`'s KNOWN
 * list, and this suite's with it). Then the four kernel mutants planted through the engine's seam
 * (drag-semantics.md), each rejected by the law on the mode its feel law is aimed at, which the real kernel passes. A
 * target that measures text is refused by the law's type (`polymorphic.type.test.ts`).
 */
import { describe, expect, it } from "@effect/vitest"
import * as Drag from "effect-diagram/Drag"
import type * as DragTesting from "effect-diagram/DragTesting"
import * as Testing from "effect-diagram/testing"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { makeEngine } from "../../../drag/src/internal/drag/engine.ts"
import type { Driver } from "../../../drag/src/internal/drag/feel/driver.ts"
import { feelWith } from "../../../drag/src/internal/drag/feel/suite.ts"
import { laws } from "../../../drag/src/internal/drag/feel/types.ts"
import { defaultKernel, type Kernel } from "../../../drag/src/internal/drag/kernel.ts"
import { app, casesOf, type Mode, MODES } from "./app.ts"

const { InteractionLaws } = Testing

const OK = { law: "dragPolymorphicLaw", ok: true }

describe("dragPolymorphicLaw: an app's own knob feels as a diagram's drags do", () => {
  for (const law of laws) {
    it.effect(`${law} holds on the knob ${Array.join(MODES, ", ")}`, () =>
      Effect.map(
        InteractionLaws.dragPolymorphicLaw(app, casesOf(MODES), { laws: [law] }),
        (result) => expect(result).toEqual(OK)
      ))
  }
})

/** The engine with `change` planted in its kernel, as the feel suite drives it. */
const planted = (change: Partial<Kernel>): Driver => ({
  start: makeEngine({ ...defaultKernel, ...change }),
  reach: Drag.reach,
  mainMarks: Drag.mainMarks,
  grabOf: Drag.grabOf,
  grabPoint: Drag.grabPoint,
  feel: Drag.Feel
})

/** A kernel mutant, the feel law aimed at it, the mode that shows it, and the symptom that law reports. */
interface Mutant {
  readonly name: string
  readonly change: Partial<Kernel>
  readonly law: DragTesting.Law
  readonly on: Mode
  readonly symptom: string
}

const MUTANTS: ReadonlyArray<Mutant> = [
  {
    name: "no admission cap",
    change: { admission: (moved) => moved },
    law: "flick",
    on: "blended",
    symptom: "a frame paid more than a third of admitPx: "
  },
  { name: "no hysteresis", change: { hysteresis: false }, law: "small", on: "stops", symptom: "the match went " },
  {
    name: "a stale pointerSeq",
    change: { pointerSeq: (_, before) => before },
    law: "fresh",
    on: "stops",
    symptom: "no preview answered sample "
  },
  {
    name: "float matchIds",
    change: { varyId: (id, params) => `${id}:${Array.join(Array.map(params, (n) => `${n}`), ",")}` },
    law: "rateInvariance",
    on: "continuous",
    symptom: "one path matches differently at 120 Hz and at 60 Hz"
  }
]

describe("dragPolymorphicLaw rejects the kernel mutants, each by the feel law aimed at it", () => {
  for (const m of MUTANTS) {
    it.effect(`${m.law} on the knob ${m.on} rejects ${m.name}, as it passes the real kernel`, () =>
      Effect.gen(function*() {
        const real = yield* InteractionLaws.dragPolymorphicLaw(app, casesOf([m.on]), {
          laws: [m.law],
          feel: feelWith(planted({}))
        })
        expect(real).toEqual(OK)
        const result = yield* InteractionLaws.dragPolymorphicLaw(app, casesOf([m.on]), {
          laws: [m.law],
          feel: feelWith(planted(m.change))
        })
        expect([result.ok, result.counterexample]).toEqual([false, [m.law]])
        expect(result.message).toContain(m.symptom)
      }))
  }
})
