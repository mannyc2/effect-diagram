/** Png: a scene through resvg in WASM, on the look's canvas, its text in the default face, within 8,000 px. */
import { describe, expect, it, layer } from "@effect/vitest"
import * as Look from "effect-diagram/Look"
import * as Png from "effect-diagram/Png"
import * as Scene from "effect-diagram/Scene"
import * as Text from "effect-diagram/Text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import * as PlatformError from "effect/PlatformError"
import * as String from "effect/String"
import { resvgFace } from "../../render/src/internal/render/dataUrl.ts"
import { FontSet } from "../../render/src/internal/render/faces.ts"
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

/** The SVG text a rasterizer is handed. */
const handed = (scheme: "light" | "dark", look?: Look.Look) =>
  Effect.gen(function*() {
    const seen: Array<string> = []
    const fake = Layer.succeed(
      Png.Rasterizer,
      Png.Rasterizer.of({ rasterize: (svg) => Effect.sync(() => (seen.push(svg), new Uint8Array())) })
    )
    yield* Png.write(scene(200, 100), { scheme, look }).pipe(Effect.provide(fake))
    return seen[0] ?? ""
  })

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

  it.effect("opens sessions that draw frames as straight-alpha RGBA or as PNG", () =>
    Effect.gen(function*() {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="4" height="2"><rect width="2" height="2" ` +
        `fill="#ff0000" fill-opacity="0.5"/></svg>`
      const rgba = yield* framed(svg, { scale: 1, format: "rgba" })
      expect([rgba.width, rgba.height, rgba.data.length]).toEqual([4, 2, 32])
      // Straight alpha: half-covered red is still full red, at half alpha; the right half is clear.
      expect(rgba.data[0]).toBe(255)
      expect(Math.abs((rgba.data[3] ?? 0) - 128)).toBeLessThanOrEqual(1)
      expect([...rgba.data.subarray(8, 12)]).toEqual([0, 0, 0, 0])
      const png = yield* framed(svg, { scale: 2, format: "png" })
      expect(isPng(png.data)).toBe(true)
      expect([png.width, png.height]).toEqual([8, 4])
      expect(sizeOf(png.data)).toEqual([8, 4])
      const err = yield* Effect.flip(framed(svg, { scale: 0, format: "rgba" }))
      expect(err.reason).toContain("scale")
    }))

  it.effect("hands every frame the session's pictures, and a frame's own pictures to that frame alone", () =>
    Effect.gen(function*() {
      const red = yield* Png.Rasterizer.use((r) =>
        r.rasterize(
          `<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"><rect width="2" height="2" fill="#f00"/></svg>`,
          { scale: 1 }
        )
      )
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"><image href="${AT}" width="2" ` +
        `height="2"/></svg>`
      const given = yield* framed(svg, { scale: 1, format: "rgba", images: new Map([[AT, red]]) })
      expect([...given.data.subarray(0, 4)]).toEqual([255, 0, 0, 255])
      const own = yield* framed(svg, { scale: 1, format: "rgba" }, new Map([[AT, red]]))
      expect(own.data).toEqual(given.data)
      const none = yield* framed(svg, { scale: 1, format: "rgba" })
      expect(none.data[3]).toBe(0)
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
      const blank = yield* Png.write(scene(200, 100))
      const worded = yield* Png.write(scene(200, 100, [label]))
      expect(worded.length - blank.length).toBeGreaterThan(400)
    }))

  it.effect("lays the drawing on the look's canvas, per scheme, and refuses a colour that leaves its attribute", () =>
    Effect.gen(function*() {
      // The writer's own backing, once: nothing injects a second.
      const canvas = (svg: string) => {
        const all = [...String.matchAll(svg, /<rect width="100%" height="100%" fill="([^"]*)"\/>/g)]
        return all.length === 1 ? all[0]?.[1] : undefined
      }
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

  it.effect("keeps what resvg threw as the PngError's cause, its message as the reason (B9)", () =>
    Effect.gen(function*() {
      const r = yield* Png.Rasterizer
      const err = yield* Effect.flip(r.rasterize("<svg", { scale: 1 }))
      expect(err._tag).toBe("PngError")
      expect(err.cause).toBeInstanceOf(Error)
      expect(err.reason).toBe((err.cause as Error).message)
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
  it.effect("keeps a line that keeps its width, scaled to nothing, as it is: no line of infinite width", () =>
    Effect.gen(function*() {
      const seen: Array<string> = []
      const fake = Layer.succeed(
        Png.Rasterizer,
        Png.Rasterizer.of({ rasterize: (svg) => Effect.sync(() => (seen.push(svg), new Uint8Array())) })
      )
      // A box shrunk to nothing as a pop-in starts (its pose's scale 0): its world map flattens the plane, so there is
      // no width to divide its line by. It is written as given, 2 px wide under a map that draws nothing.
      const box: Scene.Mark = {
        _tag: "Rect",
        id: "box",
        role: "node",
        x: 10,
        y: 10,
        width: 40,
        height: 20,
        pose: { scale: 0 },
        paint: { fill: "none", stroke: "#000", strokeWidth: 2, strokeScaling: "fixed", dash: [4, 2] }
      }
      yield* Png.write(scene(100, 50, [box]), { scale: 1 }).pipe(Effect.provide(fake))
      const svg = seen[0] ?? ""
      expect(svg).not.toMatch(/Infinity|NaN/)
      expect(svg).toContain(`stroke-width="2"`)
      expect(svg).toContain(`stroke-dasharray="4 2"`)
    }))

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

  it.effect("does not cache transient load failures forever in layerWasm", () =>
    Effect.gen(function*() {
      const platform = yield* FileSystem.FileSystem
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
            : platform.readFile(file)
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
    }).pipe(Effect.provide(files)))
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

describe("FontSet", () => {
  it("tells apart faces whose digests collide, by their bytes", () => {
    // Two 8-byte faces whose 32-bit FNV-1a digests collide (1780423345, found by a birthday search): the digest alone
    // would keep the second set's faces under the first's files.
    const a = new FontSet([new Uint8Array([251, 164, 110, 147, 27, 139, 124, 180])])
    const b = new FontSet([new Uint8Array([203, 211, 129, 127, 87, 196, 65, 250])])
    expect(a.digest).toBe(b.digest)
    expect(Equal.equals(a, b)).toBe(false)
    expect(Equal.equals(a, new FontSet([new Uint8Array([251, 164, 110, 147, 27, 139, 124, 180])]))).toBe(true)
  })

  it("resvgFace accepts uppercase and mixed-case font MIME types", () => {
    const payload = "OTTO" // base64: T1RUTw==
    const expected = new TextEncoder().encode(payload)
    expect(resvgFace("DATA:FONT/OTF;BASE64,T1RUTw==")).toEqual(expected)
    expect(resvgFace("data:Font/TTF;base64,T1RUTw==")).toEqual(expected)
    expect(resvgFace("DATA:FONT/SFNT;BASE64,T1RUTw==")).toEqual(expected)
    expect(resvgFace("DATA:FONT/WOFF2;BASE64,T1RUTw==")).toBeUndefined()
  })
})
