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
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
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

/** The laws that need TextMetrics: engines and diagrams wrapped, and Layout's registry. */
const measured = Effect.all([
  Laws.engineWrapping(Flowchart, flow, Layout.layered),
  Laws.engineWrapping(Flowchart, flow, Layout.grid),
  Laws.engineWrapping(Toy, example, mine),
  Laws.diagramWrapping(Toy),
  Laws.layoutZeroGlobalStateLaw(Flowchart, flow, mine),
  Laws.layoutZeroGlobalStateLaw(Toy, example, mine)
], { concurrency: 1, discard: true })

describe("LayerTransparencyLaws", () => {
  it.effect("every built-in Mermaid codec reads and writes the same held as a copy or a proxy", () =>
    Effect.gen(function*() {
      expect(Types.all).toHaveLength(Types.folders.length)
      yield* Effect.forEach(Types.all, Laws.codecWrapping, { concurrency: 1, discard: true })
    }))

  it.effect("every built-in type draws the same held as a copy or a proxy", () =>
    Effect.forEach(Types.all, (codec) => Laws.diagramWrapping(codec.diagram), { concurrency: 1, discard: true }).pipe(
      Effect.provide(Testing.fixedText())
    ))

  it.effect("engines draw the same held as a copy or a proxy, and Layout registers nothing of its own", () =>
    measured.pipe(Effect.provide(Testing.fixedText())))

  it.effect("a board reads the same through a copy or a proxy of it, or of its view adapter", () =>
    Effect.gen(function*() {
      const board = yield* Board.make(Toy, example)
      yield* Laws.boardWrapping(board, [
        { part: "nodes/draft", into: "groups/work" },
        { part: "nodes/done", into: "groups/work" }
      ])
    }).pipe(Effect.scoped, Effect.provide(Testing.fixedText())))

  it.effect("the laws hold under every TextMetrics provider", () =>
    Laws.providerSubstitutionLaw(measured, [
      { name: "builtin", layer: Text.layerBuiltin },
      { name: "tables", layer: Layer.provide(Text.layerTables, Text.layerFontsBuiltin) },
      { name: "fixed", layer: Testing.fixedText() }
    ]))

  it.effect("every provider is tried, and each failure names the one it was under", () =>
    Effect.gen(function*() {
      const broken = Laws.wrappingLaw("a measure", {}, () => Effect.map(Text.TextMetrics, () => ({})), {
        equivalence: () => false
      })
      const failed = yield* Effect.exit(Laws.providerSubstitutionLaw(broken, [
        { name: "builtin", layer: Text.layerBuiltin },
        { name: "fixed", layer: Testing.fixedText() }
      ]))
      const reasons = Exit.isFailure(failed) ? Array.filter(failed.cause.reasons, Cause.isFailReason) : []
      expect(Array.map(reasons, (r) => r.error.law)).toEqual([
        "wrapping: a measure (under builtin)",
        "wrapping: a measure (under fixed)"
      ])
    }))

  it.effect("a value a module knew only by identity fails the law", () =>
    Effect.gen(function*() {
      const known = new WeakSet<object>()
      const value = { name: "kept" }
      known.add(value)
      const failure = yield* Effect.flip(
        Laws.wrappingLaw("a value known by identity", value, (v) => Effect.succeed(known.has(v)))
      )
      expect(failure).toMatchObject({ counterexample: { wrap: "copy" } })
    }))
})
