import { describe, expect, it } from "@effect/vitest"
import * as Data from "effect-diagram/Data"
import * as Diagram from "effect-diagram/Diagram"
import * as Part from "effect-diagram/Part"
import type * as Problem from "effect-diagram/Problem"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import { ErDiagram } from "effect-diagram/types/er"
import { mermaid as erMermaid } from "effect-diagram/types/er/mermaid"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as EffectData from "effect/Data"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as SchemaIssue from "effect/SchemaIssue"
import * as String from "effect/String"
import * as Lines from "../../doc/src/internal/formats/lines.ts"
import * as Json from "../../doc/src/internal/formats/prefix.ts"
import { example, fields, type Model, options, Toy } from "./toy.ts"

const isUnreadable = /*#__PURE__*/ EffectData.taggedEnum<Problem.DiagramError["reason"]>().$is("Unreadable")

const FORMATS: ReadonlyArray<Data.Format> = ["json", "json5", "jsonc", "yaml", "toml", "lines"]
const write = (format: Data.Format, model: Model) => Schema.encodeUnknownResult(Data.codec(Toy, format))(model)
const read = (format: Data.Format, text: string) => Schema.decodeResult(Data.codec(Toy, format))(text)

/** The laws' models: the guide example and the arbitrary ones (`Testing.laws` draws 50 with seed 1). */
const lawModels = (count: number) =>
  Arbitrary.sampleEffect(Testing.arbitrary(Toy), { count, seed: 1, size: 8 }).pipe(
    Effect.map((models) => [example, ...models])
  )

const encodeToy = Schema.encodeEffect(Toy.schema)
const decodeErMermaid = Schema.decodeEffect(erMermaid.codec)
const decodeErDiagramYaml = Schema.decodeResult(Data.codec(ErDiagram, "yaml"))
const parseJson = Schema.decodeUnknownResult(Schema.fromJsonString(Schema.Unknown))

const Rows = Diagram.make(
  Schema.Struct({
    rows: Part.collection(
      Schema.Struct({
        id: Part.Id,
        label: Schema.optionalKey(Schema.String),
        value: Schema.optionalKey(Schema.Finite)
      }),
      { role: "node", label: "label" }
    )
  }),
  {
    name: "rows",
    drawing: () => Effect.succeed({ ...Scene.empty(0, 0), type: "rows" }),
    guide: { use: "Rows.", avoid: "Anything else.", example: { rows: [] } }
  }
)

