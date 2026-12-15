/**
 * `blend` on Parcel's flaps (`examples/parcel`), against the plants m2-v1-out found it let through: the lid's vary
 * saving its opening in steps of 10° or 45°, or dropped back to where the drag began on every other half degree, so the
 * lid flickers, each planted as m2-v1-out planted it, in the patch its vary saves (Parcel's `varied`), which the drag
 * renders and a drop lands. `blend` rejects each on the left lid from standing, which the correct engine and lid pass
 * before blend finds the right lid's vary jumping far past its anchors (`LID_JUMPS`, a vary's solve shown at once
 * where a move ends the minimum of its miss it was in: `FOLD_JUMPS`).
 * m2-v1-out's fourth plant, the kernel's fade turned off, so a render that lands shows whole at once (drag-semantics
 * §5), is `still`'s to reject: a continuous landing within `glides`' bound is explained by the pointer and may show at
 * once (JOIN_FADES), so on `blend`'s walk the fade turned off can look as the correct engine does, where a landing at
 * rest cannot. Parcel's starts and drags are those its own feel laws run from (`examples/parcel/test/feel-laws.ts`), at
 * zoom 1, seed 1.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import type * as DragTesting from "effect-diagram/DragTesting"
import * as Testing from "effect-diagram/testing"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { Moving } from "../../../../examples/parcel/src/Motion.ts"
import * as Poses from "../../../../examples/parcel/src/Poses.ts"
import { offstage, posedAs, type State } from "../../../../examples/parcel/src/State.ts"
import { makeEngine } from "../../../drag/src/internal/drag/engine.ts"
import type { Driver } from "../../../drag/src/internal/drag/feel/driver.ts"
import { feelWith } from "../../../drag/src/internal/drag/feel/suite.ts"
import { defaultKernel, type Kernel } from "../../../drag/src/internal/drag/kernel.ts"

/** Parcel standing on the page, at ease. */
const standing: State = {
  ...offstage(1, { mittens: true }),
  on: "page",
  place: { x: 200, y: 350, scale: 1, rotate: 0 }
}

/** Parcel in a pose of the table. */
const posed = (state: State, name: string): State => Option.getOrElse(posedAs(state, name), () => state)

/** The states Parcel's laws test drags from: at ease, noticing, placed off the middle and leaning, thinking, squashed. */
const STARTS: ReadonlyArray<State> = [
  standing,
  posed(standing, "notice"),
  { ...posed(standing, "hello"), place: { x: 420, y: 300, scale: 0.85, rotate: 8 } },
  { ...posed(posed(standing, "left-flap-up"), "thinking"), mittens: false },
  { ...standing, numbers: Poses.setting(standing.numbers, { "body.squash": 1.2, "body.rack": -0.3, "body.turn": 20 }) }
]

/** A page's drags that leave every part but the flaps still. */
const onlyFlaps: Diagram.Override<State> = (generated, _model, part) =>
  part.collection === "flaps" ? generated.all : Drag.closest([])

/** Parcel's flaps as a drag's target. */
const flaps = Diagram.dragTarget(Moving, { drag: onlyFlaps })

/** Each start drawn, as `Testing.dragFeel` draws it. */
const cases = Effect.forEach(
  STARTS,
  (state) => Effect.map(Diagram.drawTotal(Moving, state), ({ scene }) => ({ state, scene })),
  { concurrency: 1 }
)

/** The engine with `change` planted in its kernel, as the suite drives it. */
const planted = (change: Partial<Kernel>): Driver => ({
  start: makeEngine({ ...defaultKernel, ...change }),
  reach: Drag.reach,
  mainMarks: Drag.mainMarks,
  grabOf: Drag.grabOf,
  grabPoint: Drag.grabPoint,
  feel: Drag.Feel
})

/** Where a vary's patch saves a lid's opening, and which lid. */
const OPEN = /^\/numbers\/flaps\/(left|right)\/open$/

/**
 * The flaps with each lid's vary saving `lid(open, from)` for its opening `open`, `from` where the drag began: Parcel's
 * `varied` planted in its patch (a pose's patch untouched).
 */
