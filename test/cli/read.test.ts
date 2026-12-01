// The core's `read`, through formats it has never heard of. It names no format, picks one by the source's name for
// it, the file's extension, the text, then the caller's default, and holds every format to the same limits.
import { describe, expect, it, layer } from "@effect/vitest"
import { Context, Effect, Layer, Result, Schema } from "effect"
import { RpcTest } from "effect/rpc"
import { readFileSync } from "node:fs"
import { expectTypeOf } from "vitest"
import { Format, Limits, Problem } from "effect-diagram"
import { Json, Json5, Markdown, Toml, Yaml } from "effect-diagram/formats"
import * as Commands from "effect-diagram/cli"
import { Diagrams, Handlers } from "effect-diagram/cli/mcp"
import { all, of } from "effect-diagram/mermaid"
import * as Types from "effect-diagram/types"
import { Flowchart } from "effect-diagram/types"
import { encoded } from "../harness.ts"
import { grammarOf, renderMermaid, typeOf } from "../reading.ts"

const LINE = /^\s*(\w+)\s*->\s*(\w+)\s*$/

/** A diagram language from outside the library: one `a -> b` per line, read as a flowchart. */
const edges: Format.Format = {
  name: "edges",
  extensions: ["edges"],
  recognizes: (text) => text.split("\n").some((line) => LINE.test(line)),
  read: (text, reading) =>
    Effect.sync(() => {
      const pairs = text.split("\n").flatMap((line) => {
        const match = LINE.exec(line)
        return match === null ? [] : [[match[1] ?? "", match[2] ?? ""] as const]
      })
      const ids = [...new Set(pairs.flat())]
      const model = Schema.decodeUnknownSync(Flowchart.Model)({ title: "", nodes: ids.map((id) => ({ id, label: id })), edges: pairs.map(([from, to]) => ({ from, to })) })
      return { entries: [{ type: Flowchart.type, model, line: 1, words: reading.words }], problems: [] }
    })
}

/** A format whose reading never ends, as a parser does on text nested past the stack. */
const deep: Format.Format = {
  name: "deep",
  extensions: ["deep"],
  recognizes: () => false,
  read: () => Effect.sync(() => {
    const down = (depth: number): number => down(depth + 1) + 1
    return { entries: [], problems: [{ code: "never", severity: "error", path: "", what: String(down(0)), why: "", fix: "" }] }
  })
}

/** A format whose text holds others: parts split by a line `==`, each opening with the name of its format and its words. */
const stack: Format.Format = {
  name: "stack",
  extensions: ["stack"],
  recognizes: () => false,
  holds: true,
  read: (text, reading) =>
    Effect.gen(function*() {
      const entries: Array<Format.Entry> = []
      const problems = []
      for (const [index, part] of text.split("\n==\n").entries()) {
        const [head = "", ...rest] = part.split("\n")
        const [format = "", ...words] = head.trim().split(/\s+/)
        const found = yield* reading.read({ text: rest.join("\n"), format, words })
        entries.push(...found.entries.map((entry) => ({ ...entry, key: String(index + 1) })))
        problems.push(...found.problems)
      }
      return { entries, problems }
    })
}

/** A source read with the formats given, the data formats among them reading with the types given, or every type. */
const run = (
  source: Format.Source,
  formats: ReadonlyArray<Format.Format<Types.Types>>,
  options: Readonly<{ otherwise?: Format.Format; limits?: Limits.Limits; types?: Layer.Layer<Types.Types> }> = {}
) =>
  Format.read(source).pipe(
    (effect) => (options.limits === undefined ? effect : Effect.provideService(effect, Limits.Current, options.limits)),
    Effect.provide(Format.Formats.layer(formats, { otherwise: options.otherwise }).pipe(Layer.provide(options.types ?? Types.layerAll)))
  )
const codes = (found: Format.Found) => found.problems.map((problem) => problem.code)
const sizes = (found: Format.Found) => found.entries.map((entry) => (entry.model as { nodes: ReadonlyArray<unknown> }).nodes.length)

/** A module's code, its comments left out. */
const codeOf = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "")

