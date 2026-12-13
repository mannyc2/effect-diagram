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
], { concurrency: 1 })

const providers = [
  ...Array.map(Layout.builtins, (engine) => ({ name: engine.name, layer: Layout.layerEngine(engine) })),
  { name: "builtins", layer: Layout.layerBuiltins },
  { name: "elk", layer: Elk.layerElk }
]

describe("the solver laws", () => {
  it.effect("hold under every solver provider", () =>
    Effect.gen(function*() {
      const results = yield* LayerTransparencyLaws.providerSubstitutionLaw(suite, providers)
      expect(results).toHaveLength(providers.length * 3)
      expect(Array.map(Array.filter(results, (r) => !r.ok), (r) => `${r.law}: ${r.message ?? ""}`)).toEqual([])
    }), 120_000)

  it.effect("catch a solver that claims a rule it keeps only in its own sense", () =>
    Effect.gen(function*() {
      const claimed = Layout.capabilitiesOf(Layout.stress)
      const boastful = { ...Layout.stress, capabilities: { ...claimed, honours: new Set([...claimed.honours, "Pin"]) } }
      const result = yield* SolverLaws.capabilitiesHonestLaw({ runs: 5 }).pipe(
        Effect.provide(Layout.layerEngine(boastful))
      )
      expect(result).toMatchObject({ ok: false })
      expect(result.message).toContain("Pin is honoured but")
    }))
})
