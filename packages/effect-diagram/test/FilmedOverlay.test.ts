/** A timeline filmed to pixels: its last frame is the end itself, what is drawn over the scene still on it. */
import { expect, it } from "@effect/vitest"
import * as Frames from "effect-diagram/Frames"
import * as Motion from "effect-diagram/Motion"
import * as Scene from "effect-diagram/Scene"
import * as Text from "effect-diagram/Text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Stream from "effect/Stream"
import { rasterizer } from "./host.ts"

it.effect("films the last frame at the end itself, its overlays on", () =>
  Effect.gen(function*() {
    const red: Scene.Mark = {
      _tag: "Rect",
      id: "o",
      role: "node",
      x: 0,
      y: 0,
      width: 20,
      height: 20,
      paint: { fill: "#ff0000" }
    }
    // 90 ms at 30 fps: frames at 0, 33.3 and 66.7 ms, and the end at 90 (tick 3 is at 100, past the overlay).
    const timeline = Motion.empty.pipe(
      Motion.add(Motion.all([Motion.show(Scene.empty(20, 20)), Motion.overlay({ duration: 90, at: () => [red] })]))
    )
    const frames = yield* Stream.runCollect(Frames.stream(timeline, { fps: 30 }))
    expect(Array.map(frames, (f) => f.timeMs)).toEqual([0, 1000 / 30, 2000 / 30, 90])
    // The pixel at (10, 10), RGBA: the overlay's red on every frame, the last too.
    const at = (10 * 20 + 10) * 4
    expect(Array.map(frames, (f) => [...f.data.slice(at, at + 4)])).toEqual(Array.makeBy(4, () => [255, 0, 0, 255]))
  }).pipe(Effect.provide(Layer.merge(rasterizer, Text.layerFontsBuiltin))))
