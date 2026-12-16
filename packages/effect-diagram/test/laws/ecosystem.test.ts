/**
 * The ecosystem laws (`EcosystemLaws`): the opt-in integrations, each over a web, a model and a board of its own;
 * the encoder swap under every rasterizer this host has (`LayerTransparencyLaws.providerSubstitutionLaw`); the event
 * log's convergence on kanban (`./kanbanSync.ts`), whose mutants `./mutants.test.ts` plants.
 */
import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
import { describe, expect, it } from "@effect/vitest"
import * as Look from "effect-diagram/Look"
import * as Png from "effect-diagram/Png"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import * as EcosystemLaws from "effect-diagram/testing/Ecosystem"
import * as Text from "effect-diagram/Text"
import { Flowchart } from "effect-diagram/types/flowchart"
import type { Model_ as FlowModel } from "effect-diagram/types/flowchart"
import { Kanban } from "effect-diagram/types/kanban"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import { scenario } from "./kanbanSync.ts"

const { LayerTransparencyLaws } = Testing

const platform = Layer.merge(BunFileSystem.layer, Path.layer)

const rasterizers = [
  { name: "wasm", layer: Png.layerWasm.pipe(Layer.provide(platform)) },
  { name: "native", layer: Png.layerNative.pipe(Layer.provide(platform)) },
  { name: "auto", layer: Png.layerAuto.pipe(Layer.provide(platform)) }
]

/** A box that moves a pixel a frame, with a dot that stays. */
const card = (x: number): Scene.Scene =>
  Scene.repaint({
    ...Scene.empty(120, 90),
    type: "test",
    title: "card",
    description: "a card",
    marks: [
      {
        _tag: "Rect",
        id: "box",
        role: "node",
        x: 10 + x,
        y: 15,
        width: 60,
        height: 40,
        radius: 6,
        paint: { fill: "accent", stroke: "text", strokeWidth: 2 }
      },
      { _tag: "Ellipse", id: "dot", role: "node", cx: 100, cy: 70, rx: 8, ry: 8, paint: { fill: "muted" } }
    ]
  }, Look.standard)

describe("EcosystemLaws", () => {
  it.effect("assetsHttpSecurityLaw", () =>
    Effect.gen(function*() {
      const result = yield* EcosystemLaws.assetsHttpSecurityLaw
      expect(result).toEqual({ law: "assetsHttpSecurityLaw", ok: true })
    }))

  it.effect("agUiStreamProtocolLaw", () =>
    Effect.gen(function*() {
      const result = yield* EcosystemLaws.agUiStreamProtocolLaw(Flowchart)
      expect(result, result.message).toEqual({ law: "agUiStreamProtocolLaw", ok: true })
    }).pipe(Effect.provide(Layer.merge(Testing.fixedText(), Text.layerFontsBuiltin))))

  // Live: the law waits five seconds of the real clock for the board to take the theme.
  it.live("hotReloadServiceLaw", () =>
    Effect.gen(function*() {
      const result = yield* EcosystemLaws.hotReloadServiceLaw(Flowchart, Flowchart.guide.example as FlowModel)
      expect(result, result.message).toEqual({ law: "hotReloadServiceLaw", ok: true })
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("eventLogHlcConvergenceLaw", () =>
    Effect.gen(function*() {
      const result = yield* EcosystemLaws.eventLogHlcConvergenceLaw(Kanban, scenario)
      expect(result, result.message).toEqual({ law: "eventLogHlcConvergenceLaw", ok: true })
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("encoderSwapLaw, under every rasterizer", () =>
    Effect.gen(function*() {
      const scenes = Array.map(Array.range(0, 11), card)
      const results = yield* LayerTransparencyLaws.providerSubstitutionLaw(
        Effect.map(EcosystemLaws.encoderSwapLaw(scenes), Array.of),
        rasterizers
      )
      expect(results).toHaveLength(rasterizers.length)
      for (const r of results) expect(r, `${r.law}: ${r.message}`).toMatchObject({ ok: true })
    }).pipe(Effect.provide(Text.layerFontsBuiltin)), 120_000)
})
