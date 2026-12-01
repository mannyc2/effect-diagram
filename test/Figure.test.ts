// A figure is a look plus its type (REWRITE.md at f57f40e5a, step 4, call 1), drawn in five stages: its parts, its rules, the
// layout, the look and the paint. Made from a type with no look it draws as the type draws, on every example of the
// corpus; each combinator is a look of one key merged in, so a pipe and a literal give one record; a model that says
// `type: "pie"` is no figure; and a type that draws through stages takes pieces by its own parts' names alone.
import { describe, expect, it } from "@effect/vitest"
import { pipe, Result, Schema } from "effect"
import { Figure, Form, Mark, Part, Problem, Rule, Selector, Type } from "effect-diagram"
import * as Types from "effect-diagram/types"
import { CORPUS, examples } from "./reading.ts"

/** A row of dots: a type that draws through stages, its parts the diagram and each dot, placed as boxes. */
const Dot = Schema.Struct({ id: Schema.String, size: Schema.Finite }).annotate(Part.named("dot"))
const RowModel = Schema.Struct({ dots: Schema.Array(Dot) })
type Row = typeof RowModel.Type
type RowPlaces = { readonly diagram: Mark.Box; readonly dot: Mark.Box }

const box = (id: string, of: Mark.Of, place: Mark.Box): Mark.Mark => ({ id, role: "node", of, shape: { type: "box", ...place } })

const row: Type.Type<Row, RowPlaces> = Type.make<Row, RowPlaces>({
  name: "row",
  title: () => "Dots",
  check: (model) =>
    model.dots.flatMap((dot, at) =>
      dot.size > 0 ? [] : [Problem.make({ code: "row-size", path: Problem.pathOf(["dots", at, "size"]), what: `${dot.id} has no size`, why: "A dot of no size can't be seen", fix: "Give it a size" })]
    ),
  draw: (model) => Figure.draw(Figure.make(row), model),
  describe: (model) => `${model.dots.length} dots`,
  stages: {
    instances: (model) => Part.instances(RowModel, model),
    layout: (_, { instances, layout }) => {
      let x = 0
      const places = instances.map((instance, at) => {
        const set = layout[at] ?? {}
        if (instance.part !== "dot" || set.hidden === true) return undefined
        const size = Number(instance.fields["size"]) * (set.grow ?? 1)
        const place: Mark.Box = { x, y: 0, width: size, height: size }
        x += size + 4
        return place
      })
      return { width: Math.max(0, x - 4), height: 40, places, anchors: { start: { x: 0, y: 20 } } }
    },
    pieces: {
      diagram: () => [],
      dot: ({ instance, place, layout }) => [{ ...box(`dot-${instance.key}`, instance.of, place), ...(layout.shape === undefined ? {} : { kind: layout.shape }) }]
    }
  }
})

const dots: Row = { dots: [{ id: "a", size: 10 }, { id: "b", size: 20 }, { id: "c", size: 30 }] }

/** The ids of a picture's marks, and the box of each. */
const boxes = (picture: Mark.Picture): Readonly<Record<string, unknown>> => Object.fromEntries(picture.marks.map((mark) => [mark.id, mark.shape]))

