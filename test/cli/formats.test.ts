import { describe, expect, it, vi } from "@effect/vitest"
import { Effect, Option, Result, Schema } from "effect"
import { Json5 as Json5Parser, Jsonc, Toml as TomlParser, Yaml as YamlParser } from "effect/encoding"
import { readFileSync } from "node:fs"
import { expectTypeOf } from "vitest"
import { Figure, Format, type Mark } from "effect-diagram"
import * as Commands from "effect-diagram/cli"
import { LabelsBank, Ptr } from "effect-diagram/examples"
import { Json, Json5, Markdown, Toml, Yaml } from "effect-diagram/formats"
import { all as mermaid } from "effect-diagram/mermaid"
import * as Types from "effect-diagram/types"
import { corpus, encoded, refused } from "../harness.ts"
import { GRAMMARS, NAMES, TYPES, typeOf } from "../reading.ts"

const EXAMPLES = { links: LabelsBank.links, flowing: LabelsBank.flowing, explained: LabelsBank.explained, feeds: Ptr.feeds }

/** The data languages, each a module of its own. */
const LANGUAGES = [Json, Json5, Yaml, Toml] as const
type Format = (typeof LANGUAGES)[number]["name"]
const languageOf = (format: Format) => LANGUAGES.find((language) => language.name === format)!

/** The flowchart's reader of a format. */
const flowchart = (format: Format) => languageOf(format).reader("flowchart", Types.Flowchart.Model)

/** A value as a format writes it, with no model's Schema between: its reader of anything's writer. */
const writtenAs = (format: Format, value: unknown) => languageOf(format).reader("value", Schema.Unknown).encode!(value)

const decoded = (format: Format, text: string) => flowchart(format).decode(text)

/** Whether a text is whole Unicode, with no half of a surrogate pair alone, which encodeURIComponent refuses. */
const isWellFormed = (text: string): boolean => {
  try {
    encodeURIComponent(text)
    return true
  } catch {
    return false
  }
}

const wellFormed = (value: unknown): boolean =>
  typeof value === "string"
    ? isWellFormed(value)
    : Array.isArray(value)
    ? value.every(wellFormed)
    : typeof value === "object" && value !== null
    ? Object.entries(value).every(([key, item]) => isWellFormed(key) && wellFormed(item))
    : true

/** A text's diagrams as the command line reads them: through the core's `read`, with the formats and types its handlers read with. */
const readAs = (source: Format.Source) => Effect.runSync(Format.read(source).pipe(Effect.provide(Commands.Handlers)))

/** The format the command line reads a source in, by the format whose reader `read` asks, or none where it asks none. */
const formatOf = (source: Format.Source): Option.Option<string> => {
  const asked = [Markdown, mermaid, Json, Json5, Yaml, Toml].map((format) => [format.name, vi.spyOn(format, "read")] as const)
  try {
    readAs(source)
    return Option.fromUndefinedOr(asked.find(([, spy]) => spy.mock.calls.length > 0)?.[0])
  } finally {
    for (const [, spy] of asked) spy.mockRestore()
  }
}

const problemsOf = (format: Format, text: string) =>
  Result.match(decoded(format, text), { onSuccess: () => [], onFailure: (error) => error.problems })

