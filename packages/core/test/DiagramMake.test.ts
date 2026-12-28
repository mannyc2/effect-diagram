/** What `Diagram.make` makes of a model Schema and a drawing: what a type may leave out, what a diagram is, the ways into its
 * models, and the words it has for one. */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Part from "@effect-diagram/doc/Part"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Layout from "@effect-diagram/layout/Layout"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import { example, Model, Toy } from "./toy.ts"

const isModel = Schema.is(Model)

/** A part with an id and a label, neither asked for. */
const Item = Schema.Struct({ id: Schema.optionalKey(Part.Id), label: Schema.optionalKey(Schema.String) })
const Link = Schema.Struct({ from: Part.ref("entities", { end: "from" }), to: Part.ref("entities", { end: "to" }) })

/** Lines first, then two lists of nodes, each with a plural of its own kind. */
const Roll = Schema.Struct({
  ...Diagram.fields,
  links: Schema.optionalKey(Part.collection(Link, { role: "edge" })),
  entities: Schema.optionalKey(Part.collection(Item, { role: "node", label: "label" })),
  useCases: Schema.optionalKey(Part.collection(Item, { role: "node", label: "label" }))
})
type Roll = typeof Roll.Type

const drawing = () => Effect.succeed(Scene.empty(30, 20))
const guide = { use: "Who is paid.", avoid: "Anything else.", example: {} }
const asked = { name: "payRoll", drawing, guide }
const PayRoll = Diagram.make(Roll, asked)

describe("what a type may leave out", () => {
  it("is no form, engine, lint rule or code; no table, drag, move or part it says of; and its words are made for it", () => {
    const { codes, drag, engines, forms, lint, placeless, table, unmarked } = PayRoll
    expect({ codes, engines, forms, lint }).toEqual({ codes: [], engines: [], forms: [], lint: [] })
    expect({ drag, placeless, table, unmarked }).toEqual({
      drag: Option.none(),
      placeless: undefined,
      table: Option.none(),
      unmarked: undefined
    })
    expect(PayRoll.describe({})).toBe("A pay roll diagram with no parts.")
  })

  it("is kept as given where a type gives it", () => {
    const given = {
      forms: [{ name: "wide" }],
      engines: [Layout.grid],
      lint: [() => []],
      codes: [{ code: "payRoll/late", severity: "warning", summary: "Paid late." }],
      placeless: () => true,
      unmarked: () => false,
      describe: () => "Said."
    } as const satisfies Partial<Diagram.Options<Roll>>
    const drag = (all: Diagram.Generated<Roll>) => all.all
    const table = (header: ReadonlyArray<string>) => ({ title: Array.join(header, ",") })
    const made = Diagram.make(Roll, { ...asked, ...given, drag, table })
    expect(made).toMatchObject({ ...asked, ...given, drag: Option.some(drag), table: Option.some(table) })
  })

  it("is given by a page's drawable where `define` is handed one, and what is said beside it wins", () => {
    const drawable = { name: "payRoll", drawing, forms: [{ name: "wide" }], engines: [Layout.rail] }
    const made = Diagram.define(Roll, drawable, { guide, forms: [{ name: "tall" }] })
    expect([made.name, made.drawing, made.forms, made.engines, made.guide])
      .toEqual(["payRoll", drawing, [{ name: "tall" }], [Layout.rail], guide])
  })
})

describe("what a diagram is", () => {
  it("is made of its Schema first or last, and keeps it as it is", () => {
    const piped = Roll.pipe(Diagram.make(asked))
    expect([piped.schema, PayRoll.schema]).toEqual([Roll, Roll])
    expect(piped.schema).toBe(Roll)
    expect(piped.name).toBe("payRoll")
  })

  it("knows its lists in the Schema's order, each with its id field and a line's two ends", () => {
    expect(PayRoll.collections).toEqual([
      { key: "links", id: "id", ends: ["from", "to"] },
      { key: "entities", id: "id" },
      { key: "useCases", id: "id" }
    ])
    expect(Array.map(PayRoll.catalog.collections, (c) => [c.key, c.role, c.label])).toEqual([
      ["links", "edge", undefined],
      ["entities", "node", "label"],
      ["useCases", "node", "label"]
    ])
  })

  it("pipes, and inspects as its name", () => {
    expect(PayRoll.pipe((d) => d.name, (name) => `${name}!`)).toBe("payRoll!")
    expect(PayRoll.toJSON()).toEqual({ _id: "Diagram", name: "payRoll" })
  })

  it("is frozen, and a spread of it is a diagram that keeps every member", () => {
    const copy = { ...PayRoll }
    expect([Object.isFrozen(PayRoll), Diagram.isDiagram(copy), Diagram.isDrawable(copy)]).toEqual([true, true, true])
    expect([copy.schema, copy.catalog, copy.part("entities", "ada")])
      .toEqual([Roll, PayRoll.catalog, { collection: "entities", id: "ada" }])
    expect(Diagram.describe(copy, {})).toBe("A pay roll diagram with no parts.")
  })

  const others: ReadonlyArray<readonly [string, unknown]> = [
    ["nothing", undefined],
    ["null", null],
    ["a Schema", Roll],
    ["a drawable", { name: "x", drawing, forms: [] }],
    ["a brand of another kind", { [Diagram.TypeId]: "other" }]
  ]
  for (const [name, value] of others) {
    it(`is not ${name}`, () => {
      expect(Diagram.isDiagram(value)).toBe(false)
    })
  }

  it("gives an LLM the JSON Schema of its model", () => {
    const { dialect, schema } = Diagram.toJsonSchema(PayRoll)
    expect(dialect).toBe("draft-2020-12")
    expect(schema).toMatchObject({ type: "object", properties: { title: {}, links: {}, entities: {}, useCases: {} } })
  })
})