describe("Figure.draw", () => {
  it.each(CORPUS)("%s: a figure of the type with no look draws as the type does, on every example", (name) => {
    const drawn = examples(name)
    expect(drawn.length).toBeGreaterThan(0)
    for (const { at, module, model } of drawn) {
      const own = module.type.draw(model)
      expect(Figure.draw(Figure.make(module.type), model), `${name} ${at}`).toEqual(own)
      expect(Figure.draw(Figure.make(module), model), `${name} ${at}`).toEqual(own)
    }
  })

  it("paints only the marks of the parts a rule picks", () => {
    for (const [name, select] of [["pie", { slice: "Dogs" }], ["flowchart", { node: "id" }]] as const) {
      const { module, model } = examples(name)[0]!
      const plain = Figure.draw(Figure.make(module), model)
      const painted = pipe(Figure.make(module), Figure.rule({ select, set: { fill: "accent", opacity: 0.5 } }), Figure.draw(model))
      const owner = Part.find(Part.instances(module.Model, model))
      const picks = Selector.toPredicate(select)
      const picked = painted.marks.filter((_, at) => {
        const instance = owner(plain.marks[at]!.of)
        return instance !== undefined && picks(instance)
      })
      expect(picked.length, name).toBeGreaterThan(0)
      painted.marks.forEach((mark, at) => {
        const was = plain.marks[at]!
        if (picked.includes(mark)) {
          expect(mark.opacity, `${name} ${mark.id}`).toBe((was.opacity ?? 1) * 0.5)
          if (was.shape.type !== "text") expect(mark.fill, `${name} ${mark.id}`).toBe("accent")
        } else expect(mark, `${name} ${mark.id}`).toStrictEqual(was)
      })
    }
  })

  it("lays out a type that draws through stages, with the rules' layout channels, and draws its pieces at their places", () => {
    expect(boxes(Figure.draw(Figure.make(row), dots))).toEqual({
      "dot-a": { type: "box", x: 0, y: 0, width: 10, height: 10 },
      "dot-b": { type: "box", x: 14, y: 0, width: 20, height: 20 },
      "dot-c": { type: "box", x: 38, y: 0, width: 30, height: 30 }
    })
    const ruled = pipe(Figure.make(row), Figure.rule({ select: { dot: "b" }, set: { hidden: true } }), Figure.rule({ select: { dot: "a" }, set: { grow: 2, shape: "round" } }))
    const picture = Figure.draw(ruled, dots)
    expect(boxes(picture)).toEqual({ "dot-a": { type: "box", x: 0, y: 0, width: 20, height: 20 }, "dot-c": { type: "box", x: 24, y: 0, width: 30, height: 30 } })
    expect(picture.marks.map((mark) => mark.kind)).toEqual(["round", undefined])
    expect(picture).toMatchObject({ title: "Dots", width: 54, height: 40 })
  })

  it("lays out each part's instances in the order the look's sort gives", () => {
    const bySize = pipe(Figure.make(row), Figure.sort({ dot: [{ by: "size", desc: true }] }))
    expect(boxes(Figure.draw(bySize, dots))).toEqual({
      "dot-c": { type: "box", x: 0, y: 0, width: 30, height: 30 },
      "dot-b": { type: "box", x: 34, y: 0, width: 20, height: 20 },
      "dot-a": { type: "box", x: 58, y: 0, width: 10, height: 10 }
    })
    expect(Object.keys(boxes(Figure.draw(bySize, dots)))).toEqual(["dot-c", "dot-b", "dot-a"])
    const staged = Figure.stages(bySize, dots)
    expect(Result.isSuccess(staged) && staged.success.parts.map((instance) => instance.key)).toEqual(["diagram", "c", "b", "a"])
  })

  it("sorts a part's instances among themselves, each part keeping the places its instances held", () => {
    const nodes = (parts: ReadonlyArray<Part.Instance>) => parts.filter((instance) => instance.part === "node")
    const { module, model } = examples("flowchart").find((example) => nodes(Part.instances(example.module.Model, example.model)).length > 2)!
    const plain = Figure.stages(Figure.make(module), model)
    const byId = Figure.stages(pipe(Figure.make(module), Figure.sort({ node: [{ by: "id", desc: true }] })), model)
    if (Result.isFailure(plain) || Result.isFailure(byId)) throw new Error("A flowchart of the corpus draws")
    const ids = (parts: ReadonlyArray<Part.Instance>) => nodes(parts).map((instance) => String(instance.fields["id"]))
    expect(byId.success.parts.map((instance) => instance.part)).toEqual(plain.success.parts.map((instance) => instance.part))
    expect(ids(byId.success.parts)).toEqual(ids(plain.success.parts).sort().reverse())
  })

  it("holds the figure's selections by name, so a rule's when reads them", () => {
    const lit = Rule.when(Rule.make("dot", { fill: "accent" }), "pin")
    const fills = (figure: Figure.Figure<Row, RowPlaces>) => Figure.draw(figure, dots).marks.map((mark) => mark.fill)
    expect(fills(pipe(Figure.make(row), Figure.rule(lit)))).toEqual([undefined, undefined, undefined])
    expect(fills(pipe(Figure.make(row), Figure.select("pin", { dot: "b" }), Figure.rule(lit)))).toEqual([undefined, "accent", undefined])
    expect(fills(pipe(Figure.make(row), Figure.select("pin", { dot: "d" }), Figure.rule(lit)))).toEqual([undefined, undefined, undefined])
  })

  it("draws a figure's own pieces in place of the type's, and takes none for a part the type lacks", () => {
    const rings = Figure.pieces(Figure.make(row), { dot: ({ instance, place }) => [box(`ring-${instance.key}`, instance.of, { ...place, y: 5 })] })
    expect(Object.keys(boxes(Figure.draw(rings, dots)))).toEqual(["ring-a", "ring-b", "ring-c"])
    // @ts-expect-error A row has no part named dott.
    expect(Figure.pieces(Figure.make(row), { dott: () => [] }).pieces).toEqual({ dott: expect.any(Function) })
    // @ts-expect-error A type that draws in one pass has no pieces to swap.
    expect(Figure.pieces(Figure.make(Types.Flowchart), { node: () => [] }).type).toBe(Types.Flowchart.type)
  })
})