describe("formats", () => {
  it("names a file's format by its extension, and none for an extension no format has", () => {
    const named = (name: string) => formatOf({ text: "", name })
    expect(["a.json", "b.JSON5", "c.yml", "d.yaml", "e.toml", "f.mmd", "g.md", "h.txt"].map(named)).toEqual([
      ...["json", "json5", "yaml", "yaml", "toml", "mermaid", "markdown"].map((name) => Option.some(name)),
      Option.none()
    ])
  })

  it("names no format for a format's name none of them has", () => {
    expect(formatOf({ text: "{}", format: "jsonc" })).toEqual(Option.none())
  })

  for (const { name: format } of LANGUAGES) {
    it(`writes kace's diagrams as ${format} and reads them back the same`, () => {
      const reader = flowchart(format)
      for (const [name, diagram] of Object.entries(EXAMPLES)) {
        const text = encoded(reader, diagram)
        expect(Result.getOrThrow(reader.decode(text)), name).toEqual(diagram)
      }
    })

    it.prop(`reads back any diagram it writes as ${format}`, { diagram: Types.Flowchart.Model }, ({ diagram }) => {
      const reader = flowchart(format)
      // TOML holds only well-formed Unicode, and its writer says so rather than write what it can't read back.
      if (format === "toml" && !wellFormed(diagram)) {
        expect(refused(reader.encode!(diagram))).toEqual([["not-written", "", "TOML holds only well-formed Unicode, so a string with a lone surrogate can't be written as TOML"]])
        return
      }
      expect(Result.getOrThrow(reader.decode(encoded(reader, diagram)))).toEqual(diagram)
    }, { arbitrary: { runs: 150 } })
  }

  it("writes what Effect's own parsers read back as the same value", () => {
    const value = {
      plain: "Faheem Akram",
      tricky: ["", " lead", "trail ", "a: b", "# not a comment", "- dash", "true", "null", "1.5", "0x10", "yes", "<<", "{x}", "line\nbreak", "tab\there", "quote \" and '", "é ✓ 漢"],
      numbers: [0, -3, 2.5, 1e21, -0.125],
      flags: [true, false],
      empty: { list: [], table: {} },
      nested: { deep: { deeper: { value: 1 } }, rows: [[{ cells: ["a", "b"] }], []] },
      tables: [{ id: "a", style: { fill: "red" } }, { id: "b", list: [{ x: 1 }, { x: 2 }] }],
      "needs quotes": 1,
      "dotted.key": 2
    }
    expect(Result.getOrThrow(Jsonc.parse(Result.getOrThrow(writtenAs("json", value))))).toEqual(value)
    expect(Result.getOrThrow(Json5Parser.parse(Result.getOrThrow(writtenAs("json5", value))))).toEqual(value)
    expect(YamlParser.parse(Result.getOrThrow(writtenAs("yaml", value)))).toEqual(value)
    expect({ ...Result.getOrThrow(TomlParser.parse(Result.getOrThrow(writtenAs("toml", value)))) }).toEqual(value)
  })

  it("says why TOML can't hold a value, of the parts it can't hold the first it would write", () => {
    // Its reason is the words of the one problem its writer gives.
    const why = (value: unknown) => Result.match(writtenAs("toml", value), { onFailure: (error) => error.problems.map((problem) => problem.what).join("; "), onSuccess: () => "written" })
    expect(why([1, 2])).toBe("TOML's top level is a table, so only an object can be written as TOML")
    expect(why({ a: [1, null] })).toBe("TOML has no null, so a value that's null can't be written as TOML")
    expect(why({ "\ud800": 1 })).toBe("TOML holds only well-formed Unicode, so a string with a lone surrogate can't be written as TOML")
    // A table's own keys are written before its tables, so the string under `s` is refused before the null under `t`.
    expect(why({ t: { x: null }, s: "\ud800" })).toBe("TOML holds only well-formed Unicode, so a string with a lone surrogate can't be written as TOML")
    expect(why({ t: { x: null }, s: "fine" })).toBe("TOML has no null, so a value that's null can't be written as TOML")
    expect(why({ a: undefined, b: 1 })).toBe("written")
  })

  it("points a parse error at the line and column the parser names", () => {
    const [problem] = problemsOf("toml", 'title = "x"\nnodes = [\n  { id = "a", label = }\n]\n')
    expect(problem?.code).toBe("parse")
    expect(problem?.at).toEqual({ line: 3, column: 23, source: '  { id = "a", label = }' })
    const [json] = problemsOf("json", '{\n  "title": "x",\n  "nodes": [,]\n}')
    expect(json?.at?.line).toBe(3)
    const [json5] = problemsOf("json5", "{ title: 'x', nodes: [, ] }")
    expect([json5?.what, json5?.fix, json5?.at?.column]).toEqual(["The text isn't JSON5: Invalid JSON5", "Correct the JSON5 at line 1, column 23", 23])
    // YAML's parser names an offset in a flow, not a line, so the problem carries its words and no place.
    const [yaml] = problemsOf("yaml", "title: [x\nnodes: []\n")
    expect([yaml?.code, yaml?.what, yaml?.fix, yaml?.at]).toEqual(["parse", "The text isn't YAML: Expected ',' at flow offset 2", "Correct the YAML so it parses", undefined])
  })

  it("points a Schema issue at the key its path names, in each format", () => {
    const diagram = { title: "x", nodes: [{ id: "a", label: "A" }, { id: "b", label: 7 }], edges: [] }
    for (const { name: format } of LANGUAGES) {
      const text = Result.getOrThrow(writtenAs(format, diagram))
      const [problem] = problemsOf(format, text)
      expect(problem?.code, format).toBe("shape")
      expect(problem?.path, format).toBe("nodes[1].label")
      expect(problem?.at?.source, format).toMatch(/label/)
    }
  })

  it("points a missing key at the part of the text that should hold it", () => {
    const yaml = "title: Links\nnodes:\n  - id: a\n    label: A\n  - id: b\nedges: []\n"
    const [problem] = problemsOf("yaml", yaml)
    expect(problem?.path).toBe("nodes[1].label")
    expect(problem?.at).toEqual({ line: 5, column: 5, source: "  - id: b" })
    const toml = 'title = "Links"\nedges = []\n\n[[nodes]]\nid = "a"\nlabel = "A"\n\n[[nodes]]\nid = "b"\n'
    const [missing] = problemsOf("toml", toml)
    expect(missing?.path).toBe("nodes[1].label")
    expect(missing?.at?.line).toBe(8)
  })

  it("finds keys and items in each format's structures", () => {
    const at = (format: Format, text: string, path: Parameters<ReturnType<typeof Json.locate>>[0]) => {
      const offset = languageOf(format).locate(text)(path)
      return offset === undefined ? undefined : text.slice(offset, offset + 8)
    }
    expect(at("json5", "{ a: [1, { b: 'x', // note\n c: 2 }] }", ["a", 1, "c"])).toBe("c: 2 }] ")
    expect(at("yaml", "a:\n- x\n- k: 1\n  j: {p: [1, 2]}\n", ["a", 1, "j", "p", 1])).toBe("2]}\n")
    expect(at("yaml", "a: |\n  text: not a key\nb: 1\n", ["b"])).toBe("b: 1\n")
    expect(at("toml", '[t.u]\nv = 1\n[[w]]\nx = 1\n[[w]]\n"y z" = { q = [3, 4] }\n', ["w", 1, "y z", "q", 1])).toBe("4] }\n")
  })

})