describe("whether a value is something to draw", () => {
  const whole = { name: "x", drawing, forms: [] }
  const cases: ReadonlyArray<readonly [string, unknown, boolean]> = [
    ["a name, a drawing and its forms are", whole, true],
    ["a model is not", example, false],
    ["nothing is not", undefined, false],
    ["with no name it is not", { drawing, forms: [] }, false],
    ["with a name that is no text it is not", { ...whole, name: 5 }, false],
    ["with no drawing it is not", { name: "x", forms: [] }, false],
    ["with a drawing that is no function it is not", { ...whole, drawing: {} }, false],
    ["with no forms it is not", { name: "x", drawing }, false],
    ["with forms that are no list it is not", { ...whole, forms: "wide" }, false]
  ]
  for (const [name, value, expected] of cases) {
    it(name, () => {
      expect(Diagram.isDrawable(value)).toBe(expected)
    })
  }
})

describe("the fields every built-in model has", () => {
  it("are a title, a description, a look and layout settings, each left out at will and checked where it is there", () => {
    expect(Record.keys(Diagram.fields)).toEqual(["title", "description", "look", "layout"])
    expect(Result.isSuccess(Diagram.check(PayRoll, {}))).toBe(true)
    const told = Diagram.problems(PayRoll, { title: 1, description: 2, look: 3, layout: { engine: 4 } })
    expect(Array.map(told, (p) => `${p.code} ${p.at}`).sort()).toEqual([
      "wrong-value /description",
      "wrong-value /layout/engine",
      "wrong-value /look",
      "wrong-value /title"
    ])
  })
})

describe("the ways into a type's models", () => {
  it("part names one part by its list and id", () => {
    expect(Toy.part("nodes", "draft")).toEqual({ collection: "nodes", id: "draft" })
  })

  it("at reads and changes that part and no other", () => {
    const done = Toy.at("nodes", "done")
    const named = done.modify((n) => ({ ...n, label: "Done!" }))(example)
    expect(named).toEqual({ ...example, nodes: [example.nodes[0], example.nodes[1], { id: "done", label: "Done!" }] })
    expect(Result.map(done.getResult(named), (n) => n.label)).toEqual(Result.succeed("Done!"))
  })

  it("differ says a change as a patch, and applies it", () => {
    const next = { ...example, title: "Reviewed" }
    const patch = Toy.differ.diff(example, next)
    expect(patch).toEqual([{ op: "replace", path: "/title", value: "Reviewed" }])
    expect(Toy.differ.patch(example, patch)).toEqual(next)
  })

  const selected: ReadonlyArray<readonly [string, Part.Select, object]> = [
    ["a list alone", Toy.select("nodes"), {}],
    ["parts by id", Toy.select("nodes", { ids: ["a", "b"] }), { ids: ["a", "b"] }],
    ["parts of a class", Toy.select("nodes", { class: "late" }), { class: "late" }],
    ["marks of a role", Toy.select("nodes", { role: "label" }), { role: "label" }],
    ["a field by the value it equals", Toy.select("nodes", { where: { label: "Draft" } }), {
      where: { label: { is: "Draft" } }
    }],
    ["a field by a test, as given", Toy.select("nodes", { where: { label: { in: ["a", "b"] } } }), {
      where: { label: { in: ["a", "b"] } }
    }],
    ["a field that is a list by all of it", Toy.select("nodes", { where: { after: ["draft"] } }), {
      where: { after: { is: ["draft"] } }
    }]
  ]
  for (const [name, select, expected] of selected) {
    it(`select writes ${name} as a plain selector`, () => {
      expect(select).toEqual({ type: "toy", collection: "nodes", ...expected })
    })
  }
})

/** Items by their labels, with ids of their own. */
const labelled = (...labels: ReadonlyArray<string>) => Array.map(labels, (label, i) => ({ id: `i${i}`, label }))

