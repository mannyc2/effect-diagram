/** What a draw takes of the look around it: the look itself, and a short list of series colours for every lane. */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Look from "effect-diagram/Look"
import * as Testing from "effect-diagram/testing"
import * as Text from "effect-diagram/Text"
import { GitGraph } from "effect-diagram/types/gitgraph"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as String from "effect/String"
import { example, Toy } from "./toy.ts"

describe("Look.Current", () => {
  const draw = (options?: Diagram.DrawOptions) => Effect.map(Diagram.draw(Toy, example, options), (d) => d.scene.look)

  it.effect("a draw given no look takes the look around it, standard unless provided; an explicit look wins", () =>
    Effect.gen(function*() {
      expect(yield* draw()).toBe(Look.standard.name)
      expect(yield* draw().pipe(Effect.provide(Look.layer(Look.print)))).toBe(Look.print.name)
      expect(yield* draw({ look: Look.contrast }).pipe(Effect.provide(Look.layer(Look.print)))).toBe(Look.contrast.name)
      expect(yield* draw().pipe(Look.withOverride({ name: "mine" }))).toBe("mine")
    }).pipe(Effect.provide(Text.layerBuiltin)))
})

describe("categorical colours", () => {
  // A GitGraph lane past the look's last colour painted a token its scene's palette lacked, drawn as nothing, so a drag
  // over it snapped its ring away at rest (the `still` law on GitGraph).
  it.effect("paint a GitGraph's every lane from a short override's colours", () =>
    Effect.gen(function*() {
      const model: GitGraph = {
        look: { light: { categorical: ["red"] } },
        branches: [{ id: "a" }, { id: "b", from: "a" }, { id: "c", from: "a" }, { id: "d", from: "a" }],
        commits: [{ branch: "a" }, { branch: "b" }, { branch: "c" }, { branch: "d", merge: "a" }]
      }
      const { scene } = yield* Diagram.drawTotal(GitGraph, model)
      const tokens = Array.flatMap(scene.marks, (m) => [m.paint?.fill, m.paint?.stroke])
      const categorical = Array.filter(tokens, (t): t is string =>
        t !== undefined && String.startsWith("categorical.")(t))
      expect(new Set(categorical).size).toBeGreaterThan(1)
      for (const t of categorical) {
        expect(scene.palette[t]?.light, t).toBe("red")
      }
    }).pipe(Effect.provide(Testing.TestTextMetrics.layer())))
})
