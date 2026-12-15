/**
 * A landing at rest from black to white, under `still` (spec 04 law 2): no mark changes faster than a whole fade over
 * `admitMs`, a whole change of colour (black to white) counted as the scene's diagonal, its lightness read as one sees
 * it, through okhsl's toe (`Lr`). Seed 1, as the gate runs (T1).
 *
 * The slider at its stops 50 and 150 (`../drag/slider.ts`), with a lamp no drag moves: a 20 × 20 box at the track's
 * corner, black (#000000) at 50 and white (#ffffff) at 150. `still` rests at each stop with the held renders let
 * through, so one lands at rest over the other, and its fade mixes the lamp in premultiplied OKLab (`Morph.between`),
 * its lightness L from 0 to 1 (or back) evenly: over `admitMs`, 8.33 / 120 = 0.0694 a 120 Hz frame.
 *
 * The toe is `Lr = (x + √(x² + 4 k2 k3 L)) / 2`, `x = k3 L − k1`, with k1 = 0.206, k2 = 0.03 and k3 = 1.206 / 1.03 =
 * 1.1709, so its slope is `(k3 + (x k3 + 2 k2 k3) / √(x² + 4 k2 k3 L)) / 2`: 0.17 at black, 1.141 at L 0.5, and 1.165
 * at white (x = 0.9649, √1.0715 = 1.0351), its steepest from black to white. Near white, then, a fade over `admitMs`
 * moves the lamp's `Lr` up to 1.165 × 0.0694 = 0.0809 of a whole change a frame, where `still` allows 0.0694 of the
 * diagonal, with the pointer's travel within the rest and half a px. Paced by the toe's steepest slope, over 1.165
 * `admitMs`, it moves 0.0694 at most.
 *
 * Each frame's colour is written to whole bytes of sRGB (scene's `Color`), each channel up to half a byte off the mix,
 * so a change between two frames may be off by both frames' rounding: `still` allows it, past the pace and the travel,
 * the most half a byte in each channel of each frame moves what it reads, where that passes the half px (spec 04 law 2,
 * BYTE_ROUNDS). Near white a byte is 0.0030 of L, 0.0035 of `Lr`. Drawn 0.4 times as large (120 × 40, its diagonal
 * 126.49 px), a byte is 0.44 px: paced, a frame moves the lamp 8.78 px and a byte's 0.44 at most, within the 9.28
 * allowed at rest with no travel; unpaced, up to 1.165 × 8.78 = 10.23 px, and the law found it jump 10.16 px where 9.58
 * were allowed.
 *
 * Drawn as it is (300 × 100, its diagonal 316.23 px), a frame of case 1 at zoom 1 takes the lamp from #d8d8d8 to
 * #c4c4c4. Grey, each is its lightness alone: 216 / 255 = 0.84706 is 0.68671 linear, L = ∛0.68671 = 0.88224, `Lr`
 * 0.86290; 196 / 255 = 0.76863 is 0.55201, L 0.82032, `Lr` 0.79092. The change, 0.07198 of a whole one, is 22.76 px,
 * where the pace allows 316.23 × 8.33 / 120 = 21.96 and the pointer's travel 0.10. Half a byte in each channel, red
 * and green one way and blue the other, moves their reading most, a and b with L: 0.0019863 of a whole change at
 * #d8d8d8, 0.63 px, and 0.0020215 at #c4c4c4, 0.64 px, 1.11 times what half a byte of grey moves L's toe (0.56 and 0.57
 * px). So the frame is allowed 21.96 + 0.10 + 0.63 + 0.64 = 23.33 px, where the half px allowed 22.56.
 *
 * The rounding allowed is a byte a change, half for each frame, so a fade a byte past its pace sits at the bound; one
 * 2 bytes a frame past it fails (`hurried`).
 */
import { describe, expect, it } from "@effect/vitest"
import * as Drag from "effect-diagram/Drag"
import * as DragTesting from "effect-diagram/DragTesting"
import type * as Scene from "effect-diagram/Scene"
import * as Units from "effect-diagram/Units"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { makeEngine } from "../../../drag/src/internal/drag/engine.ts"
import type { Driver } from "../../../drag/src/internal/drag/feel/driver.ts"
import { feelWith } from "../../../drag/src/internal/drag/feel/suite.ts"
import { defaultKernel } from "../../../drag/src/internal/drag/kernel.ts"
import { sceneAt, slider, stops } from "../drag/slider.ts"