describe("the core's read", () => {
  it("imports no format and names none", () => {
    expect(codeOf("../../src/draw/Format.ts")).not.toMatch(/mermaid|markdown|json|yaml|toml/i)
  })

  it.effect("reads a format it has never heard of by the name a source gives it, its file's extension, or its text", () =>
    Effect.gen(function*() {
      for (const source of [{ text: "a -> b\nb -> c", format: "edges" }, { text: "a -> b\nb -> c", name: "ring.edges" }, { text: "a -> b\nb -> c" }]) {
        const [entry] = (yield* run(source, [edges])).entries
        expect(entry?.type.name).toBe("flowchart")
        expect(sizes(yield* run(source, [edges]))).toEqual([3])
        expect(Problem.errors(entry!.type.check(entry!.model))).toEqual([])
      }
    })
  )

  it.effect("takes the name a source gives over its file's extension, the extension over the text, and the first format that recognizes it", () =>
    Effect.gen(function*() {
      const saying = (code: string): Format.Format["read"] => () => Effect.succeed({ entries: [], problems: [{ code, severity: "error", path: "", what: "", why: "", fix: "" }] })
      const other: Format.Format = { name: "other", extensions: ["other"], recognizes: () => false, read: saying("other") }
      const twin: Format.Format = { ...edges, name: "twin", extensions: [], read: saying("twin") }
      expect(codes(yield* run({ text: "a -> b", name: "x.edges", format: "other" }, [edges, other]))).toEqual(["other"])
      expect(codes(yield* run({ text: "a -> b", name: "x.other" }, [edges, other]))).toEqual(["other"])
      expect(codes(yield* run({ text: "a -> b" }, [other, edges]))).toEqual([])
      expect(codes(yield* run({ text: "a -> b" }, [twin, edges]))).toEqual(["twin"])
      expect(codes(yield* run({ text: "a -> b" }, [edges, twin]))).toEqual([])
    })
  )

  it.effect("says what it can't read in words made from the formats it reads", () =>
    Effect.gen(function*() {
      const [named] = (yield* run({ text: "a -> b", format: "dot" }, [edges, stack])).problems
      expect([named?.code, named?.what, named?.fix]).toEqual(["unknown-format", 'No format called "dot" is read here', "Name its format: edges, stack"])
      const [file] = (yield* run({ text: "hello", name: "notes.txt" }, [edges, stack])).problems
      expect([file?.what, file?.fix]).toEqual([
        "No format read here recognizes the text, and its name's extension names none",
        "Name its format, edges, stack, or give it one of their extensions: .edges, .stack"
      ])
    })
  )

  it.effect("names the format nearest the one named, where one is near, as the server's `unknown-type` names the nearest type", () =>
    Effect.gen(function*() {
      const [named] = (yield* run({ text: "a -> b", format: "edge" }, [edges, stack])).problems
      expect([named?.code, named?.what, named?.fix]).toEqual(["unknown-format", 'No format called "edge" is read here', 'Name "edges"'])
    })
  )

  it.effect("reads a text no format recognizes in the caller's default, where it has one", () =>
    Effect.gen(function*() {
      expect(codes(yield* run({ text: "hello" }, [edges]))).toEqual(["unknown-format"])
      expect(codes(yield* run({ text: "hello" }, [edges], { otherwise: deep }))).toEqual(["too-deep"])
    })
  )

  it.effect("passes a format the words beside its text, and the format passes on those it doesn't read", () =>
    Effect.gen(function*() {
      const found = yield* run({ text: "edges drag\na -> b\n==\nedges\nc -> d", format: "stack" }, [edges, stack])
      expect(found.entries.map((entry) => [entry.key, entry.words])).toEqual([["1", ["drag"]], ["2", []]])
    })
  )
})