describe("Data", () => {
  it.effect("the line form round-trips every law model, exactly", () =>
    Effect.gen(function*() {
      const models = yield* lawModels(200)
      for (const model of models) {
        const text = write("lines", model)
        expect(Result.isSuccess(text)).toBe(true)
        if (Result.isSuccess(text)) expect(read("lines", text.success)).toEqual(Result.succeed(model))
      }
      yield* Testing.roundTrip(Data.codec(Toy, "lines"), Testing.arbitrary(Toy), { runs: 200 })
    }))

  it("prints the line form from the catalog: bare parts, edges with arrows, other collections by key", () => {
    const text = write("lines", example)
    expect(text).toEqual(Result.succeed(
      "toy \"Review\"\ndraft \"Draft\" group=work\nreview \"Review\" group=work after=[\"draft\"]\ndone\ndraft -> review \"submit\"\nwork -> done id=ship\ngroups work \"Work\"\nnotes n1 type=text text=\"two steps\" on=draft\n"
    ))
    const odd: Model = {
      nodes: [{ id: "1st", label: "a \"quoted\"\nline" }, { id: "edges" }, { id: "true" }],
      edges: [{ from: "1st", to: "edges" }],
      groups: []
    }
    expect(write("lines", odd)).toEqual(Result.succeed(
      "toy groups=[]\n\"a \\\"quoted\\\"\\nline\" id=\"1st\"\nid=edges\nid=\"true\"\nedges from=\"1st\" to=edges\n"
    ))
    expect(read("lines", Result.getOrThrow(write("lines", odd)))).toEqual(Result.succeed(odd))
  })

  it.effect("prints the line form of a document that does not decode, which parse reads back as it was", () =>
    Effect.gen(function*() {
      // A second `a`, a number for a label and an edge to nothing: the codec would refuse to write or read it.
      const broken = {
        title: "Odd",
        nodes: [{ id: "a" }, { id: "a", label: 3 }],
        edges: [{ from: "a", to: "nowhere" }]
      }
      const text = Data.printLines(Toy)(broken)
      expect(text).toBe("toy \"Odd\"\na\na label=3\na -> nowhere\n")
      expect(Data.parse(Toy, "lines")(text)).toEqual(Result.succeed(broken))
      expect(Result.isFailure(read("lines", text))).toBe(true)
      expect(Data.printLines(Toy)(yield* encodeToy(example))).toBe(
        Result.getOrThrow(write("lines", example))
      )
    }))

  it("names the type a line-form header names, and splits a line into its tokens", () => {
    expect(Data.linesType("# a comment\n\n  toy \"Review\"\ndraft")).toEqual(Option.some("toy"))
    expect(Data.linesType("toy")).toEqual(Option.some("toy"))
    expect(Data.linesType("toy-beta edges=[]")).toEqual(Option.some("toy-beta"))
    expect(Data.linesType("flowchart LR\n  a --> b")).toEqual(Option.none())
    expect(Data.linesType("# only a comment\n")).toEqual(Option.none())
    expect(Data.lineTokens("  a \"A b\"  tags=[1, [2, 3]] meta={\"k\": \"v w\"}")).toEqual([
      "a",
      "\"A b\"",
      "tags=[1, [2, 3]]",
      "meta={\"k\": \"v w\"}"
    ])
  })

  it("reads the line form's comments and blank lines, and reports the lines it cannot read", () => {
    expect(read("lines", "# a comment\ntoy\n\n  a \"A\"\n  a -> a\n")).toEqual(
      Result.succeed({ nodes: [{ id: "a", label: "A" }], edges: [{ from: "a", to: "a" }] })
    )
    const bad = read("lines", "flow\na b\nnodes x=[1,\nedges=[]")
    expect(Result.isFailure(bad) && bad.failure.message).toContain(
      "line 1: the first line names the type, toy; line 2: b is not a quoted label or a key=value; line 3: x does not read"
    )
  })

  it.effect("JSON, JSON5, JSONC, YAML and TOML round-trip the law models", () =>
    Effect.gen(function*() {
      const models = yield* lawModels(50)
      for (const format of FORMATS) {
        for (const model of models) {
          const text = write(format, model)
          expect(Result.isSuccess(text), format).toBe(true)
          if (Result.isSuccess(text)) expect(read(format, text.success), format).toEqual(Result.succeed(model))
        }
        yield* Testing.roundTrip(Data.codec(Toy, format), Testing.arbitrary(Toy))
      }
      expect(write("toml", example)).toEqual(Result.succeed(
        "title = \"Review\"\n\n[[nodes]]\nid = \"draft\"\nlabel = \"Draft\"\ngroup = \"work\"\n\n[[nodes]]\nid = \"review\"\nlabel = \"Review\"\ngroup = \"work\"\nafter = [\"draft\"]\n\n[[nodes]]\nid = \"done\"\n\n[[edges]]\nfrom = \"draft\"\nto = \"review\"\nlabel = \"submit\"\n\n[[edges]]\nid = \"ship\"\nfrom = \"work\"\nto = \"done\"\n\n[[groups]]\nid = \"work\"\nlabel = \"Work\"\n\n[[notes]]\ntype = \"text\"\nid = \"n1\"\ntext = \"two steps\"\non = \"draft\"\n"
      ))
    }))

  it("reads what each format allows, and a parse failure is a syntax issue", () => {
    expect(read("json5", "{nodes: [{id: 'a',},], edges: [], // c\n}")).toEqual(
      Result.succeed({ nodes: [{ id: "a" }], edges: [] })
    )
    expect(read("jsonc", "{\"nodes\": [/* none */], \"edges\": [] // c\n}")).toEqual(
      Result.succeed({ nodes: [], edges: [] })
    )
    expect(read("yaml", "nodes:\n  - id: a\nedges: []")).toEqual(Result.succeed({ nodes: [{ id: "a" }], edges: [] }))
    const bad = read("toml", "nodes = [")
    expect(Result.isFailure(bad) && bad.failure.message).toMatch(/./)
    expect(Result.isFailure(read("yaml", "nodes: [a, b]\nedges: []"))).toBe(true)
  })

  it.effect("parses each format to the document unchecked, so a YAML model's field errors come at JSON's pointers", () =>
    Effect.gen(function*() {
      // er-osm-elements' model, lat's name misspelt nmae: the docs example effect-schema-problems, in JSON and YAML.
      const osm = Array.join([
        "erDiagram",
        "  NODE {\n    int id PK\n    float lat\n    float lon\n  }",
        "  WAY {\n    int id PK\n  }",
        "  RELATION {\n    int id PK\n  }",
        "  MEMBER {\n    string type\n    int ref\n    string role\n  }",
        "  TAG {\n    string k\n    string v\n  }",
        "  WAY }o--|{ NODE : \"lists in order\"",
        "  RELATION ||--|{ MEMBER : has",
        "  NODE ||--o{ TAG : carries",
        "  WAY ||--o{ TAG : carries",
        "  RELATION ||--o{ TAG : carries"
      ], "\n")
      const model = yield* decodeErMermaid(osm)
      const misspelt = (format: "json" | "yaml", field: string) =>
        Effect.map(Schema.encodeEffect(Data.codec(ErDiagram, format))(model), (text) => {
          expect(String.split(text, field)).toHaveLength(2)
          return String.replace(text, field, String.replace(field, "name", "nmae"))
        })
      const problems = (format: "json" | "yaml", text: string) =>
        Result.map(Data.parse(ErDiagram, format)(text), (m) => Diagram.problems(ErDiagram, m))
      const json = problems("json", yield* misspelt("json", `"name": "lat"`))
      const yaml = yield* misspelt("yaml", "name: lat")
      expect(Result.map(json, (ps) => Array.map(ps, (p) => [p.code, p.at]))).toEqual(Result.succeed([
        ["unknown-field", "/entities/NODE/attributes/1/nmae"],
        ["missing-field", "/entities/NODE/attributes/1/name"]
      ]))
      expect(problems("yaml", yaml)).toEqual(json)
      // The codec checks as it reads: the Schema's first issue fails the whole text.
      expect(Result.isFailure(decodeErDiagramYaml(yaml))).toBe(true)
      const unread = Data.parse(ErDiagram, "yaml")("entities: [")
      const reason = Result.isFailure(unread) ? unread.failure.reason : undefined
      expect(isUnreadable(reason) && Array.map(reason.problems, (p) => [p.code, p.at])).toEqual([[
        "syntax",
        ""
      ]])
    }))

  it("writes TOML numbers JSON cannot hold, and refuses a null", () => {
    const Measured = Diagram.make(
      // @effect-diagnostics-next-line schemaNumber:off -- the test writes Infinity and NaN to TOML
      Schema.Struct({ ...fields, weight: Schema.optionalKey(Schema.NullOr(Schema.Number)) }),
      { ...options, name: "measured" }
    )
    const codec = Data.codec(Measured, "toml")
    const base = { nodes: [{ id: "a" }], edges: [] }
    for (const weight of [Infinity, -Infinity, 2 ** 60, 0.5]) {
      const text = Schema.encodeUnknownResult(codec)({ ...base, weight })
      expect(Result.isSuccess(text) && Schema.decodeResult(codec)(text.success)).toEqual(
        Result.succeed({ ...base, weight })
      )
    }
    const refused = Schema.encodeUnknownResult(codec)({ ...base, weight: null })
    expect(Result.isFailure(refused) && refused.failure.message).toContain("TOML has no null (at /weight)")
  })
})

