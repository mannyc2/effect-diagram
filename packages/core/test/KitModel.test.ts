/**
 * `kit/Model`: what a type's model is written with. One model here has a field of each maker: what it takes, what a
 * wrong value is told and where, what its JSON Schema says, and what is made up from it. Then the parts most models
 * share, the ends a Mermaid reader takes from a field, and a number in a CSV cell.
 */
import * as M from "@effect-diagram/core/kit/Model"
import * as Data from "@effect-diagram/doc/Data"
import * as Part from "@effect-diagram/doc/Part"
import { describe, expect, it } from "@effect/vitest"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"

const Strings = Schema.Array(Schema.String)

/** A field of each maker: `plain…` where it has no description. */
const Toy = M.model({
  text: M.text("Its words"),
  plainText: M.text(),
  word: M.nonEmpty("Its name"),
  id: M.id("Its id"),
  plainId: M.id(),
  whole: M.intRange(2, 9, "How many"),
  number: M.numRange(2, 9),
  least: M.numRange(2),
  one: Strings.check(M.minItems(1)),
  two: Strings.check(M.minItems(2)),
  values: Strings.check(M.uniqueStrings),
  words: M.StringMap,
  size: M.opt(Schema.Finite),
  optStr: M.optStr("A word"),
  plainStr: M.optStr(),
  optBool: M.optBool("Whether"),
  plainBool: M.optBool(),
  optStrings: M.optStrings("Some words"),
  plainStrings: M.optStrings(),
  optId: M.optId("Another's id"),
  plainOptId: M.optId(),
  px: M.px(20, 300, "How wide"),
  optInt: M.optInt(1, 24, "Which hour"),
  optLit: M.optLit(["left", "right"], "Which side"),
  ref: M.optRef(["items", "notes"])
}, { identifier: "Toy", title: "A toy", description: "To try its fields" })

/** Only what the toy needs, each value the least it may be. */
const least = {
  text: "",
  plainText: "",
  word: "w",
  id: "a",
  plainId: "b",
  whole: 2,
  number: 2,
  least: 2,
  one: ["x"],
  two: ["x", "x"],
  values: [],
  words: {}
}

/** What is said of the toy with these fields changed: where, and the words. */
const said = (fields: object, base: object = least) =>
  Array.map(Data.problems(Toy, { ...base, ...fields }).problems, (p) => [p.at, p.message])