/** A module's code, its comments left out. */
const codeOf = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "")

describe("each data language is a module of its own", () => {
  it("the one constructor names no language", () => {
    expect(codeOf("../../src/formats/Data.ts")).not.toMatch(/mermaid|markdown|json|yaml|toml/i)
  })

  it("each language imports only its own parser", () => {
    const parsers = (name: string) => [...codeOf(`../../src/formats/${name}.ts`).matchAll(/import \{ (\w+)(?: as \w+)? \} from "effect\/encoding"/g)].map((match) => match[1])
    expect(["Json", "Json5", "Yaml", "Toml"].map(parsers)).toEqual([["Jsonc"], ["Json5"], ["Yaml"], ["Toml"]])
    // The walks over YAML's blocks and TOML's tables are their languages' own, so the module JSON shares holds neither.
    expect(codeOf("../../src/internal/formats/Locate.ts")).not.toMatch(/yaml|toml/i)
  })

  it("gives a reader typed by the model's Schema it's made with, where once only Mermaid's were typed", () => {
    expectTypeOf(Yaml.reader("pie", Types.Pie.Model)).toEqualTypeOf<Format.Reader<Types.Pie.Model>>()
    expect(Yaml.reader("pie", Types.Pie.Model).format).toBe("yaml")
  })
})