describe("Data.problems, at a value of several kinds", () => {
  const Kinds = Schema.Struct({
    of: Schema.Union([
      Schema.Struct({ type: Schema.String, model: Schema.Unknown }),
      Schema.String,
      Schema.Struct({ ref: Schema.String })
    ]),
    width: Schema.optional(Schema.Finite),
    curve: Schema.optional(Schema.Union([
      Schema.Literals(["ease", "linear"]),
      Schema.TaggedStruct("Spring", { mass: Schema.Finite }),
      Schema.TaggedStruct("Steps", { steps: Schema.Finite })
    ]))
  })
  const said = (input: unknown) =>
    Array.map(Data.problems(Kinds, input).problems, (p) => `${p.severity} ${p.at}: ${p.message}`)

  it("says what keeps the value from the kind it comes nearest to", () => {
    expect(said({ of: { type: "er", model: {}, note: "mine" } })).toEqual(["warning /of/note: note is not a field"])
    expect(said({ of: { type: "er", modle: {} } })).toEqual([
      "warning /of/modle: modle is not a field; did you mean model?",
      "error /of/model: model is required"
    ])
    // A field that may be left out has one kind.
    expect(said({ of: "er", width: "390" })).toEqual([expect.stringMatching(/^error \/width: Expected number/)])
    expect(said({ of: "er", curve: { _tag: "Sprng" } })).toEqual([
      "error /curve/_tag: \"Sprng\" is not one of Spring, Steps; the nearest is Spring"
    ])
  })

  it("names none where two kinds are as near, or none has a field of the value's", () => {
    const none = ["error /of: matches none of the 3 kinds here, such as {type, model} or {ref}"]
    expect([said({ of: { type: "er", ref: 2 } }), said({ of: {} })]).toEqual([none, none])
    expect(said({ of: 4 })).toEqual(["error /of: Expected object | string"])
  })
})

