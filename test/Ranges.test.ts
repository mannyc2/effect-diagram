// Ranges stated only in words get Schema checks (REWRITE.md at f57f40e5a, step 2): a pie's ring and where its shares are written, a
// quadrant's x and y, and a Wardley map's places, each from one constant that its type's check and its drag reuse. So
// a value outside fails to decode, the JSON Schema an agent reads says the range, and the type's check, which a model
// built in code or read from Mermaid meets, holds the same edges. test/Derive.test.ts holds the drag's range.
import { describe, expect, it } from "@effect/vitest"
import { Result, Schema } from "effect"
import { Pie, Quadrant, Wardley } from "effect-diagram/types"

const decodes = <A>(schema: Schema.Codec<A>, value: unknown): boolean => Result.isSuccess(Schema.decodeUnknownResult(schema)(value))

/** Whether a value decodes and its type's check finds nothing in it, which must agree. */
const holds = <A>(module: Readonly<{ Model: Schema.Codec<A>; type: Readonly<{ check: (model: A) => ReadonlyArray<unknown> }> }>, value: A): boolean => {
  const decoded = decodes(module.Model, value)
  expect(module.type.check(value).length === 0).toBe(decoded)
  return decoded
}

describe("a range stated in words is a Schema check", () => {
  it("holds a pie's ring to 0.9 of the radius and its shares to the radius", () => {
    const pie = { slices: [{ label: "A", value: 1 }] }
    expect([{ ...pie, ring: 0, labelAt: 0 }, { ...pie, ring: 0.9, labelAt: 1 }].map((each) => holds(Pie, each))).toEqual([true, true])
    expect([{ ...pie, ring: 0.91 }, { ...pie, ring: -0.1 }, { ...pie, labelAt: 1.01 }, { ...pie, labelAt: -0.5 }].map((each) => holds(Pie, each))).toEqual([false, false, false, false])
  })

  it("holds a quadrant's point to the square, from 0 to 1 each way", () => {
    const at = (x: number, y: number): Quadrant.Model => ({ points: [{ label: "a", x, y }] })
    expect([at(0, 1), at(1, 0), at(0.5, 0.5)].map((each) => holds(Quadrant, each))).toEqual([true, true, true])
    expect([at(1.5, 0.5), at(0.5, -0.1)].map((each) => holds(Quadrant, each))).toEqual([false, false])
  })

  it("holds a Wardley map's places to 0 to 100", () => {
    const at = (evolution: number, visibility: number): Wardley.Model => ({
      nodes: [{ id: "a", label: "A", kind: "component", evolution, visibility }],
      links: [],
      trends: [],
      pipelines: [],
      annotations: [],
      notes: [],
      accelerators: [],
      deaccelerators: []
    })
    expect([at(0, 100), at(100, 0)].map((each) => holds(Wardley, each))).toEqual([true, true])
    expect([at(101, 50), at(50, -1)].map((each) => holds(Wardley, each))).toEqual([false, false])
  })

  it("says each range in the JSON Schema an agent reads", () => {
    const text = (schema: Schema.Top) => JSON.stringify(Schema.toJsonSchemaDocument(schema))
    expect(text(Pie.Model)).toMatch(/"ring":\{"type":"number","minimum":0,"maximum":0\.9/)
    expect(text(Pie.Model)).toMatch(/"labelAt":\{"type":"number","minimum":0,"maximum":1/)
    expect(text(Quadrant.Model)).toMatch(/"x":\{"type":"number","minimum":0,"maximum":1/)
    expect(text(Wardley.Model)).toMatch(/"evolution":\{"type":"number","minimum":0,"maximum":100/)
  })
})
