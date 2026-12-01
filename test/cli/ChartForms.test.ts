// The charts' forms (REWRITE.md at f57f40e5a, step 5, call 5). The pie and the radar draw their legend beside them, then below them
// where that is too wide for the room, each a form, and the room moves the legend nowhere else; the radar's rim follows
// the room in both. The quadrant chart and the xy chart, whose layouts size their body to the room, draw in one form.
// A chart drawn by its type, not by a figure's stages, takes the layout options and the guides of the form its draw is
// drawn in, as a figure takes its look's, so a form a type or a host gives a chart moves its legend or its hole
// wherever it's drawn: a still, `Format.render` or a board.
import { describe, expect, it } from "@effect/vitest"
import { Effect, Option } from "effect"
import { Drawer, Figure, Form, Format, type Mark, Type } from "effect-diagram"
import { Served } from "effect-diagram/cli/mcp"
import { Pie, Quadrant, Radar, XyChart } from "effect-diagram/types"
import { examples } from "../reading.ts"

const PETS = Pie.make({ title: "Pets", slices: [{ label: "Dogs", value: 1 }, { label: "Cats", value: 2 }] })

/** A radar whose legend's one row is wider than its rim: 569 across with it beside, 387 with it below. */
const SKILLS = Radar.make({ title: "Skills", axes: ["Speed", "Power", "Reach"], curves: [{ id: "a", label: "A rather long curve name", values: { Speed: 3, Power: 2, Reach: 1 } }] })

const BELOW = { guides: { legend: { at: "below" } } } as const

/** The forms' names a type gives a model. */
const named = <M>(type: Type.Type<M, any>, model: M): ReadonlyArray<string> | undefined => type.forms?.(model).map((form) => form.name)

describe("the charts' forms", () => {
  it("are the legend beside, then below, for the pie and the radar, and one that follows the room for the quadrant and the xy chart", () => {
    expect(named(Pie.type, PETS)).toEqual(["beside", "below"])
    expect(named(Radar.type, SKILLS)).toEqual(["beside", "below"])
    for (const { model } of examples("quadrant")) expect(named(Quadrant.type, model as Quadrant.Model)).toEqual(["fitted"])
    for (const { model } of examples("xychart")) expect(named(XyChart.type, model as XyChart.Model)).toEqual(["fitted"])
  })

  it("draw the pie's legend beside it where that fits the room, and below it where it doesn't", () => {
    // Beside, the pets' pie is 337 across, and 256 with its legend below.
    const [roomy, narrow] = [Type.still(Pie.type, PETS, { room: 360 }), Type.still(Pie.type, PETS, { room: 300 })]
    expect([roomy.form, roomy.width, narrow.form, narrow.width]).toEqual([{ name: "beside" }, 337, { name: "below" }, 256])
    expect(narrow.marks).toEqual(Figure.draw(Figure.make(Pie, BELOW), PETS, { room: 300 }).marks)
    expect(roomy.marks).toEqual(Type.still(Pie.type, PETS).marks)
  })

  it("draw the radar's legend below where beside is too wide, with its rim fitted to the room in either", () => {
    const at = (room: number): Mark.Picture => Type.still(Radar.type, SKILLS, { room })
    expect([at(800).form, at(800).width, at(500).form, at(500).width, at(360).form, at(360).width]).toEqual([{ name: "beside" }, 569, { name: "below" }, 387, { name: "below" }, 360])
    expect(at(360).marks).toEqual(Figure.draw(Figure.make(Radar, BELOW), SKILLS, { room: 360 }).marks)
  })

  it("move the legend only as a form: drawn as written, in no form, it stays where the model puts it in any room", () => {
    expect(Pie.type.draw(PETS, { room: 300, forms: [] }).marks).toEqual(Pie.type.draw(PETS, { forms: [] }).marks)
    expect(Radar.type.draw(SKILLS, { room: 500, forms: [] }).width).toBe(569)
  })

  it("are banded by the drawer: beside in every room, and below where beside doesn't fit, a band of none", () => {
    expect(Drawer.DEFAULT.forms(Figure.make(Pie), PETS)).toEqual([{ form: "beside", from: 0, below: Infinity }])
    expect(Drawer.DEFAULT.formAt(Figure.make(Pie), PETS, { room: 300 })).toEqual(Option.some("below"))
    expect(Drawer.DEFAULT.formAt(Figure.make(Quadrant), Quadrant.make({ points: [{ label: "A", x: 0.2, y: 0.8 }] }), { room: 300 })).toEqual(Option.some("fitted"))
  })
})

describe("a chart drawn by its type", () => {
  it("takes the layout options and the guides of the form it's drawn in, as a figure takes its look's", () => {
    const set = { layout: { ring: 0.5 }, guides: { legend: { at: "below" }, title: { words: "Pets at home" } } } as const
    const ringed = Form.make("ringed", set)
    expect(Pie.type.draw(PETS, { forms: [ringed] })).toEqual({ ...Figure.draw(Figure.make(Pie, set), PETS), form: { name: "ringed" } })
    // And a drawing's own layout options where it's drawn in no form.
    expect(Pie.type.draw(PETS, { forms: [], layout: { ring: 0.5 } }).marks).toEqual(Figure.draw(Figure.make(Pie, { layout: { ring: 0.5 } }), PETS).marks)
  })

  it.effect("takes a host's form's guides where a text is rendered", () =>
    Effect.gen(function*() {
      const text = `pie title Pets\n  "Dogs" : 1\n  "Cats" : 2`
      const below = Form.make("below", { guides: { legend: { at: "below" } } })
      const [entry] = (yield* Format.read({ text, format: "mermaid" })).entries
      const { picture } = yield* Format.render({ text, format: "mermaid" }).pipe(Effect.provideService(Form.Current, { pie: [below] }))
      expect(picture.form).toEqual({ name: "below" })
      expect(picture.marks).toEqual(Figure.draw(Figure.make(Pie, below.set), entry?.model as Pie.Model).marks)
    }).pipe(Effect.provide(Served)))
})