describe("Data.salvage", () => {
  it("is the example where a list that may not be empty has nothing right, after a few rounds", () => {
    const Row = Schema.Struct({ id: Part.Id, value: Schema.optionalKey(Schema.Finite) })
    const schema = Schema.Struct({ rows: Part.collection(Row, { role: "node" }).check(Schema.isMinLength(1)) })
    const salvage = (input: unknown) => Data.salvage(schema, input, { rows: [{ id: "eg" }] })
    expect(salvage({ rows: [{ id: "a", value: "x" }] }).model).toEqual({ rows: [{ id: "a" }] })
    // The list goes, an empty one is given in its place once, that one goes, and the example is what is left.
    for (const input of [{ rows: [] }, { rows: 5 }]) {
      const { applied, model } = salvage(input)
      expect(model).toEqual({ rows: [{ id: "eg" }] })
      expect(Array.map(applied, (op) => `${op.op} ${op.path}`)).toEqual([
        "remove /rows",
        "add /rows",
        "remove /rows",
        "replace "
      ])
    }
  })

  it("takes no more than a type's own checks need: the field that closes a loop, and of parts that clash all but one", () => {
    const Row = Schema.Struct({
      id: Part.Id,
      after: Schema.optionalKey(Schema.String),
      seat: Schema.optionalKey(Schema.Finite)
    })
    const check = Schema.makeFilter(({ rows }: { readonly rows: ReadonlyArray<typeof Row.Type> }) => {
      const said = (i: number, field: string, code: string) => ({
        path: ["rows", i, field],
        issue: new SchemaIssue.InvalidValue({ message: code, "diagram/code": code })
      })
      const issues = Array.flatMap(rows, ({ after, id, seat }, i) => [
        ...(after === id ? [said(i, "after", "cycle")] : []),
        ...(seat !== undefined && Array.some(rows, (o, j) => j !== i && o.seat === seat)
          ? [said(i, "seat", "rows/taken")]
          : [])
      ])
      return issues.length === 0 ? undefined : issues
    })
    const schema = Schema.Struct({ rows: Part.collection(Row, { role: "node" }) }).check(check)
    const kept = (rows: ReadonlyArray<typeof Row.Type>) => Data.salvage(schema, { rows }, { rows: [] }).model.rows
    expect(kept([{ id: "a", after: "a", seat: 1 }, { id: "b" }])).toEqual([{ id: "a", seat: 1 }, { id: "b" }])
    // Each pair keeps its second: with the first gone nothing is wrong with it.
    const pairs = [{ id: "a", seat: 1 }, { id: "b", seat: 1 }, { id: "c", seat: 2 }, { id: "d", seat: 2 }]
    expect(kept(pairs)).toEqual([{ id: "b", seat: 1 }, { id: "d", seat: 2 }])
    // Forty in one seat: ten go one by one, then 15 of 30, 8 of 15, 4 of 7, 2 of 3.
    expect(kept(Array.makeBy(40, (i) => ({ id: `r${i}`, seat: 1 })))).toEqual([{ id: "r39", seat: 1 }])
  })
})