describe("the words for a model of a type that has none of its own", () => {
  const cases: ReadonlyArray<readonly [string, Roll, string]> = [
    [
      "count each list in turn and name the parts of the first list of nodes",
      { links: [{ from: "i0", to: "i1" }], entities: labelled("Ada", "Bo"), useCases: labelled("X", "Y", "Z") },
      "A pay roll diagram of 1 link, 2 entities and 3 use cases: Ada; Bo."
    ],
    [
      "say one of each in the singular",
      { entities: labelled("Ada"), useCases: labelled("X") },
      "A pay roll diagram of 1 entity and 1 use case: Ada."
    ],
    [
      "name no part of a list that is not the first of nodes",
      { useCases: labelled("X", "Y") },
      "A pay roll diagram of 2 use cases."
    ],
    [
      "begin with the title",
      { title: "June", entities: labelled("Ada") },
      "June: a pay roll diagram of 1 entity: Ada."
    ],
    [
      "name a part with no label, or an empty one, by its id, and one with neither not at all",
      { entities: [{ id: "ada" }, { id: "bo", label: "" }, {}, { label: "Cy" }] },
      "A pay roll diagram of 4 entities: ada; bo; Cy."
    ],
    [
      "name four parts, and count the rest",
      { entities: labelled("A", "B", "C", "D", "E", "F") },
      "A pay roll diagram of 6 entities: A; B; C; D and 2 more."
    ]
  ]
  for (const [name, model, expected] of cases) {
    it(name, () => {
      expect(Diagram.describe(PayRoll, model)).toBe(expected)
      expect(PayRoll.pipe(Diagram.describe(model))).toBe(expected)
    })
  }

  it("name the parts of the first list where none is of nodes", () => {
    const Lists = Schema.Struct({
      boxes: Part.collection(Item, { role: "item", label: "label" }),
      branches: Part.collection(Item, { role: "group", label: "label" })
    })
    const made = Diagram.make(Lists, {
      ...asked,
      name: "stack",
      guide: { ...guide, example: { boxes: [], branches: [] } }
    })
    const model = { boxes: labelled("Top"), branches: labelled("Left") }
    expect(Diagram.describe(made, model)).toBe("A stack diagram of 1 box and 1 branch: Top.")
  })
})

describe("whose words a model is described by", () => {
  const Said = Diagram.make(Roll, { ...asked, describe: ({ title = "" }) => title && `The roll of ${title}.` })
  const cases: ReadonlyArray<readonly [string, Roll, string]> = [
    ["the model's own before the type's", { title: "June", description: "Mine." }, "Mine."],
    ["the type's where the model has none", { title: "June" }, "The roll of June."],
    ["the type's where the model's are blank", { title: "June", description: " \n" }, "The roll of June."],
    ["none where the type's are blank too", { title: " " }, "The roll of  ."],
    ["none where neither says any", { description: "" }, ""]
  ]
  for (const [name, model, expected] of cases) {
    it(name, () => {
      expect(Diagram.describe(Said, model)).toBe(expected)
    })
  }
})

describe("what is wrong with a model", () => {
  const late = { code: "payRoll/late", severity: "warning", at: "/title", message: "late" } as const
  const Late = Diagram.make(Roll, {
    ...asked,
    lint: [({ title }) => (title === undefined ? [] : [late]), () => [Problem.make("omitted", "/x", "always")]]
  })

  it("is what the Schema finds, then each lint rule's, in turn", () => {
    const told = Diagram.problems(Late, { title: "June", extra: 1 })
    expect(Array.map(told, (p) => `${p.code} ${p.at}`)).toEqual([
      "unknown-field /extra",
      "payRoll/late /title",
      "omitted /x"
    ])
    expect(Late.pipe(Diagram.problems({ title: "June", extra: 1 }))).toEqual(told)
  })

  it("is what the Schema finds alone where there is no model to lint", () => {
    expect(Array.map(Diagram.problems(Late, { title: 5 }), (p) => p.code)).toEqual(["wrong-value"])
  })

  it("is asked with the diagram first or last, and with a budget", () => {
    const model = { nodes: Array.map(["a", "b", "c"], (id) => ({ id })), edges: [] }
    const budget = { maxParts: 2 }
    const codes = (told: ReadonlyArray<Problem.Problem>) => Array.map(told, (p) => p.code)
    expect(codes(Diagram.problems(Toy, model, { budget }))).toEqual(["too-large"])
    expect(codes(Toy.pipe(Diagram.problems(model, { budget })))).toEqual(["too-large"])
    expect(Result.isFailure(Toy.pipe(Diagram.check(model, { budget })))).toBe(true)
    expect(Result.isSuccess(Toy.pipe(Diagram.check(model)))).toBe(true)
    expect(Toy.pipe(Diagram.salvage(model, { budget })).model.nodes).toEqual([{ id: "a" }, { id: "b" }])
    expect(isModel(Toy.pipe(Diagram.salvage(model)).model)).toBe(true)
  })
})
