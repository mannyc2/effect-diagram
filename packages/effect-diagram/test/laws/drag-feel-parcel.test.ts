/**
 * `blend` on Parcel's flaps (`examples/parcel`), against the plants m2-v1-out found it let through: the kernel's fade
 * turned off, so a render that lands shows whole at once (drag-semantics §5), and the lid's vary saving its opening in
 * steps of 10° or 45°, or dropped back to where the drag began on every other half degree, so the lid flickers. Each is
 * planted as m2-v1-out planted it: the fade through the engine's kernel seam, the lid in the patch its vary saves
 * (Parcel's `varied`), which the drag renders and a drop lands. `blend` rejects each, and holds, having checked
 * something, on the correct engine and lid. Parcel's starts and drags are those its own feel laws run from
 * (`examples/parcel/test/feel-laws.ts`), at zoom 1, seed 1.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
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

/** `blend` alone on the flaps from every start, at zoom 1. */
const blendOn = (driver: Driver, target: Diagram.DragTarget<State>) =>
  Effect.flatMap(cases, (all) => feelWith(driver)(target, all, { laws: ["blend"], zoomLevels: [1] })).pipe(
    Effect.provide(Testing.fixedText())
  )

/** A plant: what it does, its engine and lid, and the symptom `blend` reports. */
interface Plant {
  readonly name: string
  readonly driver: Driver
  readonly target: Diagram.DragTarget<State>
  readonly symptom: RegExp
}

/** A frame shows more of a fade than the pointer pays for: a render shown whole. */
const UNPACED = /: mark \S+ moved \d+\.\d\d px in a frame, past the \d+\.\d\d px a frame pays of a fade$/

/** The state shown jumps, however its picture fades. */
const JUMPS = /: the state shown jumped: mark \S+ moved \d+\.\d\d px as the pointer moved \d\.\d\d px$/

const PLANTS: ReadonlyArray<Plant> = [
  {
    name: "the kernel's fade turned off: a render that lands shows whole at once",
    driver: planted({ fadeIn: false }),
    target: flaps,
    symptom: UNPACED
  },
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

/**
 * Merged with m2-drag's item 20 (the engine reads the grabbed point where the press holds it), `blend` meets the
 * feel's off-flap press on the correct engine and lid: `boxOf` maps a placed flap a second time, so the feel presses
 * it 172 to 189 px off, and walking the pointer through the poses' places walks the held point as far off them, where
 * the flap's nearest open jumps across its arc (case 2, flaps/left: the state shown moves body.inside 609.32 px as the
 * pointer moves 1.48 px). Pressed on the flap, it holds (`OFF_FLAP_WALK` in `examples/parcel/test/feel-laws.ts`).
 */
const OFF_FLAP_WALK = "the feel presses the flap off it and walks the held point off the poses' places " +
  "(feel/space.ts boxOf; m2-feel-laws, M2)"

describe("blend on Parcel's flaps", () => {
  it.effect.fails(`holds on the correct engine and lid, having checked something; fails: ${OFF_FLAP_WALK}`, () =>
    Effect.map(blendOn(planted({}), flaps), ([result]) => {
      expect(result?.message).toBeUndefined()
      expect(result?.checked).toBeGreaterThan(0)
    }))

  for (const plant of PLANTS) {
    it.effect(`rejects ${plant.name}`, () =>
      Effect.map(blendOn(plant.driver, plant.target), ([result]) => {
        expect(result?.ok, `blend passed ${plant.name}`).toBe(false)
        expect(result?.message).toMatch(/^blend fails on case \d, part flaps\/(left|right), zoom 1, seed 1: /)
        expect(result?.message).toMatch(plant.symptom)
      }))
  }
})
