/** Png: a scene through resvg in WASM, on the look's canvas, its text in the default face, within 8,000 px. */
import { describe, expect, it, layer } from "@effect/vitest"
import * as Look from "effect-diagram/Look"
import * as Png from "effect-diagram/Png"
import * as Scene from "effect-diagram/Scene"
import * as Text from "effect-diagram/Text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import * as String from "effect/String"
import { stored } from "../../render/src/internal/render/storedPng.ts"
import { files, isPng, rasterizer, sizeOf } from "./host.ts"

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

/** A frame through a session of the program's rasterizer, with pictures only it draws. */
const framed = (svg: string, options: Png.SessionOptions, images?: ReadonlyMap<string, Uint8Array>) =>
  Effect.scoped(Effect.gen(function*() {
    const open = (yield* Png.Rasterizer).session
    if (open === undefined) return yield* Effect.die("the rasterizer opens no sessions")
    return yield* (yield* open(options)).render(svg, images)
  }))

/** An address the frames name a picture by, which they cannot load themselves. */
const AT = "https://effect-diagram.invalid/0"

/** A picture's pixels, drawn through a session at its own size: straight-alpha RGBA. */
const pixels = (png: Uint8Array) => {
  const [w, h] = sizeOf(png)
  return framed(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><image href="${AT}" width="${w}" height="${h}"/></svg>`,
    { scale: 1, format: "rgba" },
    new Map([[AT, png]])
  )
}

/** The largest difference between two pictures' channels. */
const apart = (a: Uint8Array, b: Uint8Array): number => {
  expect(a.length).toBe(b.length)
  let most = 0
  for (const [i, v] of a.entries()) most = Math.max(most, Math.abs(v - (b[i] ?? 0)))
  return most
}

/** A drawing of what resvg draws differently with care: lines at fractional places, a blur, text and an alpha edge. */
const busy = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80"><defs><filter id="s"><feGaussianBlur ` +
  `stdDeviation="3"/></filter></defs><rect x="10.3" y="8.6" width="50" height="40" rx="6" fill="#3a7" ` +
  `filter="url(#s)"/><circle cx="80.5" cy="40.25" r="22" fill="#e63" fill-opacity="0.6"/><path d="M5 70 C40 ` +
  `50 80 90 115 60" stroke="#123" stroke-width="2.5" fill="none"/><text x="12" y="74" font-size="11">Frames</text></svg>`

layer(Layer.merge(rasterizer, Text.layerFontsBuiltin))("Png", (it) => {
  it.effect("lays the drawing on the canvas, on nothing, or on a colour (`background`)", () =>
    Effect.gen(function*() {
      const back = (svg: string) => /<rect width="100%" height="100%"[^>]*\/>/.exec(svg)?.[0]
      const seen: Array<string> = []
      const fake = Layer.succeed(
        Png.Rasterizer,
        Png.Rasterizer.of({ rasterize: (svg) => Effect.sync(() => (seen.push(svg), new Uint8Array())) })
      )
      for (const background of ["transparent", "#123456", "canvas"]) {
        yield* Png.write(scene(200, 100), { background }).pipe(Effect.provide(fake))
      }
      expect(back(seen[0] ?? "")).toBeUndefined()
      expect(back(seen[1] ?? "")).toBeDefined()
      expect(seen[1]).toContain("#123456")
      expect(back(seen[2] ?? "")).toContain(`fill="${Look.standard.light.canvas}"`)
      // Drawn: nothing behind the marks is clear, a colour is that colour.
      const clear = yield* pixels(yield* Png.write(scene(20, 10), { scale: 1, background: "transparent" }))
      expect(clear.data[3]).toBe(0)
      const tinted = yield* pixels(yield* Png.write(scene(20, 10), { scale: 1, background: "#123456" }))
      expect([...tinted.data.subarray(0, 4)]).toEqual([0x12, 0x34, 0x56, 255])
    }))

  it.effect("reads a stored PNG back as the pixels it was made from, across deflate's blocks", () =>
    Effect.gen(function*() {
      for (const [w, h] of [[1, 1], [3, 2], [200, 100]] as const) {
        const rgba = new Uint8Array(w * h * 4)
        // Opaque pixels only: a clear one keeps no colour once drawn.
        for (let i = 0; i < rgba.length; i++) rgba[i] = i % 4 === 3 ? 255 : (i * 37 + (i >> 9)) % 256
        const png = stored(w, h, rgba)
        expect(isPng(png)).toBe(true)
        expect(sizeOf(png)).toEqual([w, h])
        expect((yield* pixels(png)).data).toEqual(rgba)
      }
    }))

  it.effect("draws text, in the default face resvg is handed as TrueType", () =>
    Effect.gen(function*() {
      const blank = yield* Png.write(scene(200, 100))
      const worded = yield* Png.write(scene(200, 100, [label]))
      expect(worded.length - blank.length).toBeGreaterThan(400)
    }))

  it.effect("says that resvg crashed when it did, by itself and in a session, and draws the next picture", () =>
    Effect.gen(function*() {
      const r = yield* Png.Rasterizer
      // resvg 2.6 panics on a layer that lies wholly past what it keeps around its canvas, and what it was drawing then
      // can't be freed: that it can't is not why the picture failed.
      const crash = `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="10"><g opacity="0.5">` +
        `<rect x="-500" width="20" height="10"/></g></svg>`
      const alone = yield* Effect.flip(r.rasterize(crash, { scale: 1 }))
      const inSession = yield* Effect.flip(framed(crash, { scale: 1, format: "rgba" }))
      for (const err of [alone, inSession]) {
        expect(err.reason).toMatch(/^resvg crashed on this drawing \(.*unreachable/i)
        expect(err.cause).toBeInstanceOf(WebAssembly.RuntimeError)
      }
      expect(isPng(yield* r.rasterize(busy, { scale: 1 }))).toBe(true)
    }))
})

layer(Layer.merge(rasterizer, Text.layerFontsBuiltin))("Png", (it) => {
  it.effect("draws a fading mark far off the canvas, which resvg cannot, as nothing", () =>
    Effect.gen(function*() {
      // resvg 2.6 panics on a layer (an opacity under 1) that lies wholly past what it keeps around its canvas: WASM
      // throws `unreachable` and the native module aborts. A zoomed camera leaves a morph's entering marks there.
      const fading = (id: string, x: number, y: number, opacity: number): Scene.Mark => ({
        _tag: "Rect",
        id,
        role: "node",
        x,
        y,
        width: 20,
        height: 20,
        paint: { fill: "#000", opacity }
      })
      const png = yield* Png.write(
        scene(100, 50, [
          fading("left", -500, 10, 0.5),
          fading("above", 10, -500, 0.25),
          fading("right", 500, 10, 0.5),
          fading("below", 10, 500, 0.25),
          fading("gone", 10, 10, 0)
        ]),
        { scale: 1, background: "#fff" }
      )
      // Nothing of them is drawn: every pixel is the white it is laid on.
      const rgba = yield* pixels(png)
      expect([rgba.width, rgba.height]).toEqual([100, 50])
      expect(Array.every(Array.fromIterable(rgba.data), (b) => b === 255)).toBe(true)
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
      const actual = yield* r.rasterize(withPoisonTitle, { scale: 1 })
      const expected = yield* r.rasterize(expectedBlue, { scale: 1 })
      const bad = yield* r.rasterize(wrongRed, { scale: 1 })
      expect(actual).toEqual(expected)
      expect(actual).not.toEqual(bad)
    }))
})

const local = Layer.merge(files, Path.layer)

describe("Png sessions on other engines", () => {
  /** Frames of `busy` through a session of `engine`, `n` at once, each at a different scale. */
  const drawn = (engine: Layer.Layer<Png.Rasterizer, Png.PngError>, n: number) =>
    Effect.scoped(Effect.gen(function*() {
      const open = (yield* Png.Rasterizer).session
      if (open === undefined) return yield* Effect.die("the rasterizer opens no sessions")
      const session = yield* open({ scale: 2, format: "rgba" })
      return yield* Effect.forEach(globalThis.Array.from({ length: n }, (_, i) => i), (i) =>
        session.render(String.replace(busy, `x="10.3"`, `x="${10.3 + i}"`)), { concurrency: n })
    })).pipe(Effect.provide(engine))

  it.effect(
    "draws on worker threads (layerWasmPool) the frames layerWasm draws in place, where there are Web Workers",
    () =>
      Effect.gen(function*() {
        const pooled = Png.layerWasmPool({ size: 2 }).pipe(Layer.provide(Layer.merge(local, Png.layerWebWorkers)))
        // Node has no Web Workers (the tests run there by default): the layer that gives them says so.
        if (typeof Worker === "undefined") {
          const err = yield* Effect.flip(drawn(pooled, 1))
          expect(err.reason).toContain("Png.layerWebWorkers needs Web Workers")
          return
        }
        const pool = yield* drawn(pooled, 6)
        const wasm = yield* drawn(rasterizer, 6)
        expect(Array.map(pool, (f) => [f.width, f.height])).toEqual(
          globalThis.Array.from({ length: 6 }, () => [240, 160])
        )
        for (const [i, frame] of pool.entries()) expect(frame.data).toEqual(wasm[i]?.data)
      }),
    30_000
  )

  it.effect("draws natively (layerNative) what WASM draws, within a level", () =>
    Effect.gen(function*() {
      const native = yield* drawn(Png.layerNative.pipe(Layer.provide(local)), 2)
      const wasm = yield* drawn(rasterizer, 2)
      for (const [i, frame] of native.entries()) {
        expect([frame.width, frame.height]).toEqual([240, 160])
        expect(apart(frame.data, wasm[i]?.data ?? new Uint8Array())).toBeLessThanOrEqual(1)
      }
    }), 30_000)
})
