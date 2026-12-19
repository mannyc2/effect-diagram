/**
 * `Png.layerAuto` on a host where resvg's native module does not load: it falls through to resvg in WASM, on workers
 * where there are Web Workers and in place where there are none, and draws the PNG `Png.layerWasm` draws. With neither
 * package it still builds, and its PNGs fail naming the one to install.
 */
import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
import { afterEach, describe, expect, it } from "@effect/vitest"
import * as Look from "effect-diagram/Look"
import * as Png from "effect-diagram/Png"
import * as Scene from "effect-diagram/Scene"
import * as Text from "effect-diagram/Text"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import { vi } from "vitest"

// Hoisted with the mock below, which runs before the module's own constants are there.
const missing = vi.hoisted(() => (name: string) => () => {
  throw new Error(`Cannot find package '${name}'`)
})

// The host has no native resvg: importing it fails as a missing package does.
vi.mock("@resvg/resvg-js", missing("@resvg/resvg-js"))

const scene = Scene.repaint(
  {
    ...Scene.empty(80, 40),
    type: "test",
    title: "t",
    description: "d",
    marks: [{ _tag: "Rect", id: "box", role: "node", x: 10, y: 10, width: 40, height: 20, paint: { fill: "accent" } }]
  },
  Look.standard
)

const platform = Layer.merge(BunFileSystem.layer, Path.layer)

const on = (layer: typeof Png.layerAuto) =>
  Effect.provide(Layer.merge(layer.pipe(Layer.provide(platform)), Text.layerFontsBuiltin))

const engine = Effect.map(Png.Rasterizer, (r) => r.engine)

describe("Png.layerAuto with no native resvg", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.doUnmock("@resvg/resvg-wasm")
  })

  it.effect("the native layer itself fails its PNGs, naming its package", () =>
    Effect.gen(function*() {
      const error = yield* Effect.flip(Png.write(scene))
      expect(error.reason).toContain("@resvg/resvg-js")
    }).pipe(on(Png.layerNative)))

  it.effect("falls through to WASM in place where there are no Web Workers, and draws what layerWasm draws", () =>
    Effect.gen(function*() {
      vi.stubGlobal("Worker", undefined)
      const auto = yield* Effect.all({ engine, png: Png.write(scene) }, { concurrency: 1 }).pipe(on(Png.layerAuto))
      expect(auto.engine).toBe("resvg-wasm")
      expect([...auto.png.subarray(1, 4)]).toEqual([0x50, 0x4e, 0x47])
      expect(auto.png).toEqual(yield* Png.write(scene).pipe(on(Png.layerWasm)))
    }))

  it.effect("falls through to WASM on workers where there are Web Workers", () =>
    Effect.gen(function*() {
      // Never started: a pool starts its workers with a session.
      vi.stubGlobal("Worker", class {})
      expect(yield* engine.pipe(on(Png.layerAuto))).toBe("resvg-wasm-pool")
    }))

  it.effect("with no WASM either, builds still, and a PNG fails with the package to install", () =>
    Effect.gen(function*() {
      vi.doMock("@resvg/resvg-wasm", missing("@resvg/resvg-wasm"))
      const error = yield* Effect.flip(Png.write(scene)).pipe(on(Png.layerAuto))
      expect(error._tag).toBe("PngError")
      expect(error.reason).toContain("bun add @resvg/resvg-wasm")
    }))
})