describe("every type in every format", () => {
  /** The name of each type's corpus file, where it isn't the type's own. */
  const CORPUS: Readonly<Record<string, string>> = { gitGraph: "git", quadrantChart: "quadrant", treeView: "treeview" }

  it("has a Mermaid grammar for each type, each reading into a type with a Schema", () => {
    expect(GRAMMARS.length).toBe(33)
    expect(GRAMMARS.map((grammar) => grammar.type.name).sort()).toEqual([...NAMES].sort())
  })

  it("writes each documented example of each type in each format, and reads it back the same, as the command line does", () => {
    let read = 0
    for (const grammar of GRAMMARS) {
      const name = grammar.type.name
      const models = corpus(CORPUS[name] ?? name).map((text) => grammar.decode(text)).filter(Result.isSuccess).map((result) => result.success)
      expect(models.length, name).toBeGreaterThan(0)
      for (const model of models) {
        for (const language of LANGUAGES) {
          const format = language.name
          const text = encoded(language.reader(name, typeOf(name).Model), model)
          const back = readAs({ text, format, type: name })
          expect(back.problems, `${name} as ${format}`).toEqual([])
          expect(back.entries[0]?.model, `${name} as ${format}`).toEqual(model)
          read++
        }
      }
    }
    expect(read).toBeGreaterThan(2000)
  })
})

