/**
 * Diagram's rows of the bad-usage matrix (specs/curation/03 §4, D1–D4) and the golden programs' type matrix (specs/08,
 * T3, T4, T7): a `Diagram` is an immutable struct whose Schema is `.schema`, `select` is typed by the collection's
 * element, `draw` is a `dual` that is never curried twice, and its error and requirements say what it needs. Each
 * `@ts-expect-error` fails the types gate if the line it covers compiles.
 */
import { describe, expect, expectTypeOf, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Part from "effect-diagram/Part"
import * as Solver from "effect-diagram/Solver"
import * as Text from "effect-diagram/Text"
import { Flowchart } from "effect-diagram/types/flowchart"
import type * as Flow from "effect-diagram/types/flowchart"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"

const model: Flow.Model_ = Flowchart.guide.example
const raw: unknown = model
const isFlowchart = /*#__PURE__*/ Schema.is(Flowchart.schema)

describe("Diagram is a struct, its Schema is .schema (D1, T7)", () => {
  it("a diagram is not a Schema", () => {
    // @ts-expect-error TS2740 D1, T7: the diagram is not a codec; decode with `Flowchart.schema`
    const asCodec: Schema.Codec<Flow.Model_, unknown> = Flowchart
    expectTypeOf(Flowchart.schema).toEqualTypeOf<Schema.Codec<Flow.Model_, unknown>>()
    expect([isFlowchart(raw), Schema.isSchema(asCodec), Schema.isSchema(Flowchart.schema)]).toEqual([true, false, true])
    expectTypeOf(Flowchart).toExtend<Diagram.Diagram<Flow.Model_, unknown>>()
    expect(Diagram.isDiagram(Flowchart)).toBe(true)
  })

  it("its members are read-only", () => {
    const rename = () => {
      // @ts-expect-error TS2540 T7: a diagram's members cannot be reassigned
      Flowchart.name = "other"
    }
    // A frozen object refuses the write in strict code, as a module is.
    expect(rename).toThrow(TypeError)
    expect([Object.isFrozen(Flowchart), Flowchart.name]).toEqual([true, "flowchart"])
  })
})

describe("select is typed by the collection's element (D2, T4)", () => {
  it("takes the element's own fields and their values", () => {
    expectTypeOf(Flowchart.select("nodes", { where: { shape: "diamond" } })).toEqualTypeOf<Part.Select>()
    expectTypeOf(Flowchart.select("edges", { where: { from: { in: ["write"] } } })).toEqualTypeOf<Part.Select>()
    // @ts-expect-error TS2353 D2: a field the element does not have
    Flowchart.select("nodes", { where: { nonExistent: 123 } })
    // @ts-expect-error TS2322 T4: a value of the wrong type for the field
    Flowchart.select("nodes", { where: { label: 123 } })
    // @ts-expect-error TS2345 T4: a collection the model does not have
    Flowchart.select("rows", {})
    expectTypeOf<Part.ElementOf<Flow.Model_, "nodes">>().toEqualTypeOf<Flow.Model_["nodes"][number]>()
  })
})

describe("draw is a dual, never curried twice (D3)", () => {
  it("takes the diagram first or last", () => {
    const curried = () =>
      // @ts-expect-error TS2345 D3: the v1 double-curried call
      Diagram.draw(Flowchart)(model)
    expectTypeOf(Diagram.draw(Flowchart, model)).toEqualTypeOf(Flowchart.pipe(Diagram.draw(model)))
    expectTypeOf(Diagram.drawTotal(Flowchart, model)).toEqualTypeOf(Flowchart.pipe(Diagram.drawTotal(model)))
    expectTypeOf(Diagram.check(Flowchart, raw)).toEqualTypeOf(Flowchart.pipe(Diagram.check(raw)))
    expect(curried).toBeTypeOf("function")
  })

  it("takes a model whose type says nothing, as JSON.parse gives it, and gives the diagram's own", () => {
    const untyped = () => {
      const parsed = JSON.parse("{}")
      expectTypeOf(Diagram.draw(Flowchart, parsed)).toEqualTypeOf(Diagram.draw(Flowchart, model))
      expectTypeOf(Diagram.drawTotal(Flowchart, parsed)).toEqualTypeOf(Diagram.drawTotal(Flowchart, model))
      expectTypeOf(Diagram.drawUnknown(Flowchart, {})).toEqualTypeOf(Diagram.drawUnknown(Flowchart, raw))
      expectTypeOf(Diagram.check(Flowchart, {})).toEqualTypeOf(Diagram.check(Flowchart, raw))
      expectTypeOf(Diagram.problems(Flowchart, {})).toEqualTypeOf(Diagram.problems(Flowchart, raw))
      expectTypeOf(Diagram.salvage(Flowchart, {})).toEqualTypeOf(Diagram.salvage(Flowchart, raw))
    }
    expect(untyped).toBeTypeOf("function")
  })

  it("takes such a model with options and the diagram last too, as 3.0 did", () => {
    const untyped = () => {
      const parsed = JSON.parse("{}")
      const budget = { maxParts: 9 }
      expectTypeOf(Flowchart.pipe(Diagram.draw(parsed, { width: 400 }))).toEqualTypeOf<
        Effect.Effect<Diagram.Drawn<typeof parsed>, Diagram.DrawError | Solver.LayoutError, Text.TextMetrics>
      >()
      expectTypeOf(Flowchart.pipe(Diagram.drawTotal(parsed, { width: 400 }))).toEqualTypeOf<
        Effect.Effect<Diagram.Drawn<typeof parsed>, never, Text.TextMetrics>
      >()
      expectTypeOf(Flowchart.pipe(Diagram.drawUnknown(parsed, { width: 400 })))
        .toEqualTypeOf(Diagram.drawUnknown(Flowchart, raw))
      expectTypeOf(Flowchart.pipe(Diagram.check(parsed, { budget }))).toEqualTypeOf(Diagram.check(Flowchart, raw))
      expectTypeOf(Flowchart.pipe(Diagram.problems(parsed, { budget }))).toEqualTypeOf(Diagram.problems(Flowchart, raw))
      expectTypeOf(Flowchart.pipe(Diagram.salvage(parsed, { budget }))).toEqualTypeOf(Diagram.salvage(Flowchart, raw))
    }
    expect(untyped).toBeTypeOf("function")
  })
})

describe("draw says what it needs and how it fails (D4, T3)", () => {
  it.effect("needs TextMetrics and fails DrawError or LayoutError", () => {
    // D4 runs the draw with nothing provided; here it is an Effect that is to need nothing. The Effect language
    // service reports the same missing service, which the expected error stands for here.
    // @effect-diagnostics missingEffectContext:off
    const unprovided = (): Effect.Effect<Diagram.Drawn<Flow.Model_>, Diagram.DrawError | Solver.LayoutError> =>
      // @ts-expect-error TS2375 D4, T3: no TextMetrics provided
      Diagram.draw(Flowchart, model)
    // @effect-diagnostics missingEffectContext:error
    expectTypeOf(Diagram.draw(Flowchart, model)).toEqualTypeOf<
      Effect.Effect<Diagram.Drawn<Flow.Model_>, Diagram.DrawError | Solver.LayoutError, Text.TextMetrics>
    >()
    expectTypeOf(Diagram.drawTotal(Flowchart, model)).toEqualTypeOf<
      Effect.Effect<Diagram.Drawn<Flow.Model_>, never, Text.TextMetrics>
    >()
    const provided = Diagram.draw(Flowchart, model).pipe(Effect.provide(Text.layerBuiltin))
    expectTypeOf(provided).toEqualTypeOf<
      Effect.Effect<Diagram.Drawn<Flow.Model_>, Diagram.DrawError | Solver.LayoutError>
    >()
    expectTypeOf<Diagram.Drawn<Flow.Model_>["model"]>().toEqualTypeOf<Flow.Model_>()
    return Effect.map(provided, (drawn) => expect([drawn.model, unprovided]).toEqual([model, expect.any(Function)]))
  })
})
