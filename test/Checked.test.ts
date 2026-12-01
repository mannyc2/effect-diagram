import { describe, expect, expectTypeOf, it } from "@effect/vitest"
import { type Brand, pipe, Result } from "effect"
import { Problem, Type } from "effect-diagram"
import { LabelsBank, Ptr, Where } from "effect-diagram/examples"
import { Json } from "effect-diagram/formats"
import { Flowchart, Pie } from "effect-diagram/types"
import { pcPostageAtCounter, permitAtBmeu } from "./repeats.ts"
import { drawn } from "./flowchart-drawn.ts"

const EXAMPLES: ReadonlyArray<Flowchart.Model> = [
  LabelsBank.links,
  LabelsBank.flowing,
  Ptr.feeds,
  permitAtBmeu,
  pcPostageAtCounter,
  LabelsBank.explained,
  Where.everyRecord,
  Where.recordsOf("ship", "bmeu"),
  Where.recordsOf("stamps", "pickup")
]

describe("a checked model", () => {
  it("is the model itself, marked by Effect's Brand for the type checker alone, from a check or on trust", () => {
    const reader = Json.reader("flowchart", Flowchart.Model)
    EXAMPLES.forEach((diagram) => {
      expect(Type.trusted(diagram)).toBe(diagram)
      expect(Result.getOrThrow(Flowchart.checked(diagram))).toBe(diagram)
      // A reader makes a diagram of its own, which is the one its check gives back.
      const read = Result.getOrThrow(reader.decode(JSON.stringify(diagram)))
      expect(read).toEqual(diagram)
      expect(Result.getOrThrow(Flowchart.checked(read))).toBe(read)
    })
    expectTypeOf(Type.trusted(LabelsBank.links)).toExtend<Type.Checked<Flowchart.Model>>()
    expectTypeOf<Type.Checked<Flowchart.Model>>().toExtend<Brand.Brand<"effect-diagram/Checked">>()
  })

  it("isn't a diagram made without a check, to the type checker: one a reader gave, or one `make` wrote", () => {
    expectTypeOf<Flowchart.Model>().not.toExtend<Type.Checked<Flowchart.Model>>()
    expectTypeOf<Flowchart.Made>().not.toExtend<Type.Checked<Flowchart.Model>>()
  })

  it("is what the flowchart's `checked` gives, in a Result that fails with InvalidDiagram", () => {
    type Gives = Result.Result<Type.Checked<Flowchart.Model>, Problem.InvalidDiagram>
    expectTypeOf(Flowchart.checked).returns.toEqualTypeOf<Gives>()
  })
})

describe("a type's check", () => {
  const pie = Pie.make({ title: "Pets", slices: [["Dogs", 3], ["Cats", 1]] })
  const owed = Pie.make({ title: "Owed", slices: [["Dogs", -3], ["Cats", 1]] })
  const broken: Flowchart.Model = { title: "Broken", nodes: [{ id: "a", label: "A" }], edges: [{ from: "a", to: "b" }] }

  it("makes a checked model of any type where it finds no error, the model itself, a warning or not", () => {
    const checked = Type.check(Pie.type, pie)
    expect(Result.getOrThrow(checked)).toBe(pie)
    expectTypeOf(checked).toEqualTypeOf<Result.Result<Type.Checked<Pie.Model>, Problem.InvalidDiagram>>()
    // In a pipe from the type, as `Type.render` is.
    expect(pipe(Pie.type, Type.check(pie))).toEqual(checked)
    // A style a page doesn't draw is a warning, and the flowchart is drawn without it.
    const styled: Flowchart.Model = { title: "Styled", nodes: [{ id: "a", label: "A", style: { cursor: "pointer" } }, { id: "b", label: "B" }], edges: [{ from: "a", to: "b" }] }
    expect(Flowchart.type.check(styled).map((problem) => problem.severity)).toEqual(["warning"])
    expect(Result.getOrThrow(Type.check(Flowchart.type, styled))).toBe(styled)
  })

  it("fails with the errors it finds, as `Type.render` and the flowchart's `checked` fail", () => {
    const failed = Type.check(Pie.type, owed)
    expect(Result.isFailure(failed) ? failed.failure.problems : []).toEqual(Problem.errors(Pie.type.check(owed)))
    expect(Type.render(Pie.type, owed)).toEqual(failed)
    ;[...EXAMPLES, broken].forEach((diagram) => expect(Flowchart.checked(diagram)).toEqual(Type.check(Flowchart.type, diagram)))
    expect(Result.isFailure(Flowchart.checked(broken))).toBe(true)
  })
})

describe("Type.trusted", () => {
  it("draws each example as Type.render does, with no check", () => {
    EXAMPLES.forEach((diagram) => {
      expect(Type.still(Flowchart.type, Type.trusted(diagram))).toEqual(Result.getOrThrow(Type.render(Flowchart.type, diagram)))
    })
  })

  it("draws a diagram from make, which types its ids", () => {
    const diagram = Flowchart.make({
      title: "A parcel shipped",
      nodes: { label: { label: "Buy a label" }, scan: { label: "Acceptance scan" }, ship: { label: "Delivered" } },
      edges: [{ from: "label", to: "scan" }, { from: "scan", to: "ship" }]
    })
    expect(drawn(diagram).scene.nodes.map((node) => node.id)).toEqual(["label", "scan", "ship"])
    expect(Flowchart.check(diagram)).toEqual([])
  })
})

describe("a layout's check", () => {
  it("keeps a diagram from being drawn by its layout where it finds an error, with the errors the flowchart's check finds there", () => {
    const unpinned: Flowchart.Model = { ...LabelsBank.links, layout: { type: "pinned", at: {} } }
    // The model says nothing wrong, so each error is the layout's.
    expect(Flowchart.rule(unpinned)).toEqual([])
    const errors = Problem.errors(Flowchart.check(unpinned))
    expect(errors.length).toBeGreaterThan(0)
    const drawing = Flowchart.drawing(unpinned)
    expect(Result.isFailure(drawing) ? drawing.failure.problems : []).toEqual(errors)
  })
})
