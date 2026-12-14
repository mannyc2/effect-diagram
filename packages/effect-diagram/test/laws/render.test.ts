/**
 * The render laws (`RenderLaws`) under each rasterizer this host has: resvg in WASM drawing in place, natively, and
 * as `layerAuto` picks it (`LayerTransparencyLaws.providerSubstitutionLaw`). The session on workers
 * (`layerWasmPool`) needs Web Workers: under Node, where the tests run, its run is skipped and `bench/reel.ts` checks
 * it under Bun.
 */
import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
import { describe, expect, it } from "@effect/vitest"
import * as Frames from "effect-diagram/Frames"
import * as Look from "effect-diagram/Look"
import * as Png from "effect-diagram/Png"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import * as Text from "effect-diagram/Text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Inspectable from "effect/Inspectable"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"

const { LayerTransparencyLaws, RenderLaws } = Testing

const platform = Layer.merge(BunFileSystem.layer, Path.layer)

const providers = [
  { name: "wasm", layer: Png.layerWasm.pipe(Layer.provide(platform)) },
  { name: "native", layer: Png.layerNative.pipe(Layer.provide(platform)) },
  { name: "auto", layer: Png.layerAuto.pipe(Layer.provide(platform)) }
]

/** A card in the standard look: a filled box with a line round it, and a dot. */
const card = (x = 0): Scene.Scene =>
  Scene.repaint({
    ...Scene.empty(160, 120),
    type: "test",
    title: "card",
    description: "a card",
    marks: [
      {
        _tag: "Rect",
        id: "box",
        role: "node",
        x: 20 + x,
        y: 20,
        width: 90,
        height: 60,
        radius: 8,
        paint: { fill: "accent", stroke: "text", strokeWidth: 2 }
      },
      { _tag: "Ellipse", id: "dot", role: "node", cx: 130, cy: 90, rx: 12, ry: 12, paint: { fill: "muted" } }
    ]
  }, Look.standard)

/** Frames that each move the card a pixel: none repeats the one before. */
const moving = (n: number): ReadonlyArray<Scene.Scene> => Array.map(Array.range(0, n - 1), (i) => card(i % 40))

/** A polaroid with a soft shadow and paper grain, the camera panning over it two whole pixels a frame. */
const polaroid = (frame: number): Scene.Scene => ({
  ...Scene.empty(240, 180),
  defs: {
    effects: {
      lift: { _tag: "Shadow", dx: 0, dy: 3, blur: 6, color: "#000" },
      paper: { _tag: "Grain", amount: 0.35, size: 1, seed: 7, color: "#553" }
    }
  },
  groups: [{ id: "card", effect: ["lift", "paper"] }],
  camera: [1, 0, 0, 1, -2 * frame, 0],
  marks: [
    {
      _tag: "Rect",
      id: "paper",
      role: "node",
      group: "card",
      x: 40,
      y: 30,
      width: 120,
      height: 110,
      paint: { fill: "#fafaf5" }
    },
    {
      _tag: "Rect",
      id: "photo",
      role: "node",
      group: "card",
      x: 50,
      y: 40,
      width: 100,
      height: 75,
      paint: { fill: "#4a7" }
    }
  ]
})

const reel: Frames.Seekable = {
  durationMs: (11 * 1000) / 30,
  sample: (time) => polaroid(Math.round((time * 30) / 1000)),
  viewport: undefined
}

const holds = (results: ReadonlyArray<Testing.LawResult>) => {
  for (const r of results) {
    expect(r, `${r.law}: ${r.message} at ${Inspectable.toStringUnknown(r.counterexample)}`).toMatchObject({ ok: true })
  }
}

describe("RenderLaws", () => {
  it.effect("each law holds under every rasterizer", () =>
    Effect.gen(function*() {
      const suite = Effect.all([
        RenderLaws.pngLiteralParity(card()),
        RenderLaws.pngLiteralParity(card(), { scheme: "dark", scale: 2 }),
        RenderLaws.pngStrokeScalingParity(),
        RenderLaws.pngStrokeScalingParity(2),
        RenderLaws.framesSinglePass(moving(24)),
        RenderLaws.framesSteadyStateAlloc(moving(40)),
        RenderLaws.framesEarlyInterruptCleanup(moving(24)),
        RenderLaws.framesReusePixelParity(reel)
      ], { concurrency: 1 })
      const results = yield* LayerTransparencyLaws.providerSubstitutionLaw(suite, providers)
      expect(results).toHaveLength(8 * providers.length)
      holds(results)
    }).pipe(Effect.provide(Text.layerFontsBuiltin)), 120_000)

  it.effect("twenty lookups of one picture at once, and more after, read it once", () =>
    Effect.gen(function*() {
      holds([yield* RenderLaws.assetBatchDedup])
    }))

  it.effect.skipIf(typeof Worker === "undefined")(
    "frames drawn on workers into the buffers they gave back allocate none",
    () =>
      Effect.gen(function*() {
        holds([yield* RenderLaws.framesSteadyStateAlloc(moving(100))])
      }).pipe(
        Effect.provide(
          Layer.merge(Png.layerWasmPool({ size: 2 }).pipe(Layer.provide(platform)), Text.layerFontsBuiltin)
        )
      )
  )
})
