/** Png on a host without its optional peer, @resvg/resvg-wasm: the error names the package and how to install it. */
import { expect, layer } from "@effect/vitest"
import * as Look from "effect-diagram/Look"
import * as Png from "effect-diagram/Png"
import * as Scene from "effect-diagram/Scene"
import * as Text from "effect-diagram/Text"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { vi } from "vitest"
import { rasterizer } from "./host.ts"

// The host has no resvg: importing it fails as a missing package does.
vi.mock("@resvg/resvg-wasm", () => {
  throw new Error("Cannot find package '@resvg/resvg-wasm'")
})

const scene = Scene.repaint({ ...Scene.empty(200, 100), type: "test", title: "t", description: "d" }, Look.standard)

layer(Layer.merge(rasterizer, Text.layerFontsBuiltin))("Png without resvg", (it) => {
  it.effect("fails its PNGs with a PngError that names the package to install", () =>
    Effect.gen(function*() {
      const error = yield* Effect.flip(Png.write(scene))
      expect(error._tag).toBe("PngError")
      expect(error.reason).toMatch(/^PNGs need @resvg\/resvg-wasm, an optional peer dependency that did not load \(/)
      expect(error.reason).toContain("bun add @resvg/resvg-wasm")
    }))
})