describe("a model's fields", () => {
  it("may be left out where their maker says so, and are asked for by name where not", () => {
    expect(said({})).toEqual([])
    expect(said({}, {})).toEqual(Array.map(Record.keys(least), (key) => [`/${key}`, `${key} is required`]))
  })

  const taken: ReadonlyArray<readonly [string, object]> = [
    ["the most of a range", { whole: 9, number: 9, px: 300, optInt: 24 }],
    ["the least of an optional range", { px: 20, optInt: 1 }],
    ["a broken number in a range that is not of integers", { number: 2.5, px: 20.5 }],
    ["any number from the least where there is no most", { least: 1e9 }],
    ["more items than the least", { one: ["x", "y"], two: ["x", "y", "z"] }],
    ["values that are all different", { values: ["x", "y", "z"] }],
    ["strings by any name", { words: { "a b": "c", d: "" } }],
    ["every choice", { optLit: "right" }],
    ["what is optional", { size: 0, optStr: "", plainStr: "s", optBool: false, plainBool: true, optStrings: [] }],
    ["the rest of what is optional", { plainStrings: ["s"], optId: "a-b", plainOptId: "c.d", ref: "a" }]
  ]
  for (const [name, fields] of taken) {
    it(`take ${name}, as it is`, () => {
      const { model, problems } = Data.problems(Toy, { ...least, ...fields })
      expect([problems, model]).toEqual([[], { ...least, ...fields }])
    })
  }

  const refused: ReadonlyArray<readonly [string, object, at: string, message: string]> = [
    ["an integer under its range", { whole: 1 }, "/whole", "Expected a number from 2 to 9"],
    ["an integer over its range", { whole: 10 }, "/whole", "Expected a number from 2 to 9"],
    ["a broken number for an integer", { whole: 2.5 }, "/whole", "Expected an integer"],
    ["a number just under its range", { number: 1.99 }, "/number", "Expected a number from 2 to 9"],
    ["a number just over its range", { number: 9.01 }, "/number", "Expected a number from 2 to 9"],
    ["a number under the least of a range with no most", { least: 1.99 }, "/least", "Expected a number from 2"],
    ["a size out of its range", { px: 301 }, "/px", "Expected a number from 20 to 300"],
    ["an optional integer out of its range", { optInt: 0 }, "/optInt", "Expected a number from 1 to 24"],
    ["a broken number for an optional integer", { optInt: 1.5 }, "/optInt", "Expected an integer"],
    ["a string with nothing in it", { word: "" }, "/word", "Expected a non-empty string"],
    ["a list with nothing in it", { one: [] }, "/one", "Expected at least 1 item"],
    ["a list with an item too few", { two: ["x"] }, "/two", "Expected at least 2 items"],
    ["a value there is twice", { values: ["x", "y", "x"] }, "/values", "Expected distinct values"],
    ["what is not among the choices", { optLit: "up" }, "/optLit", "\"up\" is not one of left, right"],
    ["a number for a string", { plainStr: 3 }, "/plainStr", "Expected string"],
    ["a string for a boolean", { optBool: "yes" }, "/optBool", "Expected boolean"],
    ["a number among strings", { optStrings: ["x", 3] }, "/optStrings/1", "Expected string"],
    ["a number for a string by name", { words: { a: "b", c: 3 } }, "/words/c", "Expected string"]
  ]
  for (const [name, fields, at, message] of refused) {
    it(`refuse ${name}, and say so there`, () => {
      expect(said(fields)).toEqual([[at, message]])
    })
  }

  it("refuse an id with a space in it, whether they need one or not", () => {
    expect(Array.map(said({ id: "a b", plainId: "c d", optId: "e f", plainOptId: "g h" }), ([at]) => at)).toEqual([
      "/id",
      "/plainId",
      "/optId",
      "/plainOptId"
    ])
  })

  it("are after those every diagram has, which are read as well", () => {
    expect(said({ title: 3 })).toEqual([["/title", "Expected string"]])
    expect(Data.problems(Toy, { ...least, title: "Mine" }).model).toEqual({ ...least, title: "Mine" })
  })
})

/** What a JSON Schema says of a struct: more than these, which are what a test asks about. */
const Written = Schema.Struct({
  title: Schema.optionalKey(Schema.String),
  description: Schema.optionalKey(Schema.String),
  properties: Schema.Record(Schema.String, Schema.Unknown),
  required: Schema.optionalKey(Strings)
})
const read = Schema.decodeUnknownOption(Written)
/** A model's JSON Schema, one of its named structs. */
const written = (schema: Schema.Top, name: string) =>
  Option.getOrThrow(read(Schema.toJsonSchemaDocument(schema).definitions[name]))

describe("a model's JSON Schema", () => {
  const { description, properties, required, title } = written(Toy, "Toy")

  it("has its name, title and description, and says which fields it needs", () => {
    expect([title, description, required]).toEqual(["A toy", "To try its fields", Record.keys(least)])
  })

  const Id = { $ref: "#/$defs/Id" }
  const cases: ReadonlyArray<readonly [string, field: string, object]> = [
    ["a described string", "text", { type: "string", description: "Its words" }],
    ["a string", "plainText", { type: "string" }],
    ["a string with something in it", "word", { type: "string", minLength: 1, description: "Its name" }],
    ["a range of integers", "whole", { type: "integer", minimum: 2, maximum: 9, description: "How many" }],
    ["a range", "number", { type: "number", minimum: 2, maximum: 9 }],
    ["a range with no most", "least", { type: "number", minimum: 2 }],
    ["the least items", "two", { type: "array", items: { type: "string" }, minItems: 2 }],
    ["that values are different", "values", { type: "array", items: { type: "string" }, uniqueItems: true }],
    ["an optional string", "optStr", { type: "string", description: "A word" }],
    ["an optional string without words", "plainStr", { type: "string" }],
    ["a boolean", "optBool", { type: "boolean", description: "Whether" }],
    ["a boolean without words", "plainBool", { type: "boolean" }],
    ["a list", "optStrings", { type: "array", items: { type: "string" }, description: "Some words" }],
    ["a list without words", "plainStrings", { type: "array", items: { type: "string" } }],
    ["a size", "px", { type: "number", minimum: 20, maximum: 300, description: "How wide" }],
    ["an optional integer", "optInt", { type: "integer", minimum: 1, maximum: 24, description: "Which hour" }],
    ["the choices", "optLit", { type: "string", enum: ["left", "right"], description: "Which side" }],
    // The one `Id` of the whole document, and beside it what this one is.
    ["an id by its name, its words beside it", "id", { allOf: [Id, { description: "Its id" }] }],
    ["an id by its name alone", "plainId", Id],
    ["an optional id the same way", "optId", { allOf: [Id, { description: "Another's id" }] }],
    ["an optional id by its name alone", "plainOptId", Id]
  ]
  for (const [name, field, expected] of cases) {
    it(`says ${name}`, () => {
      expect(properties[field]).toEqual(expected)
    })
  }
})