describe("the limits hold in every format, because read applies them", () => {
  const chain = Array.from({ length: 2100 }, (_, index) => `n${index} -> n${index + 1}`).join("\n")
  /** Past the 50,000 characters a text may have, and within the most nodes. */
  const long = Array.from({ length: 1900 }, (_, index) => `a_node_with_a_long_name_${index} -> b`).join("\n")

  it.effect("refuses a model past the most nodes, in a format the library has never heard of", () =>
    Effect.gen(function*() {
      expect(codes(yield* run({ text: chain }, [edges], { limits: { source: 1_000_000 } }))).toEqual(["too-many-nodes"])
      expect(sizes(yield* run({ text: chain }, [edges], { limits: { source: 1_000_000, nodes: 3000 } }))).toEqual([2101])
    })
  )

  it.effect("refuses a text past the most characters before any format reads it", () =>
    Effect.gen(function*() {
      expect(long.length).toBeGreaterThan(50_000)
      expect(codes(yield* run({ text: long }, [edges]))).toEqual(["too-long"])
      expect(sizes(yield* run({ text: long }, [edges], { limits: { source: 100_000 } }))).toEqual([1901])
    })
  )

  it.effect("takes a caller's own limits through one reference", () =>
    Effect.gen(function*() {
      expect(codes(yield* run({ text: "a -> b\nb -> c" }, [edges], { limits: { nodes: 2 } }))).toEqual(["too-many-nodes"])
    })
  )

  it.effect("reports a stack run out by deep nesting as a problem, not a crash", () =>
    Effect.gen(function*() {
      expect(codes(yield* run({ text: "x", format: "deep" }, [deep]))).toEqual(["too-deep"])
    })
  )

  it.effect("caps each part of a text that holds others, not the whole, and holds each part's models to the limits", () =>
    Effect.gen(function*() {
      const small = "edges\na -> b"
      const notes = Array.from({ length: 1200 }, () => "notes\nprose that is no diagram, in a part no format reads")
      const document = [small, ...notes, small].join("\n==\n")
      expect(document.length).toBeGreaterThan(50_000)
      expect((yield* run({ text: document, format: "stack" }, [edges, stack])).entries.map((entry) => entry.key)).toEqual(["1", "1202"])
      expect(codes(yield* run({ text: `edges\n${long}`, format: "stack" }, [edges, stack]))).toEqual(["too-long"])
      expect(codes(yield* run({ text: `edges\na -> b\nb -> c`, format: "stack" }, [edges, stack], { limits: { nodes: 2 } }))).toEqual(["too-many-nodes"])
    })
  )
})

// ---------------------------------------------------------------- the library's formats

const KINDS = {
  pie: 'pie\n "Dogs" : 386\n "Cats" : 85\n "Rats" : 15',
  kanban: "kanban\n todo[Todo]\n  a[Write]\n  b[Test]\n done[Done]\n  c[Ship]",
  quadrantChart: "quadrantChart\n x-axis Low --> High\n y-axis Low --> High\n A: [0.3, 0.6]\n B: [0.45, 0.23]\n C: [0.7, 0.8]",
  sequence: "sequenceDiagram\n Mailer->>USPS: manifest\n USPS->>Mailer: receipt\n Mailer->>USPS: correction",
  mindmap: "mindmap\n root((Postage))\n  Stamps\n   Forever\n  Meters\n  Permits",
  flowchart: "flowchart LR\n a[Ask] --> b[Check]\n b --> c[Done]"
} as const

const DATA = [Json, Json5, Yaml, Toml] as const
/** Every format, as the command line reads them, the data formats reading with the types `run` provides. */
const EVERY: ReadonlyArray<Format.Format<Types.Types>> = [Markdown, all, ...DATA]

/** A Mermaid text's model, as the grammar of the type named reads it: that kind's text in KINDS, or the text given. */
const modelOf = (name: string, text: string = KINDS[name as keyof typeof KINDS]) => Result.getOrThrow(grammarOf(name).decode(text))
/** A model written in each data language, through its type's Schema, as each language's reader of that type writes it. */
const asData = (name: string, model: unknown) => {
  const as = (data: (typeof DATA)[number]) => encoded(data.reader(name, typeOf(name).Model), model)
  return { json: as(Json), json5: as(Json5), yaml: as(Yaml), toml: as(Toml) }
}
const summary = (found: Format.Found) => ({ entries: found.entries.map((entry) => [entry.type.name, entry.model]), codes: codes(found) })

