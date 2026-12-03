/** Png: a scene through resvg in WASM, on the look's canvas, its text in the default face, within 8,000 px. */
import { expect, layer } from "@effect/vitest"
import * as Look from "effect-diagram/Look"
import * as Png from "effect-diagram/Png"
import * as Scene from "effect-diagram/Scene"
import * as Text from "effect-diagram/Text"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { isPng, rasterizer, sizeOf } from "./host.ts"

const label: Scene.Mark = {
  _tag: "Text",
  id: "a-label",
  part: "a",
  role: "label",
  x: 100,
  y: 50,
  lines: ["Write the model"],
  widths: [110],
  font: { family: "Geist", size: 14 },
  anchor: "middle",
  paint: { fill: "text" }
}
const scene = (width: number, height: number, marks: ReadonlyArray<Scene.Mark> = []): Scene.Scene =>
  Scene.repaint({ ...Scene.empty(width, height), type: "test", title: "t", description: "d", marks }, Look.standard)

/** The SVG text a rasterizer is handed. */
const handed = (scheme: "light" | "dark", look?: Look.Look) =>
  Effect.gen(function*() {
    const seen: Array<string> = []
    const fake = Layer.succeed(Png.Rasterizer, {
      rasterize: (svg) => Effect.sync(() => (seen.push(svg), new Uint8Array()))
    })
    yield* Png.write(scene(200, 100), { scheme, look }).pipe(Effect.provide(fake))
    return seen[0] ?? ""
  })

layer(Layer.merge(rasterizer, Text.layerFontsBuiltin))("Png", (it) => {
  it.effect("draws at twice the scene's size by default, at `scale` otherwise", () =>
    Effect.gen(function*() {
      const two = yield* Png.write(scene(200, 100))
      expect(isPng(two)).toBe(true)
      expect(sizeOf(two)).toEqual([400, 200])
      expect(sizeOf(yield* Png.write(scene(200, 100), { scale: 1 }))).toEqual([200, 100])
    }))

  it.effect("keeps the longer side within 8,000 px", () =>
    Effect.gen(function*() {
      expect(sizeOf(yield* Png.write(scene(5000, 100)))).toEqual([8000, 160])
    }))

  it.effect("draws text, in the default face resvg is handed as TrueType", () =>
    Effect.gen(function*() {
      const [blank, worded] = [yield* Png.write(scene(200, 100)), yield* Png.write(scene(200, 100, [label]))]
      expect(worded.length - blank.length).toBeGreaterThan(400)
    }))

  it.effect("lays the drawing on the look's canvas, per scheme, and refuses a colour that leaves its attribute", () =>
    Effect.gen(function*() {
      const canvas = (svg: string) => /^<svg[^>]*><rect width="100%" height="100%" fill="([^"]*)"\/>/.exec(svg)?.[1]
      expect(canvas(yield* handed("light"))).toBe(Look.standard.light.canvas)
      const dark = Look.standard.dark ?? Look.standard.light
      expect(canvas(yield* handed("dark", Look.standard))).toBe(dark.canvas)
      const odd = { ...Look.standard, light: { ...Look.standard.light, canvas: "red\" onload=\"x" } }
      expect(canvas(yield* handed("light", odd))).toBe("#fff")
    }))
})
