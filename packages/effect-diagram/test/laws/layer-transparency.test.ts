/**
 * Layer transparency (PAT-19, PAT-20) on the values and services there are today: every built-in type's Mermaid codec
 * and the type itself, the layout engines a type ships and one of a user's own, a board's view adapter, all held as
 * copies and proxies; Layout's empty registry; and those laws again under each TextMetrics provider.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import * as Layout from "effect-diagram/Layout"
import * as Testing from "effect-diagram/testing"
import * as Text from "effect-diagram/Text"
import * as Types from "effect-diagram/Types"
import { Flowchart } from "effect-diagram/types/flowchart"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { example, Toy } from "../toy.ts"

const Laws = Testing.LayerTransparencyLaws

/** A user's own engine: layered's placement under its own name, which no type ships and no built-in holds. */
const mine = Layout.engine({
  name: "mine",
  honors: [],
  run: (graph, spacing, options) => Layout.layered.run(graph, spacing, options)
})

const flow = Flowchart.guide.example as typeof Flowchart.schema.Type

const allHold = (results: ReadonlyArray<Testing.LawResult>) => {
  for (const r of results) expect(r, `${r.law}: ${r.message}`).toMatchObject({ ok: true })
}

/** The laws that need TextMetrics: engines and diagrams wrapped, and Layout's registry. */
const measured = Effect.all([
  Laws.engineWrapping(Flowchart, flow, Layout.layered),
  Laws.engineWrapping(Flowchart, flow, Layout.grid),
  Laws.engineWrapping(Toy, example, mine),
  Laws.diagramWrapping(Toy),
  Laws.layoutZeroGlobalStateLaw(Flowchart, flow, mine),
  Laws.layoutZeroGlobalStateLaw(Toy, example, mine)
], { concurrency: 1 })

describe("LayerTransparencyLaws", () => {
  it.effect("every built-in Mermaid codec reads and writes the same held as a copy or a proxy", () =>
    Effect.gen(function*() {
      const results = yield* Effect.forEach(Types.all, Laws.codecWrapping, { concurrency: 1 })
      expect(results).toHaveLength(Types.folders.length)
      allHold(results)
    }))

  it.effect("every built-in type draws the same held as a copy or a proxy", () =>
    Effect.gen(function*() {
      allHold(yield* Effect.forEach(Types.all, (codec) => Laws.diagramWrapping(codec.diagram), { concurrency: 1 }))
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("engines draw the same held as a copy or a proxy, and Layout registers nothing of its own", () =>
    Effect.gen(function*() {
      const results = yield* measured
      expect(Array.map(results, (r) => r.law)).toEqual([
        "wrapping: layout engine layered",
        "wrapping: layout engine grid",
        "wrapping: layout engine mine",
        "wrapping: diagram toy",
        "layout zero global state",
        "layout zero global state"
      ])
      allHold(results)
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("a board reads the same through a copy or a proxy of it, or of its view adapter", () =>
    Effect.gen(function*() {
      const board = yield* Board.make(Toy, example)
      const result = yield* Laws.boardWrapping(board, [
        { part: "nodes/draft", into: "groups/work" },
        { part: "nodes/done", into: "groups/work" }
      ])
      allHold([result])
    }).pipe(Effect.scoped, Effect.provide(Testing.fixedText())))

  it.effect("the laws hold under every TextMetrics provider", () =>
    Effect.gen(function*() {
      const results = yield* Laws.providerSubstitutionLaw(measured, [
        { name: "builtin", layer: Text.layerBuiltin },
        { name: "tables", layer: Layer.provide(Text.layerTables, Text.layerFontsBuiltin) },
        { name: "fixed", layer: Testing.fixedText() }
      ])
      expect(results).toHaveLength(18)
      expect(results[0]?.law).toBe("wrapping: layout engine layered (under builtin)")
      allHold(results)
    }))

  it.effect("a value a module knew only by identity fails the law", () =>
    Effect.gen(function*() {
      const known = new WeakSet<object>()
      const value = { name: "kept" }
      known.add(value)
      const result = yield* Laws.wrappingLaw("a value known by identity", value, (v) => Effect.succeed(known.has(v)))
      expect(result).toMatchObject({ ok: false, counterexample: { wrap: "copy" } })
    }))
})