describe("Figure.stages", () => {
  it("gives each stage's value: the parts, the rules, the placement, the look and the paint", () => {
    const figure = pipe(Figure.make(row), Figure.rule({ select: { dot: "c" }, set: { fill: "accent" } }))
    const staged = Figure.stages(figure, dots)
    if (Result.isFailure(staged)) throw new Error("A row of dots with sizes draws")
    const { parts, rules, layout, look, paint } = staged.success
    expect(parts.map((instance) => `${instance.part} ${instance.key}`)).toEqual(["diagram diagram", "dot a", "dot b", "dot c"])
    expect(rules.paint).toEqual([{}, {}, {}, { fill: "accent" }])
    expect(layout?.anchors).toEqual({ start: { x: 0, y: 20 } })
    expect(look.marks.map((mark) => mark.fill)).toEqual([undefined, undefined, undefined])
    expect(paint.marks.map((mark) => mark.fill)).toEqual([undefined, undefined, "accent"])
    expect(Figure.draw(figure, dots)).toEqual(paint)
  })

  it("lays out a type that draws through stages in the form its room takes, its look and its paint named as in it", () => {
    const phone = pipe(Form.make("phone", { rules: [{ select: { dot: "b" }, set: { hidden: true } }] }), Form.below(100))
    const figure = Figure.make(row, { forms: [phone, Form.make("wide")] })
    const narrow = Result.getOrThrow(Figure.stages(figure, dots, { room: 50 }))
    expect([narrow.look.form, narrow.paint.form, narrow.paint.width]).toEqual([{ name: "phone" }, { name: "phone" }, 44])
    const wide = Result.getOrThrow(Figure.stages(figure, dots, { room: 800 }))
    expect([wide.look.form, wide.paint.width]).toEqual([{ name: "wide" }, 68])
  })

  it("gives a type that draws in one pass its placement without paint as its layout: its size, each part's box, each mark's middle by its id", () => {
    const { module, model } = examples("flowchart")[0]!
    const { parts, layout, look } = Result.getOrThrow(Figure.stages(Figure.make(module), model))
    const placed = module.type.place?.(model)
    const drawn = module.type.draw(model)
    expect(look).toEqual(drawn)
    expect([layout?.width, layout?.height]).toEqual([placed?.width, placed?.height])
    const cards = drawn.marks.filter((mark) => mark.role === "node" && mark.id.startsWith("node:"))
    expect(cards.length).toBeGreaterThan(0)
    for (const card of cards) expect(layout?.anchors?.[card.id], card.id).toEqual(Mark.middle(card))
    const nodes = parts.flatMap((instance, at) => (instance.part === "node" ? [[instance, layout?.places[at]] as const] : []))
    expect(nodes.length).toBe(cards.length)
    for (const [instance, place] of nodes) expect(place).toEqual(Mark.bounds(cards.find((card) => card.of.join() === instance.of.join())!))
  })

  it("lays a one-pass type out in the form its drawing takes in the room", () => {
    const { module, model } = examples("flowchart")[0]!
    for (const room of [320, 700, 1400]) {
      const { layout, look } = Result.getOrThrow(Figure.stages(Figure.make(module), model, { room }))
      expect([layout?.width, layout?.height]).toEqual([look.width, look.height])
    }
  })

  it("gives a type that draws in one pass and gives no placement none, and its drawing as the look", () => {
    const { module, model } = examples("mindmap")[0]!
    const staged = Result.getOrThrow(Figure.stages(Figure.make(module), model))
    expect(staged.layout).toBe(undefined)
    expect(staged.look).toEqual(module.type.draw(model))
  })

  it("fails with the model's problems where its check finds an error, as Figure.check gives them", () => {
    const bad: Row = { dots: [{ id: "a", size: 0 }] }
    const staged = Figure.stages(Figure.make(row), bad)
    expect(Result.isFailure(staged) && staged.failure.problems.map((problem) => problem.code)).toEqual(["row-size"])
    expect(Figure.check(Figure.make(row), bad).map((problem) => problem.code)).toEqual(["row-size"])
    expect(Figure.check(Figure.make(row), dots)).toEqual([])
    expect(pipe(Figure.make(row), Figure.check(bad))).toEqual(Figure.check(Figure.make(row), bad))
  })

  it("gives the drawing's problems where the model's check finds no error, drawn as the figure, its own pieces and all", () => {
    const tall: Row = { dots: [{ id: "a", size: 50 }] }
    expect(Figure.check(Figure.make(row), tall).map((problem) => problem.code)).toEqual(["off-picture"])
    const same = Figure.pieces(Figure.make(row), { dot: ({ instance, place }) => [box("dot", instance.of, place)] })
    expect(Figure.check(same, dots).map((problem) => problem.code)).toEqual(["same-id"])
  })
})