describe("each of the library's formats reads through the core's read", () => {
  for (const [name, text] of Object.entries(KINDS)) {
    it.effect(`Mermaid's ${name}, named by its first line, as its kind's grammar reads it`, () =>
      Effect.gen(function*() {
        expect(summary(yield* run({ text }, EVERY))).toEqual({ entries: [[name, modelOf(name)]], codes: [] })
      })
    )
  }

  for (const name of Object.keys(KINDS)) {
    it.effect(`the ${name} as JSON, JSON5, YAML and TOML, with its type named and with it guessed`, () =>
      Effect.gen(function*() {
        const model = modelOf(name)
        const written = asData(name, model)
        for (const data of DATA) {
          expect(summary(yield* run({ text: written[data.name], format: data.name, type: name }, EVERY)), data.name).toEqual({ entries: [[name, model]], codes: [] })
          expect(summary(yield* run({ text: written[data.name], format: data.name }, EVERY)), data.name).toEqual({ entries: [[name, model]], codes: [] })
        }
      })
    )
  }

  it.effect("takes a file's format from its extension", () =>
    Effect.gen(function*() {
      const { yaml } = asData("pie", modelOf("pie"))
      expect(summary(yield* run({ text: yaml, name: "pets.yml" }, EVERY)).entries).toEqual([["pie", modelOf("pie")]])
      expect(summary(yield* run({ text: KINDS.sequence, name: "mail.mmd" }, EVERY)).entries).toEqual([["sequence", modelOf("sequence")]])
    })
  )

  it.effect("gives each entry the reader that can write it back, and where a data text writes each part of its model", () =>
    Effect.gen(function*() {
      const [mermaid] = (yield* run({ text: KINDS.flowchart }, EVERY)).entries
      expect(mermaid?.reader).toBe(grammarOf("flowchart"))
      const yaml = "title: Links\nnodes:\n  - id: a\n    label: A\n  - id: b\n    label: B\nedges: []\n"
      const [data] = (yield* run({ text: yaml, format: "yaml", type: "flowchart" }, EVERY)).entries
      expect(data?.reader?.format).toBe("yaml")
      expect(data?.locate?.(["nodes", 1, "label"])).toEqual({ line: 6, column: 5, source: "    label: B" })
    })
  )

  it.effect("reads only the kinds of Mermaid a page gives, and says so of the others in one wording", () =>
    Effect.gen(function*() {
      const pieOnly = [of(grammarOf("pie"))]
      expect(codes(yield* run({ text: KINDS.pie }, pieOnly))).toEqual([])
      const [missing] = (yield* run({ text: KINDS.sequence }, pieOnly)).problems
      expect([missing?.code, missing?.severity, missing?.what]).toEqual(["no-reader", "error", "This page reads no Mermaid sequence"])
    })
  )

  it.effect("stops reading Mermaid at the most edges, since its syntax multiplies them", () =>
    Effect.gen(function*() {
      const side = (letter: string) => Array.from({ length: 80 }, (_, index) => `${letter}${index}`).join(" & ")
      expect(codes(yield* run({ text: `flowchart LR\n  ${side("a")} --> ${side("b")}` }, EVERY))).toEqual(["too-many-edges"])
    })
  )

  it.effect("stops each grammar whose syntax multiplies edges at the caller's limit, which is the only one, with the limits' why and fix", () =>
    Effect.gen(function*() {
      const side = (letter: string) => Array.from({ length: 80 }, (_, index) => `${letter}${index}`).join(" & ")
      const limit = Limits.tooManyEdges(Limits.DEFAULT.edges)
      for (const kind of ["flowchart LR", "agentflow-beta", "swimlane-beta"]) {
        // 80 nodes joined to 80: 6,400 edges, past the default of 5,000.
        const text = `${kind}\n  ${side("a")} --> ${side("b")}`
        const [past] = (yield* run({ text }, EVERY)).problems
        expect([past?.code, past?.severity, past?.why, past?.fix], kind).toEqual([limit.code, limit.severity, limit.why, limit.fix])
        // A caller's own limit reaches the grammar, which keeps none of its own: 6,400 edges read at a limit of 6,400, and not at 6,399.
        const exact = yield* run({ text }, EVERY, { limits: { edges: 6_400 } })
        expect([exact.entries.length, exact.problems], kind).toEqual([1, []])
        expect(codes(yield* run({ text }, EVERY, { limits: { edges: 6_399 } })), kind).toEqual(["too-many-edges"])
      }
    })
  )
})

