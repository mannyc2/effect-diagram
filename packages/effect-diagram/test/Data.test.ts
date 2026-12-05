import { describe, expect, it } from "@effect/vitest"
import * as Data from "effect-diagram/Data"
import * as Diagram from "effect-diagram/Diagram"
import * as Kernel from "effect-diagram/Kernel"
import * as Part from "effect-diagram/Part"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import { ErDiagram } from "effect-diagram/types/er"
import { mermaid as erMermaid } from "effect-diagram/types/er/mermaid"
import * as Arbitrary from "effect/Arbitrary"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import { example, fields, type Model, options, Toy } from "./toy.ts"

const FORMATS: ReadonlyArray<Data.Format> = ["json", "json5", "jsonc", "yaml", "toml", "lines"]
const write = (format: Data.Format, model: Model) => Schema.encodeUnknownResult(Data.codec(Toy, format))(model)
const read = (format: Data.Format, text: string) => Schema.decodeResult(Data.codec(Toy, format))(text)

/** The laws' models: the guide example and the arbitrary ones (`Testing.laws` draws 50 with seed 1). */
const lawModels = (count: number) =>
  Arbitrary.sampleEffect(Testing.arbitrary(Toy), { count, seed: 1, size: 8 }).pipe(
    Effect.map((models) => [example, ...models])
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
      expect(yield* Testing.roundTrip(Data.codec(Toy, "lines"), Testing.arbitrary(Toy), { runs: 200 })).toEqual({
        law: "roundTrip",
        ok: true
      })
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
        expect(yield* Testing.roundTrip(Data.codec(Toy, format), Testing.arbitrary(Toy)), format).toEqual({
          law: "roundTrip",
          ok: true
        })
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

  it("parses each format to the document unchecked, so a YAML model's field errors come at JSON's pointers", () => {
    // er-osm-elements' model, lat's name misspelt nmae: the docs example effect-schema-problems, in JSON and YAML.
    const osm = [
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
    ].join("\n")
    const model = Schema.decodeSync(erMermaid.codec)(osm)
    const misspelt = (format: "json" | "yaml", field: string) => {
      const text = Schema.encodeSync(Data.codec(ErDiagram, format))(model)
      expect(text.split(field)).toHaveLength(2)
      return text.replace(field, field.replace("name", "nmae"))
    }
    const problems = (format: "json" | "yaml", text: string) =>
      Result.map(Data.parse(ErDiagram, format)(text), Diagram.problems(ErDiagram))
    const json = problems("json", misspelt("json", `"name": "lat"`))
    const yaml = misspelt("yaml", "name: lat")
    expect(Result.map(json, (ps) => ps.map((p) => [p.code, p.at]))).toEqual(Result.succeed([
      ["unknown-field", "/entities/NODE/attributes/1/nmae"],
      ["missing-field", "/entities/NODE/attributes/1/name"]
    ]))
    expect(problems("yaml", yaml)).toEqual(json)
    // The codec checks as it reads: the Schema's first issue fails the whole text.
    expect(Result.isFailure(Schema.decodeResult(Data.codec(ErDiagram, "yaml"))(yaml))).toBe(true)
    const unread = Data.parse(ErDiagram, "yaml")("entities: [")
    const reason = Result.isFailure(unread) ? unread.failure.reason : undefined
    expect(reason?._tag === "Unreadable" && reason.problems.map((p) => [p.code, p.at])).toEqual([["syntax", ""]])
  })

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
      drawing: () => Kernel.done({ ...Scene.empty(0, 0), type: "rows" }),
      guide: { use: "Rows.", avoid: "Anything else.", example: { rows: [] } }
    }
  )

  it("reads CSV rows into the first collection: by header or by columns, numbers except in id and label", () => {
    expect(Data.csv(Rows)("id,label,value\r\na,\"Alpha, \"\"A\"\"\",1\n\nb,7,\"2,500\"\nc,,\n")).toEqual(
      Result.succeed({
        rows: [{ id: "a", label: "Alpha, \"A\"", value: 1 }, { id: "b", label: "7", value: 2500 }, { id: "c" }]
      })
    )
    expect(Data.csv(Rows, { columns: { name: "id", n: "value" } })("name,n\nx,-1.5e2")).toEqual(
      Result.succeed({ rows: [{ id: "x", value: -150 }] })
    )
    const open = Data.csv(Rows)("id\n\"a\nb")
    expect(Result.isFailure(open) && open.failure.reason).toMatchObject({
      _tag: "Unreadable",
      problems: [{ code: "syntax", message: "the quote opened on line 2 is never closed" }]
    })
    const wrong = Data.csv(Rows)("id,value\na,x")
    expect(Result.isFailure(wrong) && wrong.failure.reason._tag).toBe("Invalid")
  })

  it("maps CSV through the type's table when it has one", () => {
    const Columns = Diagram.make(Rows, {
      name: "columns",
      drawing: Rows.drawing,
      guide: { use: "Columns.", avoid: "Anything else.", example: { rows: [] } },
      table: (header, rows) => ({
        rows: header.map((h, i) => ({ id: h, value: rows.length === 0 ? 0 : Number(rows[0]?.[i]) }))
      })
    })
    expect(Data.csv(Columns)("a,b\n1,2")).toEqual(
      Result.succeed({ rows: [{ id: "a", value: 1 }, { id: "b", value: 2 }] })
    )
  })
})