describe("Data", () => {
  it("detects a format from a file name, else from the text's first characters", () => {
    const cases: ReadonlyArray<readonly [string | undefined, string, Data.Format]> = [
      ["a.JSON", "", "json"],
      ["dir.v2/a.yml", "", "yaml"],
      ["a.json5", "", "json5"],
      ["a.jsonc", "", "jsonc"],
      ["a.toml", "", "toml"],
      ["a.lines", "", "lines"],
      [undefined, " {\"nodes\": []}", "json"],
      [undefined, "{nodes: []}", "json5"],
      [undefined, "{\"nodes\": [1,]}", "json5"],
      [undefined, "{\n  // c\n  \"nodes\": []\n}", "jsonc"],
      [undefined, "---\nnodes: []", "yaml"],
      [undefined, "nodes:\n  - id: a", "yaml"],
      [undefined, "[[nodes]]\nid = \"a\"", "toml"],
      [undefined, "title = \"x\"", "toml"],
      ["notes.txt", "toy \"Review\"\ndraft", "lines"]
    ]
    for (const [name, text, format] of cases) expect(Data.detect(name, text), `${name} ${text}`).toBe(format)
  })

  it.effect("reads CSV rows into the first collection: by header or by columns, numbers except in id and label", () =>
    Effect.gen(function*() {
      expect(yield* Data.csv(Rows)("id,label,value\r\na,\"Alpha, \"\"A\"\"\",1\n\nb,7,\"2,500\"\nc,,\n")).toEqual(
        {
          rows: [{ id: "a", label: "Alpha, \"A\"", value: 1 }, { id: "b", label: "7", value: 2500 }, { id: "c" }]
        }
      )
      expect(yield* Data.csv(Rows, { columns: { name: "id", n: "value" } })("name,n\nx,-1.5e2")).toEqual(
        { rows: [{ id: "x", value: -150 }] }
      )
      const open = yield* Effect.flip(Data.csv(Rows)("id\n\"a\nb"))
      expect(open.reason).toMatchObject({
        _tag: "Unreadable",
        problems: [{ code: "syntax", message: "the quote opened on line 2 is never closed" }]
      })
      const wrong = yield* Effect.flip(Data.csv(Rows)("id,value\na,x"))
      expect(wrong.reason._tag).toBe("Invalid")
    }))

  it.effect("maps CSV through the type's table when it has one", () =>
    Effect.gen(function*() {
      const Columns = Diagram.make(Rows.schema, {
        name: "columns",
        drawing: Rows.drawing,
        guide: { use: "Columns.", avoid: "Anything else.", example: { rows: [] } },
        table: (header, rows) => ({
          rows: Array.map(header, (h, i) => ({ id: h, value: rows.length === 0 ? 0 : Number(rows[0]?.[i]) }))
        })
      })
      expect(yield* Data.csv(Columns)("a,b\n1,2")).toEqual(
        { rows: [{ id: "a", value: 1 }, { id: "b", value: 2 }] }
      )
    }))

  // Every row is read before the parts are counted. By hand: row i is { id: r<i>, value: i }; 2,000 rows are the
  // default budget's `maxParts`, and 20,000 are all read and then refused as 20,000 parts past 2,000.
  it.effect("reads a long CSV whole: 2,000 rows, and 20,000 counted before they are refused", () =>
    Effect.gen(function*() {
      const table = (n: number) => `id,value\n${Array.join(Array.makeBy(n, (i) => `r${i},${i}`), "\n")}`
      const { rows } = yield* Data.csv(Rows)(table(2_000))
      expect([rows.length, rows[0], rows[1_999]]).toEqual([2_000, { id: "r0", value: 0 }, {
        id: "r1999",
        value: 1_999
      }])
      const over = yield* Effect.flip(Data.csv(Rows)(table(20_000)))
      expect(over.reason).toMatchObject({
        _tag: "TooLarge",
        actual: 20_000,
        max: 2_000
      })
    }))

  it("hardens line form: S3 __proto__, DEL/surrogates in quote, empty/comment input, nested JSON, edge targets, maxSource", () => {
    // S3: __proto__ creates an own data property without mutating prototype.
    const proto = Lines.read(Toy.catalog, Toy.name)("toy __proto__={\"polluted\":true}\na\n")
    expect(Result.isSuccess(proto)).toBe(true)
    if (Result.isSuccess(proto)) {
      expect(Object.getPrototypeOf(proto.success)).toBe(Object.prototype)
      expect("polluted" in proto.success).toBe(false)
      expect(Record.has(proto.success, "__proto__")).toBe(true)
    }
    // quote(): escapes \x7f (TOML round-trip), strips lone surrogates, preserves valid surrogate pairs.
    expect(Lines.quote("a\x7fb")).toBe("\"a\\u007fb\"")
    expect(Lines.quote("hi\uD800\uDC00there\uD800end\uDC00")).toBe("\"hi\uD800\uDC00thereend\"")
    const delModel: Model = { title: "a\x7fb", nodes: [{ id: "a" }], edges: [] }
    const tomlDel = write("toml", delModel)
    expect(Result.isSuccess(tomlDel) && read("toml", tomlDel.success)).toEqual(Result.succeed(delModel))
    // Empty and comment-only input fail cleanly instead of returning {}.
    expect(Result.isFailure(Lines.read(Toy.catalog, Toy.name)(""))).toBe(true)
    expect(Result.isFailure(Lines.read(Toy.catalog, Toy.name)("# comment\n  \n# another"))).toBe(true)
    // Nested JSON with spaces tokenizes accurately.
    const nested = Lines.read(Toy.catalog, Toy.name)("toy meta={\"a\": [1, 2], \"b\": {\"c\": \"x y\"}}\na\n")
    expect(nested).toEqual(Result.succeed({ meta: { a: [1, 2], b: { c: "x y" } }, nodes: [{ id: "a" }] }))
    // Incomplete arrow edge fails cleanly.
    expect(Result.isFailure(Lines.read(Toy.catalog, Toy.name)("toy\na ->\n"))).toBe(true)
    expect(Result.isFailure(Lines.read(Toy.catalog, Toy.name)("toy\na -> \"label\"\n"))).toBe(true)
    // headerName skips blank lines and # comments, and ignores Mermaid headers like `flowchart LR`.
    expect(Lines.headerName("\n# comment\n  flowchart \"Title\"\na\n")).toEqual(Option.some("flowchart"))
    expect(Lines.headerName("# comment\nflowchart LR\n  A --> B\n")).toEqual(Option.none())
    expect(Lines.headerName("# only comment\n")).toEqual(Option.none())
    // S10: optional maxSource cap.
    expect(Result.isFailure(Data.parse(Toy, "lines", { maxSource: 5 })("toy\na\nb\n"))).toBe(true)
  })

  it.effect("hardens CSV, detect, parse and streaming JSON reader (S4, S10, BOM, EOF comma, European decimals, mismatched brackets)", () =>
    Effect.gen(function*() {
      // Trailing comma at EOF keeps the last row; UTF-8 BOM + quoted header succeeds.
      expect(yield* Data.csv(Rows)("\uFEFF\"id\",label,value\na,Alpha,1\nb,,")).toEqual(
        { rows: [{ id: "a", label: "Alpha", value: 1 }, { id: "b" }] }
      )
      // CR-only unclosed quote reports accurate line number.
      const cr = yield* Effect.flip(Data.csv(Rows)("id\ra\r\"unclosed"))
      expect(cr.reason).toMatchObject({
        _tag: "Unreadable",
        problems: [{ code: "syntax", message: "the quote opened on line 3 is never closed" }]
      })
      // S4: Object.prototype header names don't pull functions from options.columns.
      const seenHeaders: Array<ReadonlyArray<string>> = []
      const Capture = Diagram.make(Rows.schema, {
        name: "capture",
        drawing: Rows.drawing,
        guide: { use: "Capture.", avoid: "Anything else.", example: { rows: [] } },
        table: (header) => (seenHeaders.push(header), { rows: [] })
      })
      expect(yield* Data.csv(Capture, { columns: { name: "id" } })("name,toString,constructor\na,x,y")).toEqual({
        rows: []
      })
      expect(seenHeaders[0]).toEqual(["id", "toString", "constructor"])
      // European "1,5" stays a string (fails Finite schema instead of becoming 15), and "1e999" is not Infinity.
      expect((yield* Effect.flip(Data.csv(Rows)("id,value\na,\"1,5\""))).reason._tag).toBe("Invalid")
      expect((yield* Effect.flip(Data.csv(Rows)("id,value\na,1e999"))).reason._tag).toBe("Invalid")
      expect(yield* Data.csv(Rows)("id,value\na,\"1,234,567.5\"")).toEqual(
        { rows: [{ id: "a", value: 1234567.5 }] }
      )
      // S10: maxSource cap on parse and csv returns TooLarge.
      const overCsv = yield* Effect.flip(Data.csv(Rows, { maxSource: 5 })("id,value\na,1"))
      expect(overCsv.reason).toMatchObject({
        _tag: "TooLarge",
        limit: "source",
        max: 5
      })
      const overParse = Data.parse(Toy, "json", { maxSource: 5 })("{\"nodes\":[]}")
      expect(Result.isFailure(overParse) && overParse.failure.reason).toMatchObject({
        _tag: "TooLarge",
        limit: "source",
        max: 5
      })
      // detect(): apostrophes and URLs in JSON, BOM JSON, comment-first JSONC/JSON5/YAML/TOML.
      expect(Data.detect(undefined, "{\"label\": \"Alice's\", \"url\": \"https://example.com\"}")).toBe("json")
      expect(Data.detect(undefined, "\uFEFF{\"nodes\": []}")).toBe("json")
      expect(Data.parse(Toy, "json")("\uFEFF{\"nodes\": []}")).toEqual(Result.succeed({ nodes: [] }))
      expect(Data.detect(undefined, "// comment\n{\"nodes\": []}")).toBe("jsonc")
      expect(Data.detect(undefined, "/* comment */\n{nodes: []}")).toBe("json5")
      expect(Data.detect(undefined, "# comment\nnodes:\n  - id: a")).toBe("yaml")
      expect(Data.detect(undefined, "# comment\n[[nodes]]\nid = \"a\"")).toBe("toml")
      // Streaming JSON reader emits syntax error on mismatched `}` inside nested `[`.
      for (const bad of ["{\"nodes\": [[}]}", "{\"nodes\": [{\"a\": [}]}]}"]) {
        const feed = Json.reader(parseJson)
        const events = feed(bad)
        expect(Array.some(events, (e) => Array.some(e.problems, (p) => p.code === "syntax")), bad).toBe(true)
      }
    }))
})
