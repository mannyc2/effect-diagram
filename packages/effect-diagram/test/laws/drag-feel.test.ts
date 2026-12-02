import { describe, expect, it } from "@effect/vitest"
import * as Drag from "effect-diagram/Drag"
import * as Testing from "effect-diagram/testing"
import { Flowchart } from "effect-diagram/types/flowchart"
import type { Model_ as Model } from "effect-diagram/types/flowchart"
import * as Effect from "effect/Effect"
import { branching, free, nested } from "../drag-models.ts"

const expectAll = (results: ReadonlyArray<Testing.FeelResult>, laws: ReadonlyArray<string>) => {
  for (const r of results) {
    if (laws.includes(r.law)) {
      expect(r.checked, `${r.law} checked nothing`).toBeGreaterThan(0)
      expect(r, `${r.law}: ${JSON.stringify(r.counterexample)}`).toMatchObject({ ok: true })
    }
  }
}

describe("the feel laws, by the drag fuzzer", () => {
  it.effect("hold for the generated drags of a flowchart", () =>
    Effect.gen(function*() {
      const results = yield* Testing.dragFeel(Flowchart, { models: [branching(14), branching(9)], runs: 24, seed: 3 })
      expectAll(results, ["reach", "still", "small", "order"])
    }).pipe(Effect.provide(Testing.fixedText())), 120_000)

  it.effect("hold when the pointer outruns the renders", () =>
    Effect.gen(function*() {
      const results = yield* Testing.dragFeel(Flowchart, {
        models: [branching(14), nested(14)],
        runs: 24,
        seed: 4,
        landRate: 0.1
      })
      expectAll(results, ["reach", "still", "small", "order"])
    }).pipe(Effect.provide(Testing.fixedText())), 120_000)

  it.effect("hold for groups in groups", () =>
    Effect.gen(function*() {
      const results = yield* Testing.dragFeel(Flowchart, { models: [nested(14)], runs: 16, seed: 11 })
      expectAll(results, ["reach", "still", "small", "order"])
    }).pipe(Effect.provide(Testing.fixedText())), 120_000)

  it.effect("hold on the rail, whose moves are places in reading order", () =>
    Effect.gen(function*() {
      const rail = { ...nested(14), layout: { engine: "rail" } } as Model
      const results = yield* Testing.dragFeel(Flowchart, { models: [rail], runs: 16, seed: 12 })
      expectAll(results, ["reach", "still", "small", "order"])
    }).pipe(Effect.provide(Testing.fixedText())), 120_000)

  it.effect("follow: a free move keeps the grabbed point under the pointer", () =>
    Effect.gen(function*() {
      const results = yield* Testing.dragFeel(Flowchart, {
        models: [free(8)],
        runs: 8,
        steps: 160,
        seed: 5,
        parts: (part) => part.startsWith("nodes/")
      })
      expectAll(results, ["reach", "still", "follow"])
    }).pipe(Effect.provide(Testing.fixedText())), 120_000)

  it.effect("blend: between moves every mark continuously", () =>
    Effect.gen(function*() {
      const blend: Drag.Override<Model> = (g) =>
        g.move === undefined
          ? g.all
          : Drag.between([g.stay, ...Drag.reach(g.move).map((c) => Drag.fixed<Model>(c))], { sharpness: 2 }).pipe(
            Drag.withFloating
          )
      const results = yield* Testing.dragFeel(Flowchart, {
        models: [branching(10)],
        runs: 8,
        steps: 240,
        seed: 9,
        parts: (part) => part.startsWith("nodes/"),
        drag: blend
      })
      expectAll(results, ["reach", "still", "blend"])
    }).pipe(Effect.provide(Testing.fixedText())), 120_000)
})