describe("Markdown holds any format, each block by its info string", () => {
  const pets = modelOf("pie")
  const text = [
    "# Notes",
    "",
    "```bash",
    "effect-diagram check notes.md",
    "```",
    "",
    "```mermaid",
    KINDS.pie,
    "```",
    "",
    "The same pie, written as data, which the page may drag:",
    "",
    "```yaml pie drag",
    asData("pie", pets).yaml.trimEnd(),
    "```",
    "",
    "Samples that aren't diagrams:",
    "",
    "```json",
    '{ "just": "an example" }',
    "```",
    "",
    '```json title="pets.json"',
    '{ "slices": [] }',
    "```"
  ].join("\n")

  it.effect("reads the mermaid block and the yaml block its info string types, each from its line in the file, and leaves the samples alone", () =>
    Effect.gen(function*() {
      const found = yield* run({ text, name: "notes.md" }, EVERY)
      expect(found.problems).toEqual([])
      // Each entry starts on the line after its block's fence.
      const after = (fence: string) => text.split("\n").indexOf(fence) + 2
      expect(found.entries.map((entry) => [entry.type.name, entry.line, entry.key])).toEqual([["pie", after("```mermaid"), "1"], ["pie", after("```yaml pie drag"), "2"]])
      expect(found.entries[1]?.model).toEqual(found.entries[0]?.model)
    })
  )

  it.effect("passes on the words of a block's info string that its format doesn't read", () =>
    Effect.gen(function*() {
      const found = yield* run({ text: `${text}\n\n\`\`\`mermaid drag\n${KINDS.flowchart}\n\`\`\`\n`, name: "notes.md" }, EVERY)
      expect(found.entries.map((entry) => entry.words)).toEqual([[], ["drag"], ["drag"]])
    })
  )

  it.effect("puts a problem in a block at its line in the file, and a data block's parts too", () =>
    Effect.gen(function*() {
      const broken = "# Pets\n\nSome prose.\n\n```mermaid\npie\n \"Dogs\" 386\n```\n"
      expect((yield* run({ text: broken, name: "notes.md" }, EVERY)).problems.map((problem) => problem.at?.line)).toEqual([7])
      const yaml = "# Links\n\n```yaml flowchart\ntitle: Links\nnodes:\n  - id: a\n    label: A\nedges: []\n```\n"
      const [entry] = (yield* run({ text: yaml, name: "links.md" }, EVERY)).entries
      expect(entry?.locate?.(["nodes", 0, "label"])?.line).toBe(7)
      // A block's reader would write the block alone, so a diagram in a larger text has none.
      expect(entry?.reader).toBeUndefined()
    })
  )
})

describe("the limits hold in Mermaid and the data formats", () => {
  const big = `flowchart LR\n${Array.from({ length: 2100 }, (_, index) => `  n${index}`).join("\n")}`
  const json = asData("flowchart", modelOf("flowchart", big)).json

  it.effect("refuses 2,100 nodes in Mermaid and in JSON", () =>
    Effect.gen(function*() {
      // The JSON runs past the 50,000 characters a text may have, so that cap is raised to reach the most nodes.
      const roomy = { source: 1_000_000 }
      expect(codes(yield* run({ text: big }, EVERY, { limits: roomy }))).toEqual(["too-many-nodes"])
      expect(codes(yield* run({ text: json, type: "flowchart" }, EVERY, { limits: roomy }))).toEqual(["too-many-nodes"])
    })
  )

  it.effect("refuses the JSON sooner with the defaults, for its length", () =>
    Effect.gen(function*() {
      expect(json.length).toBeGreaterThan(50_000)
      expect(codes(yield* run({ text: json, type: "flowchart" }, EVERY))).toEqual(["too-long"])
    })
  )
})

