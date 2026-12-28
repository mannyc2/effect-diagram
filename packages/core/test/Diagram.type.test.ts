/**
 * `Diagram`'s rows of the bad-usage matrix (specs/curation/03 §4, D1–D4) and the golden programs' type matrix
 * (specs/08, T3, T4, T7): a `Diagram` is an immutable struct whose Schema is `.schema`, `select` is typed by the
 * collection's element, `draw` is a `dual` that is never curried twice, and its error and requirements say what it
 * needs. Each `@ts-expect-error` fails the types gate if the line it covers compiles.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import type * as Part from "@effect-diagram/doc/Part"
import type * as Solver from "@effect-diagram/layout/Solver"
import * as Text from "@effect-diagram/text/Text"
import { describe, expect, expectTypeOf, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { example, type Model, Toy } from "./toy.ts"

const raw: unknown = example
const isToy = /*#__PURE__*/ Schema.is(Toy.schema)

describe("Diagram is a struct, its Schema is .schema (D1, T7)", () => {
  it("a diagram is not a Schema", () => {
    // @ts-expect-error TS2740 D1, T7: the diagram is not a codec; decode with `Toy.schema`
    const asCodec: Schema.Codec<Model, typeof Model.Encoded> = Toy
    expectTypeOf(Toy.schema).toEqualTypeOf<Schema.Codec<Model, typeof Model.Encoded>>()
    expect([isToy(raw), Schema.isSchema(asCodec), Schema.isSchema(Toy.schema)]).toEqual([true, false, true])
    expectTypeOf(Toy).toExtend<Diagram.Diagram<Model, typeof Model.Encoded>>()
    expect(Diagram.isDiagram(Toy)).toBe(true)
  })

  it("its members are read-only", () => {
    const rename = () => {
      // @ts-expect-error TS2540 T7: a diagram's members cannot be reassigned
      Toy.name = "other"
    }
    // A frozen object refuses the write in strict code, as a module is.
    expect(rename).toThrow(TypeError)
    expect([Object.isFrozen(Toy), Toy.name]).toEqual([true, "toy"])
  })
})

describe("select is typed by the collection's element (D2, T4)", () => {
  it("takes the element's own fields and their values", () => {
    expectTypeOf(Toy.select("nodes", { where: { label: "Draft" } })).toEqualTypeOf<Part.Select>()
    expectTypeOf(Toy.select("edges", { where: { from: { in: ["draft"] } } })).toEqualTypeOf<Part.Select>()
    // @ts-expect-error TS2353 D2: a field the element does not have
    Toy.select("nodes", { where: { nonExistent: 123 } })
    // @ts-expect-error TS2322 T4: a value of the wrong type for the field
    Toy.select("nodes", { where: { label: 123 } })
    // @ts-expect-error TS2345 T4: a collection the model does not have
    Toy.select("rows", {})
    expectTypeOf<Part.ElementOf<Model, "nodes">>().toEqualTypeOf<Model["nodes"][number]>()
  })
})

