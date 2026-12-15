/**
 * A landing at rest from black to white, under `still` (spec 04 law 2): no mark changes faster than a whole fade over
 * `admitMs`, a whole change of colour (black to white) counted as the scene's diagonal, its lightness read as one sees
 * it, through okhsl's toe (`Lr`). Seed 1, as the gate runs (T1).
 *
 * The slider at its stops 50 and 150 (`../drag/slider.ts`), with a lamp no drag moves: a 20 × 20 box at the track's
 * corner, black (#000000) at 50 and white (#ffffff) at 150. `still` rests at each stop with the held renders let
 * through, so one lands at rest over the other, and its fade mixes the lamp in premultiplied OKLab (`Morph.between`),
 * its lightness L from 0 to 1 (or back) at a whole fade per `admitMs`: 8.33 / 120 = 0.0694 a 120 Hz frame.
 *
 * The toe is `Lr = (x + √(x² + 4 k2 k3 L)) / 2`, `x = k3 L − k1`, with k1 = 0.206, k2 = 0.03 and k3 = 1.206 / 1.03 =
 * 1.1709, so its slope is `(k3 + (x k3 + 2 k2 k3) / √(x² + 4 k2 k3 L)) / 2`: 0.17 at black, 1.141 at L 0.5, and 1.165
 * at white (x = 0.9649, √1.0715 = 1.0351), its steepest from black to white. Near white, then, the lamp's `Lr` moves
 * up to 1.165 × 0.0694 = 0.0809 of a whole change a frame: up to 25.58 px of the 316.23 px diagonal (300 × 100), where
 * `still` allows 316.23 × 0.0694 = 21.96 px, with the pointer's travel within the rest (0.8 px at most) and half a px:
 * 23.26 px at most. A fade paced by the toe's steepest slope, over 1.165 `admitMs`, moves it 21.96 px a frame at most.
 * Faded over `admitMs`, the law found the lamp jump 25.41 px at rest.
 */
import { describe, expect, it } from "@effect/vitest"
import * as DragTesting from "effect-diagram/DragTesting"
import type * as Scene from "effect-diagram/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { sceneAt, slider, stops } from "../drag/slider.ts"

/** The slider at `value` with its lamp: black at 50, white at every other value. */
const litAt = (value: number): Scene.Scene => {
  const scene = sceneAt(value)
  const lamp: Scene.Mark = {
    _tag: "Rect",
    id: "lamp",
    role: "node",
    x: 270,
    y: 10,
    width: 20,
    height: 20,
    paint: { fill: value === 50 ? "#000000" : "#ffffff" }
  }
  return { ...scene, marks: [...scene.marks, lamp] }
}

/** The slider's stops 50 and 150, each drawn with its lamp. */
const lit = slider({ spec: () => stops([50, 150]), render: (state) => Effect.succeed(litAt(state.value)) })

/** Pressed at each stop. */
const cases = Array.map([50, 150], (value) => ({ state: { value }, scene: litAt(value) }))

describe("a landing at rest from black to white", () => {
  it.effect("fades the lamp no faster than a whole fade over admitMs as the toe reads it: still holds", () =>
    Effect.map(DragTesting.feel(lit, cases, { laws: ["still"], zoomLevels: [1] }), ([result]) => {
      expect(result?.message).toBeUndefined()
      expect(result?.ok).toBe(true)
      expect(result?.checked).toBeGreaterThan(0)
    }))
})