/** What a format from outside reads with, as a data format reads with a table of types: here, how it labels a node. */
class Labels extends Context.Service<Labels, (id: string) => string>()("test/read/Labels") {}

/** One node a line, each labelled by the caller's `Labels`. */
const labelled: Format.Format<Labels> = {
  name: "labelled",
  extensions: ["labelled"],
  recognizes: () => false,
  read: (text) =>
    Effect.gen(function*() {
      const label = yield* Labels
      const nodes = text.split("\n").filter((id) => id !== "").map((id) => ({ id, label: label(id) }))
      return { entries: [{ type: Flowchart.type, model: { title: "", nodes, edges: [] }, line: 1 }], problems: [] }
    })
}

describe("a caller picks its formats and types through R", () => {
  it.effect("reads a format with what its caller provides where the formats' layer is built, as any service", () =>
    Effect.gen(function*() {
      const labels = (label: (id: string) => string) =>
        Format.read({ text: "a\nb", name: "two.labelled" }).pipe(
          Effect.provide(Format.Formats.layer([edges, labelled]).pipe(Layer.provide(Layer.succeed(Labels)(label)))),
          Effect.map((found) => found.entries.flatMap((entry) => (entry.model as Flowchart.Model).nodes.map((node) => node.label)))
        )
      expect(yield* labels((id) => id.toUpperCase())).toEqual(["A", "B"])
      expect(yield* labels((id) => `${id}!`)).toEqual(["a!", "b!"])
      // The layer needs what its formats read with, and a layer of formats that read with nothing needs nothing.
      expectTypeOf(Format.Formats.layer([edges, labelled])).toEqualTypeOf<Layer.Layer<Format.Formats, never, Labels>>()
      expectTypeOf(Format.Formats.layer([edges])).toEqualTypeOf<Layer.Layer<Format.Formats>>()
    })
  )

  it.effect("a page that provides only JSON reads no Mermaid", () =>
    Effect.gen(function*() {
      const onlyJson = [Json]
      expect(codes(yield* run({ text: KINDS.pie }, onlyJson))).toEqual(["unknown-format"])
      expect(codes(yield* run({ text: KINDS.pie, format: "mermaid" }, onlyJson))).toEqual(["unknown-format"])
    })
  )

  it.effect("a page that reads one type takes JSON as that type without a name", () =>
    Effect.gen(function*() {
      const { json } = asData("pie", modelOf("pie"))
      expect((yield* run({ text: json }, [Json], { types: Types.layer(Types.Pie) })).entries.map((entry) => entry.type.name)).toEqual(["pie"])
    })
  )

  it.effect("reads data as the types its caller provides, and names only those", () =>
    Effect.gen(function*() {
      const two = Types.layer(Types.Pie, Types.Sequence)
      const flowchart = yield* run({ text: asData("flowchart", modelOf("flowchart")).json, type: "flowchart" }, [Json], { types: two })
      expect(flowchart.problems.map((problem) => [problem.code, problem.what, problem.fix])).toEqual([["unknown-type", 'No type of diagram called "flowchart" is read here', "Name one of pie, sequence"]])
      // The pie is guessed among the two types provided, where with every type it is guessed among 33.
      expect((yield* run({ text: asData("pie", modelOf("pie")).json }, [Json], { types: two })).entries.map((entry) => entry.type.name)).toEqual(["pie"])
      // A fence's word that names no type provided leaves the block a sample, as any other word does.
      const fenced = `\`\`\`yaml flowchart\n${asData("flowchart", modelOf("flowchart")).yaml}\`\`\`\n`
      expect(summary(yield* run({ text: fenced, format: "markdown" }, [Markdown, Yaml], { types: two }))).toEqual({ entries: [], codes: [] })
      expect(summary(yield* run({ text: fenced, format: "markdown" }, [Markdown, Yaml])).entries.map(([name]) => name)).toEqual(["flowchart"])
    })
  )
})

