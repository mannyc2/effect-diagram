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
 * Each frame's colour is written to whole bytes of sRGB (scene's `Color`), up to half a byte off the mix, so a frame's
 * change up to a byte more; near white a byte is 0.0030 of L, 0.0035 of `Lr`. Drawn 0.4 times as large (120 × 40, its
 * diagonal 126.49 px), a byte is 0.44 px: paced, a frame moves the lamp 8.78 px and a byte's 0.44 at most, within the
 * 9.28 allowed at rest with no travel; unpaced, up to 1.165 × 8.78 = 10.23 px, and the law found it jump 10.16 px
 * where 9.58 were allowed. Drawn as it is (300 × 100, 316.23 px), a byte is 1.10 px, past the half px (`BYTE_ROUNDS`).
 */
import { describe, expect, it } from "@effect/vitest"
import * as DragTesting from "effect-diagram/DragTesting"
import type * as Scene from "effect-diagram/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { sceneAt, slider, stops } from "../drag/slider.ts"

const BYTE_ROUNDS = "a fade's colours are written to whole bytes of sRGB (scene Color.ts `written`), each frame's " +
  "up to half a byte off the mix, and near white a byte is 0.0035 of a whole change as `still` reads lightness: 1.10 " +
  "px of the slider's 316.23 px diagonal, past the half px the law allows over a whole fade's pace, so the lamp, its " +
  "landing paced by the toe, jumps 22.76 px where 22.56 are allowed (m2-diagnose wrote alpha to four places for " +
  "ALPHA_ROUNDS; the channels, or the law's reading of them, M2)"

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

/** `still` on the slider's stops 50 and 150, drawn `scale` times as large with its lamp, pressed at each. */
const stillAt = (scale: number) =>
  DragTesting.feel(
    slider({
      scale,
      spec: () => stops([50, 150], scale),
      render: (state) => Effect.succeed(litAt(state.value, scale))
    }),
    Array.map([50, 150], (value) => ({ state: { value }, scene: litAt(value, scale) })),
    { laws: ["still"], zoomLevels: [1] }
  )

describe("a landing at rest from black to white", () => {
  it.effect("fades the lamp no faster than a whole fade over admitMs as the toe reads it: still holds", () =>
    Effect.map(stillAt(0.4), ([result]) => {
      expect(result?.message).toBeUndefined()
      expect(result?.ok).toBe(true)
      expect(result?.checked).toBeGreaterThan(0)
    }))

  it.effect.fails(`on a 316 px diagonal, holds still too: ${BYTE_ROUNDS}`, () =>
    Effect.map(stillAt(1), ([result]) => {
      expect(result?.message).toBeUndefined()
      expect(result?.ok).toBe(true)
    }))
})
