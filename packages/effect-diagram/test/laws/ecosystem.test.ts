/**
 * The ecosystem laws (`EcosystemLaws`): the opt-in integrations, each over a web, a model and a board of its own.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Testing from "effect-diagram/testing"
import * as Text from "effect-diagram/Text"
import { Flowchart } from "effect-diagram/types/flowchart"
import type { Model_ as FlowModel } from "effect-diagram/types/flowchart"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"

const { EcosystemLaws } = Testing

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
})
