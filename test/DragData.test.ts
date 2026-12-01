/**
 * A drag's spec as data: decoded and encoded as JSON, made into the spec Drag runs from a state, dragged as the closure
 * form is, and every part it can't make a problem with a path, never a throw.
 */
import { describe, expect, it } from "@effect/vitest"
import { Schema } from "effect"
import type { Mark, Problem } from "effect-diagram"
import { Drag } from "effect-diagram/drag"

type Slider = Readonly<{ value: number; lit: number }>
const START: Slider = { value: 40, lit: 0 }
const draw = (s: Slider): Mark.Picture => ({
  width: 300,
  height: 40,
  marks: [{ id: "track", role: "node", of: [], shape: { type: "box", x: 20, y: 18, width: 240, height: 4 } }, { id: "thumb", role: "node", of: [], shape: { type: "box", x: 20 + s.value - 6, y: 14, width: 12, height: 12 } }]
})
const context: Drag.Context<Slider> = { draw, part: "thumb", anchor: { x: 0.5, y: 0.5 }, start: START }
const put = (path: string, value: number): Problem.Edit => ({ op: "replace", path, value })

describe("a drag's spec as data", () => {
  it("drags as the closure form does: a vary at a pointer, held to its range", () => {
    const data: Drag.Data = { _tag: "Vary", paths: ["/value"], low: [0], high: [240] }
    const decoded = Schema.decodeUnknownSync(Drag.Data)(JSON.parse(JSON.stringify(data)))
    expect(Schema.encodeSync(Drag.Data)(decoded)).toEqual(data)
    const { spec, problems } = Drag.fromData(decoded, START)
    expect(problems).toEqual([])
    const closures = Drag.vary(START, [["value"]], { constraint: (s) => Drag.inOrder([0, s.value, 240]) })
    for (const x of [100, 300, -50]) {
      const pointer = { x: 20 + x, y: 20 }
      expect(Drag.step(spec, context, {}, pointer).drop.value).toBeCloseTo(Drag.step(closures, context, {}, pointer).drop.value, 6)
    }
    expect(Drag.step(spec, context, {}, { x: 400, y: 20 }).drop.value).toBeCloseTo(240, 6)
  })

  it("puts a during's patch on every state under it, and blends a between by its weights", () => {
    const data: Drag.Data = { _tag: "During", patch: [put("/lit", 1)], spec: { _tag: "Closest", specs: [{ _tag: "Fixed", patch: [put("/value", 0)] }, { _tag: "Fixed", patch: [put("/value", 200)] }] } }
    const step = Drag.step(Drag.fromData(data, START).spec, context, {}, { x: 210, y: 20 })
    expect(step.drop).toEqual({ value: 200, lit: 1 })
    const between: Drag.Data = { _tag: "Between", specs: [{ _tag: "Fixed", patch: [put("/value", 0)] }, { _tag: "Fixed", patch: [put("/value", 100)] }], weights: [1, 3] }
    expect(Drag.step(Drag.fromData(between, START).spec, context, {}, { x: 0, y: 0 }).drop.value).toBeCloseTo(75, 9)
  })

  it("makes each part it can't make a problem with its path, reaching nothing there", () => {
    const data: Drag.Data = {
      _tag: "Closest",
      specs: [{ _tag: "Fixed", patch: [put("/nope", 1)] }, { _tag: "Vary", paths: ["/value", "/lit"], low: [0] }, { _tag: "Between", specs: [], weights: [] }, { _tag: "Fixed", patch: [put("/value", 120)] }]
    }
    const { spec, problems } = Drag.fromData(data, START, "/keys/0")
    expect(problems.map((each) => `${each.code} ${each.path}`)).toEqual(["drag-data /keys/0/0/patch", "drag-data /keys/0/1/paths", "drag-data /keys/0/2/weights"])
    expect(Drag.step(spec, context, {}, { x: 20, y: 20 }).drop.value).toBe(120)
  })
})