describe("Figure.anchors", () => {
  it.each(["pie", "quadrant", "radar", "flowchart"])("gives %s's anchors as its stages' layout names them, in the form the room takes", (name) => {
    const { module, model } = examples(name)[0]!
    for (const at of [{}, { room: 320 }, { room: 1400 }]) {
      const anchors = Figure.anchors(Figure.make(module), model, at)
      expect(Object.keys(anchors).length).toBeGreaterThan(0)
      expect(anchors).toEqual(Result.getOrThrow(Figure.stages(Figure.make(module), model, at)).layout?.anchors)
    }
  })

  it("runs the stages to the layout and no further: no piece is drawn, and a one-pass type isn't drawn", () => {
    const blind = Figure.pieces(Figure.make(row), { dot: () => { throw new Error("A piece is drawn") } })
    expect(Figure.anchors(blind, dots)).toEqual({ start: { x: 0, y: 20 } })
    const { module, model } = examples("flowchart")[0]!
    const undrawn = { ...module.type, draw: (): Mark.Picture => { throw new Error("The flowchart is drawn") } }
    expect(Figure.anchors(Figure.make(undrawn), model)).toEqual(Figure.anchors(Figure.make(module), model))
    expect(pipe(Figure.make(module), Figure.anchors(model))).toEqual(Figure.anchors(Figure.make(module), model))
  })

  it("gives none for a type that gives no layout", () => {
    const { module, model } = examples("mindmap")[0]!
    expect(Figure.anchors(Figure.make(module), model)).toEqual({})
  })
})