describe("what is made up from a model", () => {
  const drawn = { count: 60, size: 8, seed: 1 }
  /** The length of the shortest of these. */
  const shortest = (made: ReadonlyArray<{ readonly length: number }>) =>
    Array.sort(Array.map(made, ({ length }) => length), Number.Order)[0]

  // Numbers and lists of any kind would seldom fall in these, and the drawing gives up.
  it.effect("is in a narrow range far from nought, and as many as asked", () =>
    Effect.gen(function*() {
      const made = yield* Arbitrary.sampleEffect(Arbitrary.schema(M.numRange(5000, 5003)), drawn)
      expect(made.length).toBe(60)
      expect(Array.every(made, Number.between({ minimum: 5000, maximum: 5003 }))).toBe(true)
    }))

  it.effect("has as many items as the least", () =>
    Effect.gen(function*() {
      const lists = Arbitrary.schema(Schema.Array(Schema.Boolean).check(M.minItems(40)))
      const made = yield* Arbitrary.sampleEffect(lists, drawn)
      expect(shortest(made)).toBe(40)
    }))

  it.effect("has strings of one character, where a string may not be empty", () =>
    Effect.gen(function*() {
      const made = yield* Arbitrary.sampleEffect(Arbitrary.schema(M.nonEmpty()), drawn)
      expect(shortest(made)).toBe(1)
    }))
})

describe("the parts most models share", () => {
  const Shop = M.model({
    items: Part.collection(
      M.struct({ id: M.id(), in: M.optRef("groups", true), near: M.optRef(["items", "groups"]) }, "Item"),
      { role: "node" }
    ),
    lines: Part.collection(M.struct(M.ends(["items", "groups"]), ["Line", "From one to another"]), { role: "edge" }),
    groups: Part.collection(M.group("groups", "Group"), { role: "group" }),
    rooms: Part.collection(M.group("groups", "Room", "A group with walls"), { role: "group" }),
    notes: Part.collection(M.note(["items", "lines"]), { role: "note" }),
    signs: Part.collection(M.note("items", "Sign"), { role: "note" }),
    days: Part.collection(M.section("Day", "A day of the plan"), { role: "group" })
  }, { identifier: "Shop", title: "A shop" })

  const plain = { end: undefined, parent: false, optional: true }
  const refs: ReadonlyArray<readonly [string, from: string, at: string, object]> = [
    ["a part sits inside the one its parent names", "items", "in", { ...plain, to: ["groups"], parent: true }],
    ["a part names one of several collections", "items", "near", { ...plain, to: ["items", "groups"] }],
    ["a line starts at one", "lines", "from", { ...plain, to: ["items", "groups"], end: "from", optional: false }],
    ["a line ends at one", "lines", "to", { ...plain, to: ["items", "groups"], end: "to", optional: false }],
    ["a group sits inside another of its collection", "groups", "parent", { ...plain, to: ["groups"], parent: true }],
    ["a note is for a part, and in none", "notes", "for", { ...plain, to: ["items", "lines"] }]
  ]
  for (const [name, from, at, expected] of refs) {
    it(name, () => {
      expect(Array.filter(Part.catalog(Shop).refs, (r) => r.from === from && r.at[0] === at)).toEqual([
        { ...expected, from, at: [at] }
      ])
    })
  }

  const structs: ReadonlyArray<
    readonly [string, name: string, fields: ReadonlyArray<string>, needs: ReadonlyArray<string>, string | undefined]
  > = [
    ["a line has two ends", "Line", ["from", "to"], ["from", "to"], "From one to another"],
    ["a group may have a label and a parent", "Group", ["id", "label", "parent"], ["id"], undefined],
    ["a group may say what it is", "Room", ["id", "label", "parent"], ["id"], "A group with walls"],
    ["a note has a text", "Note", ["id", "text", "for"], ["id", "text"], undefined],
    ["a note may have another name", "Sign", ["id", "text", "for"], ["id", "text"], undefined],
    ["a section has a name", "Day", ["id", "name"], ["id", "name"], "A day of the plan"]
  ]
  for (const [title, name, fields, needs, description] of structs) {
    it(`${title}, by its own name in the JSON Schema`, () => {
      const struct = written(Shop, name)
      expect([Record.keys(struct.properties), struct.required, struct.description]).toEqual([
        fields,
        needs,
        description
      ])
    })
  }
})

