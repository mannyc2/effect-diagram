import { describe, expect, it } from "@effect/vitest"
import * as Elk from "effect-diagram/Elk"
import * as Layout from "effect-diagram/Layout"
import * as Testing from "effect-diagram/testing"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"

const { LayerTransparencyLaws, SolverLaws } = Testing

const suite = Effect.all([
  SolverLaws.effectEngineSinglePassLaw({ runs: 20 }),
  SolverLaws.capabilitiesHonestLaw({ runs: 20 }),
  SolverLaws.routeTotalLaw({ runs: 20 })
], { concurrency: 1, discard: true })

const providers = [
  ...Array.map(Layout.builtins, (engine) => ({ name: engine.name, layer: Layout.layerEngine(engine) })),
  { name: "builtins", layer: Layout.layerBuiltins },
  { name: "elk", layer: Elk.layerElk }
]

describe("the solver laws", () => {
  it.effect(
    "hold under every solver provider",
    () => LayerTransparencyLaws.providerSubstitutionLaw(suite, providers),
    120_000
  )

  it.effect("catch a solver that claims a rule it keeps only in its own sense", () =>
    Effect.gen(function*() {
      const claimed = Layout.capabilitiesOf(Layout.grid)
      const boastful = {
        ...Layout.grid,
        capabilities: { ...claimed, honours: new Set<Layout.Tag>([...claimed.honours, "Pin"]) }
      }
      const result = yield* SolverLaws.capabilitiesHonestLaw({ runs: 5 }).pipe(
        Effect.flip,
        Effect.provide(Layout.layerEngine(boastful))
      )
      expect(result.message).toContain("Pin is honoured but")
    }))
})
