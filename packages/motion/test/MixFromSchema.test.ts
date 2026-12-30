/** `Mix.fromSchema`: a state's guard compiled from its Schema says what `Schema.is` says, and a blend keeps its checks. */
import * as Mix from "@effect-diagram/motion/Mix"
import { expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Schema from "effect/Schema"

const Point = Schema.Struct({ x: Schema.Finite, y: Schema.Finite })

it("a state's guard says what Schema.is says, of kinds it compiles and kinds it asks", () => {
  const schemas: ReadonlyArray<Schema.Codec<unknown, unknown>> = [
    Schema.Finite,
    Schema.Int,
    Schema.NonEmptyString,
    Schema.Boolean,
    Schema.Literals(["a", "b"]),
    Schema.Struct({}),
    Point,
    Point.check(Schema.makeFilter((p) => p.x <= p.y)),
    Schema.Struct({ a: Schema.optionalKey(Schema.Finite), at: Point }),
    Schema.Struct({ a: Schema.optional(Schema.Finite), b: Schema.Boolean }),
    Schema.Struct({ x: Schema.Finite.check(Schema.isGreaterThan(0), Schema.isLessThan(10)) }),
    Schema.Struct({ toString: Schema.Finite }),
    Schema.Struct({ x: Schema.NullOr(Schema.Finite) }),
    Schema.Array(Schema.Finite),
    Schema.Record(Schema.String, Schema.Finite)
  ]
  const values: ReadonlyArray<unknown> = [
    0,
    5,
    1.5,
    NaN,
    Infinity,
    "",
    "a",
    true,
    null,
    undefined,
    [],
    [1],
    {},
    { x: 1, y: 2 },
    { x: 2, y: 1, z: 3 },
    { x: 50 },
    { x: NaN, y: 1 },
    { x: 1, y: undefined },
    { x: null },
    { at: { x: 1, y: 2 } },
    { a: undefined, at: { x: 1, y: 2 } },
    { a: 1, at: { x: 1, y: "2" } },
    { a: undefined, b: true },
    { toString: 1 }
  ]
  for (const schema of schemas) {
    const mixer = Mix.fromSchema(schema)
    expect(Array.map(values, mixer.is)).toEqual(Array.map(values, Schema.is(schema)))
  }
})

it("a blend that leaves the state's checks is one of its ends", () => {
  // Off the circle's rim, as any blend of two points of it is.
  const Rim = Point.check(Schema.makeFilter((p) => Math.abs(Math.hypot(p.x, p.y) - 1) < 1e-9))
  const mixer = Mix.fromSchema(Rim)
  const a = { x: 1, y: 0 }
  const b = { x: 0, y: 1 }
  expect([mixer.mix(a, b, 0.3), mixer.mix(a, b, 0.7)]).toEqual([a, b])
})