// A diagram written as data may carry a look beside its model, under `look` (REWRITE.md at f57f40e5a, step 4, item 19): the look
// a figure adds to its type, decoded strictly by the type's `Figure.lookOf`, and the diagram drawn as
// `Figure.make(module, look)` draws it, through a type the figure makes (`Figure.toType`), so `Format.render` is as
// it was.
describe("a look written beside a model", () => {
  const PETS: Types.Pie.Model = { title: "Pets", slices: [{ label: "Dogs", value: 386 }, { label: "Cats", value: 85 }, { label: "Rats", value: 15 }] }
  const DOGS = { rules: [{ select: { slice: "Dogs" }, set: { fill: "accent" } }] }

  const textOf = (format: Format, value: unknown): string => Result.getOrThrow(writtenAs(format, value))

  /** A text drawn as the command line draws it, through the core's `render`, or the problems that keep it from being drawn. */
  const renderAs = (source: Format.Source) => Effect.runSync(Effect.result(Format.render(source).pipe(Effect.provide(Commands.Handlers))))

  /** Whether a mark draws the first slice, Dogs, or a part of it. */
  const ofDogs = (mark: Mark.Mark): boolean => mark.of[0] === "slices" && mark.of[1] === 0

  it("names no field `look` in any type's model, so the key is the look's in every type", () => {
    const fields = TYPES.map((module) => ("fields" in module.Model && typeof module.Model.fields === "object" && module.Model.fields !== null ? Object.keys(module.Model.fields) : undefined))
    expect(fields.filter((each) => each !== undefined)).toHaveLength(33)
    expect(fields.filter((each) => each?.includes("look"))).toEqual([])
  })

  it("draws a model whose look has a rule that paints a part as the figure of its type and that look, the part painted, in each format", () => {
    const figure = Figure.make(Types.Pie, Schema.decodeUnknownSync(Figure.lookOf(Types.Pie))(DOGS))
    const plain = Types.Pie.type.draw(PETS)
    const drawn = Figure.draw(figure, PETS)
    expect(drawn.marks.filter(ofDogs).length).toBeGreaterThan(0)
    drawn.marks.forEach((mark, at) => {
      const was = plain.marks[at]!
      if (!ofDogs(mark)) expect(mark, mark.id).toStrictEqual(was)
      else if (mark.shape.type !== "text") expect(mark.fill, mark.id).toBe("accent")
    })
    for (const { name: format } of LANGUAGES) {
      const rendered = renderAs({ text: textOf(format, { ...PETS, look: DOGS }), format, type: "pie" })
      if (Result.isFailure(rendered)) throw new Error(`A pie with a look draws as ${format}: ${rendered.failure.message}`)
      expect(rendered.success.model, format).toEqual(PETS)
      expect(rendered.success.type.name, format).toBe("pie")
      expect(rendered.success.picture.marks, format).toEqual(drawn.marks)
      expect(rendered.success.svg, format).not.toBe(Result.getOrThrow(renderAs({ text: textOf(format, PETS), format, type: "pie" })).svg)
    }
  })

  it("fails a misspelt key of the look with the look's keys listed, at its place in the text", () => {
    const misspelt = readAs({ text: textOf("yaml", { ...PETS, look: { rulez: DOGS.rules } }), format: "yaml", type: "pie" })
    expect(misspelt.entries).toEqual([])
    const [problem, ...rest] = misspelt.problems
    expect(rest).toEqual([])
    expect(problem).toMatchObject({ code: "unknown-key", path: "look.rulez", fix: "Change the key to `\"rules\"`" })
    for (const key of ["layout", "rules", "guides", "selections", "sort"]) expect(problem?.what).toContain(`\`"${key}"\``)
    expect(problem?.at?.source).toMatch(/rulez/)
    // A part a rule picks by a name the pie's parts don't have fails the same way, with them listed.
    const slise = readAs({ text: textOf("json", { ...PETS, look: { rules: [{ select: { slise: "Dogs" }, set: { fill: "accent" } }] } }), format: "json", type: "pie" })
    expect(slise.problems).toMatchObject([{ code: "unknown-key", path: "look.rules[0].select.slise", fix: "Change the key to `\"slice\"`" }])
    expect(slise.problems[0]?.at?.source).toMatch(/slise/)
    // The model's problems and the look's are found at once.
    const both = readAs({ text: textOf("json", { ...PETS, titel: "Pets", look: { rulez: [] } }), format: "json", type: "pie" })
    expect(both.problems.map((each) => [each.code, each.path])).toEqual([["unknown-key", "titel"], ["unknown-key", "look.rulez"]])
  })

  it("draws a model whose look has no key exactly as the model alone draws", () => {
    for (const { name: format } of LANGUAGES) {
      const alone = Result.getOrThrow(renderAs({ text: textOf(format, PETS), format, type: "pie" }))
      const looked = Result.getOrThrow(renderAs({ text: textOf(format, { ...PETS, look: {} }), format, type: "pie" }))
      expect(looked.svg, format).toBe(alone.svg)
      expect(looked.picture, format).toEqual(alone.picture)
      expect(looked.model, format).toEqual(alone.model)
    }
  })

  it("writes the model back with the look its text wrote beside it, which reads back the same", () => {
    for (const { name: format } of LANGUAGES) {
      const [entry] = readAs({ text: textOf(format, { ...PETS, look: DOGS }), format, type: "pie" }).entries
      const back = encoded(entry?.reader, { ...PETS, title: "More pets" })
      expect(Result.getOrThrow(languageOf(format).parse(back)), format).toEqual({ ...PETS, title: "More pets", look: DOGS })
      expect(Result.getOrThrow(entry!.reader!.decode(back)), format).toEqual({ ...PETS, title: "More pets" })
    }
  })

  it("reads a text that names no type as the type its model fits, its look beside it", () => {
    const found = readAs({ text: textOf("json", { ...PETS, look: DOGS }), format: "json" })
    expect(found.problems).toEqual([])
    expect(found.entries.map((entry) => entry.type.name)).toEqual(["pie"])
  })

  it("leaves a look to the format's reading: a reader typed by a model's Schema reads a model, and fails a look with the model's keys listed", () => {
    const [problem] = Result.match(Json.reader("pie", Types.Pie.Model).decode(textOf("json", { ...PETS, look: DOGS })), { onSuccess: () => [], onFailure: (error) => error.problems })
    expect(problem).toMatchObject({ code: "unknown-key", path: "look" })
    expect(problem?.what).toContain("`\"slices\"`")
  })
})