describe("render: one diagram read, checked and drawn", () => {
  const draw = (source: Format.Source, options: Format.RenderOptions = {}, limits: Limits.Limits = {}) =>
    Effect.result(Format.render(source, options).pipe(Effect.provideService(Limits.Current, limits), Effect.provide(Format.Formats.layer(EVERY).pipe(Layer.provide(Types.layerAll)))))
  const failures = (result: Result.Result<Format.Rendered, Problem.InvalidDiagram | Format.LoadError>) =>
    (Result.isFailure(result) && result.failure._tag === "InvalidDiagram" ? result.failure.problems.map((problem) => problem.code) : [])

  it.effect("draws the diagram of a text that holds one, and the one an index names of a text that holds several", () =>
    Effect.gen(function*() {
      const one = yield* draw({ text: KINDS.pie })
      expect(Result.isSuccess(one) && one.success.svg.startsWith("<svg")).toBe(true)
      const notes = `\`\`\`mermaid\n${KINDS.pie}\n\`\`\`\n\n\`\`\`mermaid\n${KINDS.flowchart}\n\`\`\`\n`
      const second = yield* draw({ text: notes }, { index: 1 })
      expect(Result.isSuccess(second) && second.success.type.name).toBe("flowchart")
      expect(failures(yield* draw({ text: notes }, { index: 2 }))).toEqual(["no-diagram"])
    })
  )

  it.effect("refuses a diagram its type's check finds an error in, with those errors, and passes on its warnings", () =>
    Effect.gen(function*() {
      expect(failures(yield* draw({ text: '{"title":"x","nodes":[{"id":"a","label":"A"}],"edges":[{"from":"a","to":"b"}]}', format: "json", type: "flowchart" }))).toEqual(["missing-node"])
      const orphan = yield* draw({ text: "flowchart LR\n  a --> b\n  c" })
      expect(Result.isSuccess(orphan) && orphan.success.warnings.map((problem) => problem.code).length).toBeGreaterThan(0)
    })
  )

  it.effect("holds the drawing to the most marks and the longest SVG", () =>
    Effect.gen(function*() {
      expect(failures(yield* draw({ text: KINDS.flowchart }, {}, { marks: 1 }))).toEqual(["too-many-marks"])
      expect(failures(yield* draw({ text: KINDS.flowchart }, {}, { output: 1 }))).toEqual(["too-large"])
    })
  )
})

// The facts A of REDESIGN.md at f57f40e5a, which spike/facts.test.ts held as they were until step 4, turned round: the front door was
// built twice and its copies drifted, and only `render` kept to the limits.
layer(Handlers)("every caller reads through it, so one text gets one answer", (it) => {
  const big = `flowchart LR\n${Array.from({ length: 2100 }, (_, index) => `  n${index}`).join("\n")}`

  it.effect("refuses 2,100 nodes in render, the command line and the MCP server alike, where once only render did", () =>
    Effect.gen(function*() {
      const drawn = renderMermaid(big)
      expect(Result.isFailure(drawn) ? drawn.failure.problems.map((problem) => problem.code) : []).toEqual(["too-many-nodes"])
      // The command line reads a file through the core's read, with the formats and types its handlers read with.
      expect((yield* Format.read({ text: big, name: "big.mmd" }).pipe(Effect.provide(Commands.Handlers, { local: true }))).problems.map((problem) => problem.code)).toEqual(["too-many-nodes"])
      const checked = yield* Effect.flatMap(RpcTest.makeClient(Diagrams, { flatten: true }), (ask) => ask("check", { text: big }))
      expect(checked.problems.map((problem) => problem.code)).toEqual(["too-many-nodes"])
    }))

  it.effect("says what it can't read one way in render and in read, where render's was an error and the command line's a warning", () =>
    Effect.gen(function*() {
      const pieOnly = of(grammarOf("pie"))
      const drawn = yield* Effect.result(Format.render({ text: KINDS.sequence, format: "mermaid" }).pipe(Effect.provideService(Limits.Current, {}), Effect.provide(Format.Formats.layer([pieOnly]))))
      const found = yield* run({ text: KINDS.sequence }, [pieOnly])
      expect(Result.isFailure(drawn) && drawn.failure._tag === "InvalidDiagram" ? drawn.failure.problems : []).toEqual(found.problems)
      expect(found.problems.map((problem) => [problem.code, problem.severity])).toEqual([["no-reader", "error"]])
    })
  )
})
