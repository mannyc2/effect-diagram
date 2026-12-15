/**
 * The rate `glides` holds a continuous drag's frames to (spec 04 §4.1 items 3 and 5: twice what the listed renders
 * change per px of the pointer's move, and half a px), on m2-drag's slider (`../drag/slider.ts`) pressed at 50 with
 * marks drawn by the value beside the knob, on the real engine. Seed 1, as the gate runs (T1).
 */
import { describe, expect, it } from "@effect/vitest"
import * as Drag from "effect-diagram/Drag"
import type * as DragTesting from "effect-diagram/DragTesting"
import type * as Scene from "effect-diagram/Scene"
import * as Effect from "effect/Effect"
import { makeEngine } from "../../../drag/src/internal/drag/engine.ts"
import type { Driver } from "../../../drag/src/internal/drag/feel/driver.ts"
import { feelWith } from "../../../drag/src/internal/drag/feel/suite.ts"
import { defaultKernel } from "../../../drag/src/internal/drag/kernel.ts"
import { continuous, sceneAt, type Slider, slider } from "../drag/slider.ts"

/** The real engine, as the suite drives it. */
const real: Driver = {
  start: makeEngine(defaultKernel),
  reach: Drag.reach,
  mainMarks: Drag.mainMarks,
  grabOf: Drag.grabOf,
  grabPoint: Drag.grabPoint,
  feel: Drag.Feel
}

/** The slider at `value` with `marks` drawn after the knob, each by the value. */
const drawnWith = (value: number, marks: ReadonlyArray<(value: number) => Scene.Mark>): Scene.Scene => {
  const scene = sceneAt(value)
  return { ...scene, marks: [...scene.marks, ...marks.map((mark) => mark(value))] }
}

/** The slider dragged by its value (nudged 8 each way: listed at 42 and 58), `marks` drawn with it, pressed at 50. */
const rig = (marks: ReadonlyArray<(value: number) => Scene.Mark>) => ({
  target: slider({
    spec: (state: Slider) => continuous(state),
    render: (state: Slider) => Effect.succeed(drawnWith(state.value, marks))
  }),
  cases: [{ state: { value: 50 }, scene: drawnWith(50, marks) }]
})

/** `law` alone on a rig, at zoom 0.5, 1 and 2 unless given others. */
const lawOn = (
  driver: Driver,
  law: DragTesting.Law,
  on: ReturnType<typeof rig>,
  zoomLevels: ReadonlyArray<number> = [0.5, 1, 2]
) => Effect.map(feelWith(driver)(on.target, on.cases, { laws: [law], zoomLevels }), ([r]) => r)

/**
 * A bar along the top, as wide as the value: a mark the value moves that the pointer does not hold, so every landing
 * moves a mark half a px and fades in (spec 04 §4.1 item 2), as a Sankey's links do.
 */
const bar = (value: number): Scene.Mark => ({
  _tag: "Rect",
  id: "bar",
  role: "decoration",
  x: 20,
  y: 10,
  width: value,
  height: 10
})

// ── Words ─────────────────────────────────────────────────────────────────────

/** A caption at (20, 80) reading the value to a unit, 7 px a figure: other words at every unit, in one box. */
const caption = (value: number): Scene.Mark => {
  const words = `${Math.round(value)}`
  return {
    _tag: "Text",
    id: "caption",
    role: "label",
    x: 20,
    y: 80,
    lines: [words],
    widths: [7 * words.length],
    font: { family: "sans-serif", size: 12 },
    anchor: "start"
  }
}

describe("glides counts a text whose words the listed renders change", () => {
  /**
   * The caption reads other words at every unit, and each landing's fade crossfades them (morph text.ts): at zoom 1,
   * as the pointer goes 4 px from 46 to 42, the caption reading 50 fades 0.0625, 19.76 px of the 316.23 px diagonal,
   * a copy reading 46 coming in, against the 8.5 px that 1 px a px allows, the knob's and the bar's alone, read off
   * the listed renders' boxes. Those read 42 and 58: the caption fades whole between their anchors, 16 px apart,
   * 19.76 px a px.
   */
  it.effect("small holds on a caption whose words change as the value does, having checked something", () =>
    Effect.map(lawOn(real, "small", rig([bar, caption])), (result) => {
      expect(result?.message).toBeUndefined()
      expect(result?.checked).toBeGreaterThan(0)
    }))
})
