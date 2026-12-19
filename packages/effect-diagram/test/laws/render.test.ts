/**
 * The render laws (`RenderLaws`) under each rasterizer this host has: resvg in WASM drawing in place, natively, and
 * as `layerAuto` picks it (`LayerTransparencyLaws.providerSubstitutionLaw`). The session on workers
 * (`layerWasmPool`) runs on Node's worker threads, which the tests start as a Node host would (its own
 * `Worker.WorkerPlatform` and `Worker.Spawner`).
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
import * as Fiber from "effect/Fiber"
import * as Inspectable from "effect/Inspectable"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import { nodeWorkers } from "../threads.ts"

const { LayerTransparencyLaws, RenderLaws } = Testing

const platform = Layer.merge(BunFileSystem.layer, Path.layer)

/** `layerWasmPool` on two of Node's worker threads. */
const pool = Png.layerWasmPool({ size: 2 }).pipe(Layer.provide(Layer.merge(platform, nodeWorkers)))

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

  it.effect("frames drawn on workers into the buffers they gave back allocate none, and a cut stream ends them", () =>
    Effect.gen(function*() {
      holds([
        yield* RenderLaws.framesSteadyStateAlloc(moving(100)),
        yield* RenderLaws.framesEarlyInterruptCleanup(moving(24))
      ])
    }).pipe(Effect.provide(Layer.merge(pool, Text.layerFontsBuiltin))))

  it.live("a frame interrupted on a worker is left to it, and the next frame is its own", () =>
    Effect.scoped(Effect.gen(function*() {
      const open = (yield* Png.Rasterizer).session
      if (open === undefined) return yield* Effect.die("the pool opens no sessions")
      const session = yield* open({ scale: 1, format: "rgba" })
      // A frame slow to draw (a wide blur over 1,600 px square), cut while the session's one worker draws it.
      const slow = `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1600"><defs><filter id="b">` +
        `<feGaussianBlur stdDeviation="60"/></filter></defs><rect width="1600" height="1600" fill="#4a7" ` +
        `filter="url(#b)"/></svg>`
      // The worker set up first, by a frame drawn: the slow frame is then on it when it is cut (it takes about 1 s).
      const tiny = `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>`
      yield* session.render(tiny)
      const cut = yield* Effect.forkChild(session.render(slow))
      yield* Effect.sleep("50 millis")
      yield* Fiber.interrupt(cut)
      // The next frame, 10 by 10, is its own: not the cut frame's answer, which the worker still sends once it is drawn.
      const next = yield* session.render(tiny)
      expect([next.width, next.height, next.data.length]).toEqual([10, 10, 10 * 10 * 4])
    })).pipe(Effect.provide(Png.layerWasmPool({ size: 1 }).pipe(Layer.provide(Layer.merge(platform, nodeWorkers))))))
})