/** The slider at `value`, drawn `scale` times as large, with its lamp: black at 50, white at every other value. */
const litAt = (value: number, scale: number): Scene.Scene => {
  const scene = sceneAt(value, scale)
  const lamp: Scene.Mark = {
    _tag: "Rect",
    id: "lamp",
    role: "node",
    x: 270 * scale,
    y: 10 * scale,
    width: 20 * scale,
    height: 20 * scale,
    paint: { fill: value === 50 ? "#000000" : "#ffffff" }
  }
  return { ...scene, marks: [...scene.marks, lamp] }
}

/** The slider's stops 50 and 150, drawn `scale` times as large with its lamp, pressed at each. */
const lamp = (scale: number) => ({
  target: slider({
    scale,
    spec: () => stops([50, 150], scale),
    render: (state) => Effect.succeed(litAt(state.value, scale))
  }),
  cases: Array.map([50, 150], (value) => ({ state: { value }, scene: litAt(value, scale) }))
})

/** `still` on the lamp drawn `scale` times as large, on the drag every caller gets. */
const stillAt = (scale: number) =>
  DragTesting.feel(lamp(scale).target, lamp(scale).cases, { laws: ["still"], zoomLevels: [1] })

/**
 * The real engine fading its landings over 109.11 ms where the feel the laws read says 120: a frame near white moves
 * the lamp 316.23 × 8.33 / 109.11 = 24.15 px, 2.19 px past the 21.96 its pace allows, 2 bytes of white (255 to 254 is
 * 1.10 px of the diagonal as the toe reads it).
 */
const hurried: Driver = {
  start: (target, options) =>
    Effect.provide(makeEngine(defaultKernel)(target, options), Drag.layerFeel({ admitMs: Units.Ms.set(109.11) })),
  reach: Drag.reach,
  mainMarks: Drag.mainMarks,
  grabOf: Drag.grabOf,
  grabPoint: Drag.grabPoint,
  feel: Drag.Feel
}

describe("a landing at rest from black to white", () => {
  it.effect("fades the lamp no faster than a whole fade over admitMs as the toe reads it: still holds", () =>
    Effect.map(stillAt(0.4), ([result]) => {
      expect(result?.message).toBeUndefined()
      expect(result?.ok).toBe(true)
      expect(result?.checked).toBeGreaterThan(0)
    }))

  it.effect("on a 316 px diagonal, each frame's colour allowed its rounding to a written byte: still holds", () =>
    Effect.map(stillAt(1), ([result]) => {
      expect(result?.message).toBeUndefined()
      expect(result?.ok).toBe(true)
      expect(result?.checked).toBeGreaterThan(0)
    }))

  /**
   * Case 1's first frame of the fade from white writes #e9e9e9: 233 / 255 = 0.91373 is 0.81485 linear, L 0.93403, `Lr`
   * 0.92317, so the lamp moves 0.07683 of a whole change, 24.30 px. The pointer travelled 0.29 px, from (47.8590,
   * 52.6501) to (47.6459, 52.8523). White's rounding is half a byte of grey down, 0.55 px (a channel written 255 was
   * no more than 255), and #e9e9e9's, red and green one way and blue the other, 0.62 px: allowed, 21.96 + 0.29 + 0.55
   * + 0.62 = 23.42 px.
   */
  it.effect("on a 316 px diagonal, rejects a fade 2 bytes a frame past its pace: the engine hurried to 109.11 ms", () =>
    Effect.map(feelWith(hurried)(lamp(1).target, lamp(1).cases, { laws: ["still"], zoomLevels: [1] }), ([result]) => {
      expect(result?.message).toBe(
        "still fails on case 1, part knob, zoom 1, seed 1: mark lamp jumped 24.30 px at rest"
      )
      expect(result?.counterexample).toMatchObject({ found: { allowed: expect.closeTo(23.42, 2) } })
    }))
})