describe("draw is a dual, never curried twice (D3)", () => {
  it("takes the diagram first or last", () => {
    const curried = () =>
      // @ts-expect-error TS2345 D3: the v1 double-curried call
      Diagram.draw(Toy)(example)
    expectTypeOf(Diagram.draw(Toy, example)).toEqualTypeOf(Toy.pipe(Diagram.draw(example)))
    expectTypeOf(Diagram.drawTotal(Toy, example)).toEqualTypeOf(Toy.pipe(Diagram.drawTotal(example)))
    expectTypeOf(Diagram.check(Toy, raw)).toEqualTypeOf(Toy.pipe(Diagram.check(raw)))
    expect(curried).toBeTypeOf("function")
  })

  it("takes a model whose type says nothing, as JSON.parse gives it, and gives the diagram's own", () => {
    const untyped = () => {
      const parsed = JSON.parse("{}")
      expectTypeOf(Diagram.draw(Toy, parsed)).toEqualTypeOf(Diagram.draw(Toy, example))
      expectTypeOf(Diagram.drawTotal(Toy, parsed)).toEqualTypeOf(Diagram.drawTotal(Toy, example))
      expectTypeOf(Diagram.drawUnknown(Toy, {})).toEqualTypeOf(Diagram.drawUnknown(Toy, raw))
      expectTypeOf(Diagram.check(Toy, {})).toEqualTypeOf(Diagram.check(Toy, raw))
      expectTypeOf(Diagram.problems(Toy, {})).toEqualTypeOf(Diagram.problems(Toy, raw))
      expectTypeOf(Diagram.salvage(Toy, {})).toEqualTypeOf(Diagram.salvage(Toy, raw))
    }
    expect(untyped).toBeTypeOf("function")
  })

  it("takes such a model with options and the diagram last too, as 3.0 did", () => {
    const untyped = () => {
      const parsed = JSON.parse("{}")
      const budget = { maxParts: 9 }
      expectTypeOf(Toy.pipe(Diagram.draw(parsed, { width: 400 }))).toEqualTypeOf<
        Effect.Effect<Diagram.Drawn<typeof parsed>, Diagram.DrawError | Solver.LayoutError, Text.TextMetrics>
      >()
      expectTypeOf(Toy.pipe(Diagram.drawTotal(parsed, { width: 400 }))).toEqualTypeOf<
        Effect.Effect<Diagram.Drawn<typeof parsed>, never, Text.TextMetrics>
      >()
      expectTypeOf(Toy.pipe(Diagram.drawUnknown(parsed, { width: 400 })))
        .toEqualTypeOf(Diagram.drawUnknown(Toy, raw))
      expectTypeOf(Toy.pipe(Diagram.check(parsed, { budget }))).toEqualTypeOf(Diagram.check(Toy, raw))
      expectTypeOf(Toy.pipe(Diagram.problems(parsed, { budget }))).toEqualTypeOf(Diagram.problems(Toy, raw))
      expectTypeOf(Toy.pipe(Diagram.salvage(parsed, { budget }))).toEqualTypeOf(Diagram.salvage(Toy, raw))
    }
    expect(untyped).toBeTypeOf("function")
  })
})

describe("draw says what it needs and how it fails (D4, T3)", () => {
  it.effect("needs TextMetrics and fails DrawError or LayoutError", () => {
    // D4 runs the draw with nothing provided; here it is an Effect that is to need nothing. The Effect language
    // service reports the same missing service, which the expected error stands for here.
    // @effect-diagnostics missingEffectContext:off
    const unprovided = (): Effect.Effect<Diagram.Drawn<Model>, Diagram.DrawError | Solver.LayoutError> =>
      // @ts-expect-error TS2375 D4, T3: no TextMetrics provided
      Diagram.draw(Toy, example)
    // @effect-diagnostics missingEffectContext:error
    expectTypeOf(Diagram.draw(Toy, example)).toEqualTypeOf<
      Effect.Effect<Diagram.Drawn<Model>, Diagram.DrawError | Solver.LayoutError, Text.TextMetrics>
    >()
    expectTypeOf(Diagram.drawTotal(Toy, example)).toEqualTypeOf<
      Effect.Effect<Diagram.Drawn<Model>, never, Text.TextMetrics>
    >()
    const provided = Diagram.draw(Toy, example).pipe(Effect.provide(Text.layerBuiltin))
    expectTypeOf(provided).toEqualTypeOf<
      Effect.Effect<Diagram.Drawn<Model>, Diagram.DrawError | Solver.LayoutError>
    >()
    expectTypeOf<Diagram.Drawn<Model>["model"]>().toEqualTypeOf<Model>()
    return Effect.map(provided, (drawn) => expect([drawn.model, unprovided]).toEqual([example, expect.any(Function)]))
  })
})

describe("the widths responsive covers", () => {
  it("name no width of their own, and each range is a drawing with where it starts", () => {
    const ranges = Diagram.responsive(Toy, example, { min: 320, max: 640 })
    expectTypeOf<Effect.Success<typeof ranges>[number]>().toExtend<Diagram.Drawn<Model>>()
    expectTypeOf<Effect.Success<typeof ranges>[number]["from"]>().toEqualTypeOf<number>()
    // @ts-expect-error TS2353: the widths are what it finds
    const _asked: Diagram.Widths = { min: 320, max: 640, width: 400 }
    expect(_asked.min).toBe(320)
  })
})