describe("bounds, a number's ends for a Mermaid reader", () => {
  const Chart = {
    schema: M.model({
      width: M.px(200, 3000),
      hours: M.optInt(1, 24),
      gap: M.numRange(5),
      twice: Schema.Finite.check(M.range(0, 10), M.range(3, 8)),
      even: Schema.Finite.check(M.range(4, 6), Schema.makeFilter((n) => n % 2 === 0, { description: "Even" })),
      free: Schema.Finite
    }, { identifier: "Chart", title: "A chart" })
  }

  it("are those of the field's range, not of another's", () => {
    expect([M.bounds(Chart, "hours"), M.bounds(Chart, "width")]).toEqual([{ min: 1, max: 24 }, { min: 200, max: 3000 }])
  })

  it("are without a most where the range has none", () => {
    expect(M.bounds(Chart, "gap")).toEqual({ min: 5 })
  })

  it("are in the unit the reader reads at, whose other options stay", () => {
    // Half hours: 2 of them are an hour.
    expect(M.bounds(Chart, "hours", { scale: 0.5, round: "floor" })).toEqual({
      min: 2,
      max: 48,
      scale: 0.5,
      round: "floor"
    })
  })

  it("are the last range's where a field has two", () => {
    expect(M.bounds(Chart, "twice")).toEqual({ min: 3, max: 8 })
  })

  it("are the range's though another check comes after it", () => {
    expect(M.bounds(Chart, "even")).toEqual({ min: 4, max: 6 })
  })

  it("are none for a field with no range, nor for a model that is no struct", () => {
    expect([M.bounds(Chart, "free"), M.bounds(Chart, "free", { round: "round" })]).toEqual([{}, { round: "round" }])
    const either = { schema: Schema.Union([Chart.schema, Schema.Struct({ hours: Schema.Finite })]) }
    expect(M.bounds(either, "hours", { scale: 2 })).toEqual({ scale: 2 })
  })
})

describe("csvNumber", () => {
  const cases: ReadonlyArray<readonly [string, cell: string | undefined, number | string]> = [
    ["reads a number", "12.5", 12.5],
    ["reads a number under nought", "-3", -3],
    ["reads nought", "0", 0],
    ["takes the space off both ends", " 7 ", 7],
    ["takes every comma out of a number", "1,234,567", 1234567],
    ["takes them out under nought and before a decimal point", "-1,234.5", -1234.5],
    ["gives a number with a decimal comma back as it is", "1,5", "1,5"],
    ["gives one with a comma too many back too", "1,,234", "1,,234"],
    ["gives an empty cell back as empty words", "", ""],
    ["gives a cell of space back as empty words", "  ", ""],
    ["gives a cell that is not there back as empty words", undefined, ""],
    ["gives words back, without the space at their ends", " 12 kg ", "12 kg"],
    ["gives words back with their commas", "a,b", "a,b"],
    ["gives a cell of nothing but commas back as it is", ",", ","],
    ["gives one with space between them back too", ", ,", ", ,"],
    ["gives what is no finite number back as words", "Infinity", "Infinity"]
  ]
  for (const [name, cell, expected] of cases) {
    it(name, () => {
      expect(M.csvNumber(cell)).toBe(expected)
    })
  }
})