describe("Figure", () => {
  const rule = { select: { slice: "Dogs" }, set: { fill: "accent" } } as const

  it("gives one record from a pipe of combinators and from a literal", () => {
    const piped = pipe(
      Figure.make(Types.Pie),
      Figure.layout({ ring: 0.6 }),
      Figure.rule(rule),
      Figure.guide({ legend: { shown: false } }),
      Figure.select("pin", { slice: "Cats" }),
      Figure.sort({ slice: [{ by: "value", desc: true }] })
    )
    const look = { layout: { ring: 0.6 }, rules: [rule], guides: { legend: { shown: false } }, selections: { pin: { select: { slice: "Cats" } } }, sort: { slice: [{ by: "value", desc: true }] } }
    expect(piped).toStrictEqual(Figure.make(Types.Pie, look))
    expect(piped).toStrictEqual({ ...look, type: Types.Pie.type, Model: Types.Pie.Model })
    expect(Figure.toLook(piped)).toStrictEqual(look)
    expect(Figure.look(Figure.make(Types.Pie.type), look)).toStrictEqual({ ...look, type: Types.Pie.type })
    expect(Figure.layout(Figure.rule(Figure.make(Types.Pie.type), rule), { ring: 0.6 })).toStrictEqual(pipe(Figure.make(Types.Pie.type), Figure.rule(rule), Figure.layout({ ring: 0.6 })))
  })

  it("merges a combinator's look by Look.Reducer: options one by one, rules in order", () => {
    const figure = pipe(Figure.make(Types.Pie.type, { layout: { ring: 0.6, band: 4 } }), Figure.layout({ ring: 0.4 }), Figure.rule(rule), Figure.rule(rule))
    expect(Figure.toLook(figure)).toStrictEqual({ layout: { ring: 0.4, band: 4 }, rules: [rule, rule] })
  })

  it("makes a type of a figure, which draws as the figure, through what draws any type, with its type's name, check, words, count and steps", () => {
    const { module, model } = examples("pie")[0]!
    const painted = pipe(Figure.make(module), Figure.rule(rule))
    const type = Figure.toType(painted)
    expect(Type.isType(type)).toBe(true)
    expect(type.draw(model)).toEqual(Figure.draw(painted, model))
    expect(type.draw(model)).not.toEqual(module.type.draw(model))
    expect(Type.render(type, model)).toEqual(Result.map(Type.render(module.type, model), (picture) => ({ ...picture, marks: Figure.draw(painted, model).marks })))
    expect([type.name, type.title(model), type.describe(model), type.check(model)]).toEqual([module.type.name, module.type.title(model), module.type.describe(model), module.type.check(model)])
    const flow = examples("flowchart")[0]!
    const lit = Figure.toType(pipe(Figure.make(flow.module), Figure.rule({ select: "node", set: { fill: "accent" } })))
    expect([lit.steps, lit.count, lit.forms, lit.place]).toEqual([flow.module.type.steps, flow.module.type.count, undefined, undefined])
    // A type that draws through stages: the figure's type draws through the figure's, and has none of its own, so a
    // figure of it draws the figure again and not the type's stages with no look.
    const hidden = pipe(Figure.make(row), Figure.rule({ select: { dot: "b" }, set: { hidden: true } }))
    expect(Figure.toType(hidden).stages).toBe(undefined)
    expect(Figure.toType(hidden).draw(dots)).toEqual(Figure.draw(hidden, dots))
    expect(Figure.draw(Figure.make(Figure.toType(hidden)), dots)).toEqual(Figure.draw(hidden, dots))
  })

  it("tells a figure by its type's id, so a model that says type: pie is none", () => {
    const pie = examples("pie")[0]!.model as Types.Pie.Model
    // A model as the data form writes it, its type named beside its fields.
    const typed: Types.Pie.Model = Object.assign({}, pie, { type: "pie" })
    expect(Figure.isFigure(Figure.make(Types.Pie))).toBe(true)
    expect(Figure.isFigure(typed)).toBe(false)
    expect(Figure.isFigure(Types.Pie.type)).toBe(false)
    expect(Figure.isFigure({ type: Types.Pie.type })).toBe(true)
    const figure = Figure.make(Types.Pie.type)
    expect(pipe(figure, Figure.draw(typed))).toEqual(Figure.draw(figure, typed))
  })
})
