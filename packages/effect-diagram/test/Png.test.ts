/** Png: a scene through resvg in WASM, on the look's canvas, its text in the default face, within 8,000 px. */
import { expect, layer } from "@effect/vitest"
import * as Look from "effect-diagram/Look"
import * as Png from "effect-diagram/Png"
import * as Scene from "effect-diagram/Scene"
import * as Text from "effect-diagram/Text"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import * as PlatformError from "effect/PlatformError"
import * as fs from "node:fs"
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
      const slash = { ...Look.standard, light: { ...Look.standard.light, canvas: "rgb(255 255 255 / 0.9)" } }
      expect(canvas(yield* handed("light", slash))).toBe("rgb(255 255 255 / 0.9)")
      const ssrf = { ...Look.standard, light: { ...Look.standard.light, canvas: "url(//evil.example/x.svg)" } }
      expect(canvas(yield* handed("light", ssrf))).toBe("#fff")
      const unbal = { ...Look.standard, light: { ...Look.standard.light, canvas: "rgb(1, 2" } }
      expect(canvas(yield* handed("light", unbal))).toBe("#fff")
    }))

  it.effect("rejects zero, negative, or non-finite scale", () =>
    Effect.gen(function*() {
      for (const scale of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
        const err = yield* Effect.flip(Png.write(scene(100, 50), { scale }))
        expect(err._tag).toBe("PngError")
        expect(err.reason).toContain("scale")
      }
    }))

  it.effect("S5: scopes CSS variable resolution strictly to <style> blocks (never mutates <title> or <tspan>)", () =>
    Effect.gen(function*() {
      const r = yield* Png.Rasterizer
      const withPoisonTitle =
        `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="40"><title>--ed-accent:#ff0000;</title>` +
        `<style>.a{--ed-accent:#0000ff;fill:var(--ed-accent)}</style>` +
        `<rect class="a" width="40" height="40"/><text x="50" y="25" font-size="12"><tspan>var(--ed-accent)</tspan></text></svg>`
      const expectedBlue = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="40"><title>clean</title>` +
        `<style>.a{--ed-accent:#0000ff;fill:#0000ff}</style>` +
        `<rect class="a" width="40" height="40"/><text x="50" y="25" font-size="12"><tspan>var(--ed-accent)</tspan></text></svg>`
      const wrongRed = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="40"><title>clean</title>` +
        `<style>.a{fill:#ff0000}</style>` +
        `<rect class="a" width="40" height="40"/><text x="50" y="25" font-size="12"><tspan>#0000ff</tspan></text></svg>`
      const [actual, expected, bad] = [
        yield* r.rasterize(withPoisonTitle, { scale: 1 }),
        yield* r.rasterize(expectedBlue, { scale: 1 }),
        yield* r.rasterize(wrongRed, { scale: 1 })
      ]
      expect(actual).toEqual(expected)
      expect(actual).not.toEqual(bad)
    }))

  it.effect("does not cache transient load failures forever in layerWasm", () =>
    Effect.gen(function*() {
      let failOnce = true
      const flaky = FileSystem.layerNoop({
        readFile: (file) =>
          failOnce
            ? Effect.suspend(() => {
              failOnce = false
              return Effect.fail(PlatformError.systemError({
                _tag: "NotFound",
                module: "FileSystem",
                method: "readFile",
                pathOrDescriptor: file
              }))
            })
            : Effect.sync(() => new Uint8Array(fs.readFileSync(file)))
      })
      const flakyLayer = Layer.merge(
        Layer.fresh(Png.layerWasm).pipe(Layer.provide(Layer.merge(flaky, Path.layer))),
        Text.layerFontsBuiltin
      )
      yield* Effect.gen(function*() {
        const first = yield* Effect.flip(Png.write(scene(80, 40), { scale: 1 }))
        expect(first._tag).toBe("PngError")
        const second = yield* Png.write(scene(80, 40), { scale: 1 })
        expect(isPng(second)).toBe(true)
      }).pipe(Effect.provide(flakyLayer))
    }))
})