const lidSaving = (lid: (open: number, from: number) => number): Diagram.DragTarget<State> => ({
  ...flaps,
  apply: (state, choice) =>
    flaps.apply(
      state,
      choice.gesture !== "value" ? choice : {
        ...choice,
        patch: Array.map(choice.patch, (op) => {
          const side = Option.fromNullishOr(OPEN.exec(op.path)?.[1])
          if (op.op !== "replace" || typeof op.value !== "number" || Option.isNone(side)) return op
          const open = op.value
          return { ...op, value: lid(open, Poses.flatten(state.numbers)[`flaps.${side.value}.open`] ?? 0) }
        })
      }
    )
})

/** `law` alone on the flaps from every start, at zoom 1. */
const lawOn = (law: DragTesting.Law, driver: Driver, target: Diagram.DragTarget<State>) =>
  Effect.flatMap(cases, (all) => feelWith(driver)(target, all, { laws: [law], zoomLevels: [1] })).pipe(
    Effect.provide(Testing.fixedText())
  )

/** A plant: what it does, its engine and lid, and the symptom `blend` reports. */
interface Plant {
  readonly name: string
  readonly driver: Driver
  readonly target: Diagram.DragTarget<State>
  readonly symptom: RegExp
}

/** The state shown jumps, however its picture fades. */
const JUMPS = /: the state shown jumped: mark \S+ moved \d+\.\d\d px as the pointer moved \d\.\d\d px$/

const PLANTS: ReadonlyArray<Plant> = [
  {
    name: "the lid opening in 10° steps",
    driver: planted({}),
    target: lidSaving((open) => Math.round(open / 10) * 10),
    symptom: JUMPS
  },
  {
    name: "the lid opening in 45° steps",
    driver: planted({}),
    target: lidSaving((open) => Math.round(open / 45) * 45),
    symptom: JUMPS
  },
  {
    name: "the lid flickering back to where the drag began on every other half degree",
    driver: planted({}),
    target: lidSaving((open, from) => Math.floor(Math.abs(open) * 2) % 2 === 0 ? open : from),
    symptom: JUMPS
  }
]

// Found once a fade the listed renders show no longer explains a mark's move (feel/rate.ts; m2-feel-laws). Cut down
// to the slider by m2-diagnose (`FOLD_JUMPS`, `../drag/diagnosed-rigs.test.ts`).
const LID_JUMPS = "pressed by the right lid from standing, the lid's vary shows it opened 87.85° and then 150.59° " +
  "as blend's walk past its anchors moves the pointer 1.49 px, flap.right drawn 62.01 px away, against the 12.26 px " +
  "that the listed renders' moves allow where the state is. The walk runs 33.8 px inside the arc the lid's grabbed " +
  "point takes, where the miss has two minima: the solve keeps the one it is in, at 87.75°, till 1.49 px on it is " +
  "gone, then shows the other at once (FOLD_JUMPS: m2-drag's, M2)"

describe("blend on Parcel's flaps", () => {
  it.effect.fails(`holds on the correct engine and lid, having checked something, but fails: ${LID_JUMPS}`, () =>
    Effect.map(lawOn("blend", planted({}), flaps), ([result]) => {
      expect(result?.message).toBeUndefined()
      expect(result?.checked).toBeGreaterThan(0)
    }))

  for (const plant of PLANTS) {
    it.effect(`rejects ${plant.name}`, () =>
      Effect.map(lawOn("blend", plant.driver, plant.target), ([result]) => {
        expect(result?.ok, `blend passed ${plant.name}`).toBe(false)
        expect(result?.message).toMatch(/^blend fails on case 0, part flaps\/left, zoom 1, seed 1: /)
        expect(result?.message).toMatch(plant.symptom)
      }))
  }
})

describe("still on Parcel's flaps, against the kernel's fade turned off", () => {
  it.effect("holds on the correct engine, having checked something", () =>
    Effect.map(lawOn("still", planted({}), flaps), ([result]) => {
      expect(result?.message).toBeUndefined()
      expect(result?.checked).toBeGreaterThan(0)
    }))

  it.effect("rejects it: a render that lands at rest shows whole at once", () =>
    Effect.map(lawOn("still", planted({ fadeIn: false }), flaps), ([result]) => {
      expect(result?.ok, "still passed the kernel's fade turned off").toBe(false)
      expect(result?.message).toMatch(
        /^still fails on case \d, part flaps\/(left|right), zoom 1, seed 1: mark \S+ jumped /
      )
    }))
})
