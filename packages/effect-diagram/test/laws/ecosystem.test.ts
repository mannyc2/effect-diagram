/**
 * The ecosystem laws (`EcosystemLaws`): the opt-in integrations, each over a web, a model and a board of its own;
 * the encoder swap under every rasterizer this host has (`LayerTransparencyLaws.providerSubstitutionLaw`); the event
 * log's convergence on kanban (`./kanbanSync.ts`), whose mutants `./mutants.test.ts` plants.
 */
import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
import { describe, it } from "@effect/vitest"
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
  it.effect("assetsHttpSecurityLaw", () => EcosystemLaws.assetsHttpSecurityLaw)

  it.effect("agUiStreamProtocolLaw", () =>
    EcosystemLaws.agUiStreamProtocolLaw(Flowchart).pipe(
      Effect.provide(Layer.merge(Testing.fixedText(), Text.layerFontsBuiltin))
    ))

  // Live: the law waits five seconds of the real clock for the board to take the theme.
  it.live("hotReloadServiceLaw", () =>
    EcosystemLaws.hotReloadServiceLaw(Flowchart, Flowchart.guide.example as FlowModel).pipe(
      Effect.provide(Testing.fixedText())
    ))

  it.effect("eventLogHlcConvergenceLaw", () =>
    EcosystemLaws.eventLogHlcConvergenceLaw(Kanban, scenario).pipe(Effect.provide(Testing.fixedText())))

  it.effect("encoderSwapLaw, under every rasterizer", () =>
    LayerTransparencyLaws.providerSubstitutionLaw(
      EcosystemLaws.encoderSwapLaw(Array.map(Array.range(0, 11), card)),
      rasterizers
    ).pipe(Effect.provide(Text.layerFontsBuiltin)), 120_000)
})
