// The MCP server: each tool one of the contract's requests, answered by the contract's handlers.
// Exercised in-process through `McpTest.makeClient` (real JSON-RPC encoding, protocol handshake, and McpServer
// routing with no subprocess spawn) plus a single CLI smoke check for `--fonts` startup refusals.
import { BunFileSystem, BunPath } from "@effect/platform-bun"
import { describe, expect, it, layer, vi } from "@effect/vitest"
import { Context, Effect, FileSystem, Layer } from "effect"
import { McpProtocol, type McpSchema, McpTest } from "effect/ai"
import { RpcTest } from "effect/rpc"
import { Format } from "effect-diagram"
import * as Commands from "effect-diagram/cli"
import { Json } from "effect-diagram/formats"
import { Diagrams, Handlers, HandlersWithoutDependencies, Image, INSTRUCTIONS, layerTools, Png, Served, Summary, Title } from "effect-diagram/cli/mcp"
import { all as mermaid } from "effect-diagram/mermaid"
import { type FontFile, Fonts, layer as pngLayer } from "effect-diagram/png"
import * as Types from "effect-diagram/types"
import { Flowchart } from "effect-diagram/types"
import { MCP_MAIN, PACKAGE, Platform, runCli, spawnCommand } from "./cliRunner.ts"
import { NAMES } from "../reading.ts"

const flow = "flowchart LR\n  a[Start] --> b{Ready?}\n  b -->|yes| c[Ship]\n  b -->|no| a"

/** A flowchart that walks in two steps, as JSON: a first, then b and c. */
const walk = JSON.stringify({
  title: "A walk",
  nodes: [{ id: "a", label: "A" }, { id: "b", label: "B" }, { id: "c", label: "C" }],
  edges: [{ from: "a", to: "b" }, { from: "b", to: "c" }],
  steps: [{ nodes: ["a"], note: "A starts it." }, { nodes: ["b", "c"], note: "B hands it to C." }]
})

/** The contract's client, answered in-process by the handlers its layer provides, as each tool asks it. */
const client = RpcTest.makeClient(Diagrams, { flatten: true })

type Ask = Effect.Success<typeof client>

/** The client's answer to a question, asked of the handlers the test's layer provides. */
const asked = <A>(question: (ask: Ask) => Effect.Effect<A>) => Effect.flatMap(client, question)

/** Each mark's opacity, by its id: 1 where it shows whole. */
const opacities = (marks: ReadonlyArray<Readonly<{ id: string; opacity?: number }>> | undefined): Readonly<Record<string, number>> =>
  Object.fromEntries((marks ?? []).map((mark) => [mark.id, mark.opacity ?? 1]))

const noPng = Layer.succeed(Png, { png: () => Effect.die("no PNG writer here") })
const fullPng = pngLayer.pipe(Layer.provide(Layer.mergeAll(BunFileSystem.layer, BunPath.layer)))

/** In-memory MCP client wired to `layerTools` over `McpTest.makeClient`. */
const mcpClient = (png: Layer.Layer<Png> = noPng, faces?: ReadonlyArray<FontFile.Face>) => {
  const withFont = faces === undefined
    ? layerTools.pipe(Layer.provide(png))
    : layerTools.pipe(Layer.provide(png), Layer.provide(Fonts.fromFiles(faces)), Layer.provide(BunFileSystem.layer))
  return McpTest.makeClient(withFont, {
    name: "effect-diagram",
    version: "0.1.0",
    instructions: INSTRUCTIONS,
    protocols: [McpProtocol.v2025_11_25]
  })
}

const textOf = (result: McpSchema.CallToolResult): string | undefined =>
  result.content.find((part) => part.type === "text")?.text

const imageOf = (result: McpSchema.CallToolResult): McpSchema.ImageContent | undefined =>
  result.content.find((part) => part.type === "image")

const isPng = (bytes: Uint8Array | undefined): boolean =>
  bytes !== undefined && bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47

layer(Handlers.pipe(Layer.provideMerge(Served)))("the MCP server's answers", (it) => {
  it.effect("names the types it draws and the formats it reads, and no format for each type, since each type reads in every one", () =>
    Effect.gen(function*() {
      const ask = yield* client
      expect(yield* ask("types", {})).toEqual({ types: NAMES, formats: ["markdown", "mermaid", "json", "json5", "yaml", "toml"] })
    }))

  it.effect("tells Markdown, JSON and Mermaid apart when no one says which", () =>
    Effect.gen(function*() {
      const readIn = (text: string) => Effect.map(Format.read({ text }), (found) => found.entries.map((entry) => entry.reader?.format ?? `block ${entry.key}`))
      expect(yield* readIn("Notes\n\n```mermaid\nflowchart LR\n  a --> b\n```\n")).toEqual(["block 1"])
      expect(yield* readIn('  {"title": "x", "nodes": [{"id": "a", "label": "A"}], "edges": []}')).toEqual(["json"])
      expect(yield* readIn(flow)).toEqual(["mermaid"])
      const ask = yield* client
      expect((yield* ask("check", { text: "flowchrt LR\n  a --> b" })).problems.map((problem) => problem.code)).toEqual(["unknown-type"])
    }))

  it.effect("checks a diagram, and points a problem it can't read at its line and column", () =>
    Effect.gen(function*() {
      const ask = yield* client
      expect(yield* ask("check", { text: flow })).toEqual({ type: "flowchart", problems: [], report: "Nothing is wrong with the diagram." })
      const broken = yield* ask("check", { text: "flowchart LR\n  a[Start] --> b\n  b --> [c" })
      expect(broken.problems[0]?.at).toMatchObject({ line: 3, column: 9 })
      expect(broken.report).toContain("line 3")
    }))

  it.effect("caps a text's length by the limits every read keeps, as a problem, where the tool's Schema once refused one past 200,000", () =>
    Effect.gen(function*() {
      const ask = yield* client
      const long = `flowchart LR\n${"  a --> b\n".repeat(25_000)}`
      expect(long.length).toBeGreaterThan(200_000)
      expect((yield* ask("check", { text: long })).problems.map((problem) => problem.code)).toEqual(["too-long"])
    }))

  it.effect("draws a diagram as an SVG with its colours written in", () =>
    Effect.gen(function*() {
      const ask = yield* client
      const drawn = yield* ask("draw", { text: flow })
      expect(drawn.svg).toMatch(/^<svg /)
      expect(drawn.svg).not.toContain("var(--")
      expect(drawn.width).toBeGreaterThan(0)
    }))

  it.effect("draws nothing for a diagram with an error", () =>
    Effect.gen(function*() {
      const ask = yield* client
      const drawn = yield* ask("draw", { text: '{"title":"x","nodes":[{"id":"a","label":"A"}],"edges":[{"from":"a","to":"b"}]}', type: "flowchart" })
      expect(drawn.svg).toBeUndefined()
      expect(drawn.problems.map((problem) => problem.code)).toContain("missing-node")
    }))

  it.effect("draws a diagram whose box is too small to press, and warns of it once", () =>
    Effect.gen(function*() {
      const ask = yield* client
      const small = '{"title":"x","layout":{"type":"flow","sizes":{"b":{"width":20,"height":20}}},"nodes":[{"id":"a","label":"A"},{"id":"b","label":"B"}],"edges":[{"from":"a","to":"b"}]}'
      const drawn = yield* ask("draw", { text: small, type: "flowchart" })
      expect(drawn.problems.map((problem) => `${problem.severity} ${problem.code} ${problem.path}`)).toEqual(["warning target-size nodes[1]"])
      expect(drawn.svg).toMatch(/^<svg /)
    }))

  it.effect("draws a flowchart with a loop, which it refused, with nothing to warn of", () =>
    Effect.gen(function*() {
      const ask = yield* client
      const loop = "flowchart TD\n  A --> B\n  B -->|again| B\n"
      const drawn = yield* ask("draw", { text: loop })
      expect(drawn.problems).toEqual([])
      expect(drawn.svg).toMatch(/^<svg /)
      expect((yield* ask("marks", { text: loop })).marks?.filter((mark) => mark.id.startsWith("edge:B>B")).map((mark) => mark.role)).toEqual(["line", "arrow", "label"])
    }))

  it.effect("gives a diagram's marks as data: each one's id, role, box and words", () =>
    Effect.gen(function*() {
      const ask = yield* client
      const listed = yield* ask("marks", { text: flow })
      expect(listed.type).toBe("flowchart")
      expect(listed.marks?.find((mark) => mark.id === "node:a:label")?.words).toBe("Start")
      const drawn = yield* ask("draw", { text: flow })
      const svg = drawn.svg ?? ""
      expect(listed.marks?.map((mark) => mark.id)).toEqual([...svg.matchAll(/data-mark="ed-([^"]+)"/g)].map((match) => (match[1] ?? "").replaceAll("&gt;", ">")))
      expect([listed.title, listed.width, listed.height]).toEqual([/<title [^>]*>([^<]*)<\/title>/.exec(svg)?.[1], drawn.width, drawn.height])
    }))

  it.effect("gives no marks for a diagram with an error", () =>
    Effect.gen(function*() {
      const ask = yield* client
      const listed = yield* ask("marks", { text: '{"title":"x","nodes":[{"id":"a","label":"A"}],"edges":[{"from":"a","to":"b"}]}', type: "flowchart" })
      expect(listed.marks).toBeUndefined()
      expect(listed.problems.map((problem) => problem.code)).toContain("missing-node")
    }))

  it.effect("draws, looks at and lists a diagram at a step, faded as a reader's board fades it, where the tools once drew it whole", () =>
    Effect.gen(function*() {
      const ask = yield* client
      const first = opacities((yield* ask("marks", { text: walk, type: "flowchart", step: 1 })).marks)
      expect(first["node:a"]).toBe(1)
      expect(first["node:b"]).toBeLessThan(1)
      const second = opacities((yield* ask("marks", { text: walk, type: "flowchart", step: 2 })).marks)
      expect([second["node:b"], second["node:c"]]).toEqual([1, 1])
      expect(second["node:a"]).toBeLessThan(1)
      const drawn = yield* ask("draw", { text: walk, type: "flowchart", step: 2 })
      expect(drawn.svg).not.toBe((yield* ask("draw", { text: walk, type: "flowchart" })).svg)
      expect((yield* ask("look", { text: walk, type: "flowchart", step: 2 })).svg).toBe(drawn.svg)
    }))

  it.effect("pins a mark of any type, and fades what has no tie to it", () =>
    Effect.gen(function*() {
      const ask = yield* client
      const pinned = opacities((yield* ask("marks", { text: 'pie title Pets\n  "Dogs" : 386\n  "Cats" : 85\n', pin: "slice:Dogs" })).marks)
      expect(pinned["slice:Dogs"]).toBe(1)
      expect(pinned["slice:Cats"]).toBeLessThan(1)
    }))

  it.effect.each([
    ["a step the diagram doesn't have", { text: walk, type: "flowchart", step: 3 }, ["no-step", "The diagram has 2 steps, and none is step 3", "Give a step the diagram has, counted from 1, or leave it out"]],
    ["a step of a type that has none", { text: 'pie\n  "A" : 1\n', step: 1 }, ["no-step", "The diagram has no steps, and none is step 1", "Leave the step out"]],
    ["a pin no mark has", { text: flow, pin: "node:aa" }, ["no-mark", 'No mark has the id "node:aa"', 'Pin "node:a"']],
    ["a pin as near three marks as one", { text: flow, pin: "node:z" }, ["no-mark", 'No mark has the id "node:z"', "Pin a mark by the id the drawing gives it"]]
  ] as const)("draws nothing for %s, and says why", ([, source, [code, what, fix]]) =>
    Effect.gen(function*() {
      const ask = yield* client
      const drawn = yield* ask("draw", source)
      expect(drawn.svg).toBeUndefined()
      expect(drawn.problems.map((problem) => [problem.code, problem.what, problem.fix])).toEqual([[code, what, fix]])
      expect((yield* ask("marks", source)).marks).toBeUndefined()
    }))

  it.effect("draws a contact sheet: a row at each room, and in each the drawing and each step of a flowchart's walk", () =>
    Effect.gen(function*() {
      const ask = yield* client
      const drawn = yield* ask("sheet", { text: "flowchart LR\n  a[Start] --> b[Ship]\n", rooms: [390, 768] })
      expect(drawn.problems).toEqual([])
      expect([...(drawn.svg ?? "").matchAll(/data-mark="ed-cell:\d+"[\s\S]*?<text[^>]*>(?:<tspan[^>]*>)?([^<]*)</g)].map((match) => match[1])).toEqual(["390 wide", "768 wide"])
      expect((yield* ask("sheet", { text: '{"title":"x","nodes":[{"id":"a","label":"A"}],"edges":[{"from":"a","to":"b"}]}', type: "flowchart" })).svg).toBeUndefined()
    }))

  it.effect("draws a sheet of a diagram's forms by room, a cell for each form its type takes, named with its widths", () =>
    Effect.gen(function*() {
      const ask = yield* client
      const drawn = yield* ask("sheet", { text: 'pie title Pets\n  "Dogs" : 386\n  "Cats" : 85\n', forms: true })
      expect(drawn.problems).toEqual([])
      expect([...(drawn.svg ?? "").matchAll(/data-mark="ed-cell:\d+"[\s\S]*?<text[^>]*>(?:<tspan[^>]*>)?([^<]*)</g)].map((match) => match[1])).toEqual(["beside (any width)", "below (where none before it fits)"])
    }))

  it.effect("says what changed from one text to the next, as data, and draws both as one", () =>
    Effect.gen(function*() {
      const ask = yield* client
      const compared = yield* ask("diff", { before: flow, after: flow.replace("[Ship]", "[Ship it]").concat("\n  c --> d[Done]") })
      expect(compared.words).toBe("Came: edge:c>d, node:d.\nChanged: node:c.")
      expect(compared.changes).toEqual({ came: ["edge:c>d", "node:d"], went: [], moved: [], changed: ["node:c"] })
      expect(compared.svg).toMatch(/data-mark="ed-node:d"[^>]*>\s*<rect [^>]*stroke="#59a14f"/)
      expect([compared.before, compared.after, compared.report]).toEqual([[], [], "Nothing is wrong with either diagram."])
    }))

  it.effect("draws no diff while either text has an error, and says which text each problem is in", () =>
    Effect.gen(function*() {
      const ask = yield* client
      const compared = yield* ask("diff", { before: "flowchart LR\n  a -- oops\n", after: flow })
      expect([compared.words, compared.svg]).toEqual([undefined, undefined])
      expect([compared.before.map((problem) => problem.code), compared.after]).toEqual([["syntax"], []])
      expect(compared.report).toContain("error before [syntax]")
    }))

  it.effect("makes a fix that's one obvious change, and writes the text back in its own format", () =>
    Effect.gen(function*() {
      const ask = yield* client
      const fixed = yield* ask("fix", { text: '{"title":"x","nodes":[{"id":"a","label":"A"},{"id":"b","label":"B"}],"edges":[{"from":"a","to":"bb"}]}', type: "flowchart" })
      expect(fixed.made).toBe(1)
      expect(fixed.left).toEqual([])
      expect(JSON.parse(fixed.text ?? "{}").edges).toEqual([{ from: "a", to: "b" }])
    }))

  it.effect("writes Mermaid back as Mermaid that reads", () =>
    Effect.gen(function*() {
      const ask = yield* client
      const fixed = yield* ask("fix", { text: "flowchart LR\n  a[Go] --> b\n" })
      expect(fixed.text).toContain('a["Go"]')
      expect((yield* ask("check", { text: fixed.text ?? "" })).problems).toEqual([])
    }))

  it.effect("writes back an id with a character Mermaid takes in a name, such as a slash", () =>
    Effect.gen(function*() {
      const ask = yield* client
      expect((yield* ask("fix", { text: "flowchart LR\n  step/1[Go] --> Stop\n" })).text).toBe('flowchart LR\n  step/1["Go"]\n  Stop["Stop"]\n  step/1 --> Stop')
    }))

  it.effect("writes back a sequence id with an at sign as its code, since a participant's line reads @ as the start of settings", () =>
    Effect.gen(function*() {
      const ask = yield* client
      expect((yield* ask("fix", { text: "sequenceDiagram\n  bob@home->>Alice: hi\n" })).text).toBe("sequenceDiagram\n  participant bob#64;home\n  participant Alice\n  bob#64;home->>Alice: hi\n")
    }))

  it.effect.each([
    [
      "a flowchart id that ends in accTitle, which Mermaid would read on from to a colon on the next line, so the writer gives no text and says why",
      "flowchart LR\n  1accTitle[Go] --> Stop\n",
      ["not-written", "error", "nodes[0].id", 'Mermaid can\'t name "1accTitle": its grammar doesn\'t read that as one name']
    ],
    [
      "a sequence id with a dash before an x, which an author writes as a code and the writer as itself, where a message reads an arrow, so the text it gives doesn't read back",
      "sequenceDiagram\n  web#45;xml->>Alice: hi\n",
      ["not-written", "error", "", "The diagram can't be written back as mermaid"]
    ]
  ] as const)("gives no text where the writer's own doesn't read, and says why: %s", ([, text, why]) =>
    Effect.gen(function*() {
      const ask = yield* client
      expect((yield* ask("check", { text })).problems).toEqual([])
      const fixed = yield* ask("fix", { text })
      expect(fixed.text).toBeUndefined()
      expect(fixed.left.map((problem) => [problem.code, problem.severity, problem.path, problem.what])).toEqual([why])
    }))

  it.effect("lists the states a part can take, draws them as one sheet, and writes the one picked in the text's own format", () =>
    Effect.gen(function*() {
      const ask = yield* client
      const text = "flowchart LR\n  a[Shipper] --> b[Site]\n  b --> c[(USPS)]\n  a --> d[Bank]\n"
      const listed = yield* ask("choices", { text, part: "edge:a>b" })
      expect(listed.problems).toEqual([])
      expect(listed.choices?.map((choice) => [choice.number, choice.label])).toEqual([[1, "From “Site”"], [2, "To “Shipper”"], [3, "Last"], [4, "From “USPS”"], [5, "To “USPS”"], [6, "From “Bank”"], [7, "To “Bank”"]])
      expect(listed.left).toBe(0)
      expect(listed.slides).toBeUndefined()
      expect(listed.svg).toMatch(/^<svg /)
      expect(listed.text).toBeUndefined()
      const picked = yield* ask("choices", { text, part: "edge:a>b", pick: 6 })
      expect(picked.text).toContain("d --> b")
      expect((yield* ask("check", { text: picked.text ?? "" })).problems).toEqual([])
      expect((yield* ask("choices", { text, part: "edge:a>b", pick: 9 })).problems.map((problem) => [problem.code, problem.what])).toEqual([["no-choice", "edge:a>b has 7 choices, numbered from 1, and none is 9"]])
      expect((yield* ask("choices", { text, part: "node:z" })).problems.map((problem) => problem.code)).toEqual(["no-part"])
    }))

  it.effect("lists the states of a part of any type, and the numbers a part's drag slides by their paths in the model", () =>
    Effect.gen(function*() {
      const ask = yield* client
      const pie = 'pie\n  "A" : 1\n  "B" : 2\n'
      const picked = yield* ask("choices", { text: pie, part: "slice:A", pick: 1 })
      expect(picked.choices?.map((choice) => choice.label)).toEqual(["Last"])
      expect(picked.text).toBe('pie\n    "B" : 2\n    "A" : 1\n')
      expect((yield* ask("choices", { text: pie, part: "node:a" })).problems.map((problem) => [problem.code, problem.fix])).toEqual([["no-part", 'Name one of its 4 parts, such as "slice:A"']])
      const point = yield* ask("choices", { text: "quadrantChart\n  x-axis Low --> High\n  y-axis Low --> High\n  A: [0.3, 0.6]\n  B: [0.7, 0.2]\n", part: "point:A" })
      expect(point.problems).toEqual([])
      expect(point.choices).toEqual([])
      expect(point.slides).toEqual([{ path: "points[0].x", least: 0, most: 1 }, { path: "points[0].y", least: 0, most: 1 }])
    }))

  it.effect("describes the diagram a Markdown text's block holds", () =>
    Effect.gen(function*() {
      const ask = yield* client
      expect((yield* ask("describe", { text: `# Notes\n\n\`\`\`mermaid\n${flow}\n\`\`\`\n` })).markdown).toContain("- Ready? to Ship: yes.")
    }))

  it.effect("says so when the index names no diagram in the text", () =>
    Effect.gen(function*() {
      const ask = yield* client
      expect((yield* ask("describe", { text: flow, index: 3 })).problems[0]?.code).toBe("no-diagram")
    }))

  it.effect("gives a type's JSON Schema, and for a name no type has, the problem with the nearest one", () =>
    Effect.gen(function*() {
      const ask = yield* client
      const given = yield* ask("schema", { type: "flowchart" })
      expect([given.problems, typeof given.schema]).toEqual([[], "object"])
      const typo = yield* ask("schema", { type: "flowchrt" })
      expect([typo.schema, typo.problems.map((problem) => [problem.code, problem.fix])]).toEqual([undefined, [["unknown-type", 'Name "flowchart"']]])
    }))

  it.effect("gives a JSON Schema as strict as the formats' decode, with each part's name and what each id names", () =>
    Effect.gen(function*() {
      const ask = yield* client
      expect((yield* ask("schema", { type: "pie" })).schema).toMatchObject({
        schema: { additionalProperties: false, properties: { slices: { items: { additionalProperties: false, "effect-diagram/part": { name: "slice", key: "label" } } } } }
      })
      const flowchart = JSON.stringify((yield* ask("schema", { type: "flowchart" })).schema)
      expect(flowchart).toMatch(/"effect-diagram\/part":\{"name":"node"\}/)
      expect(flowchart).toMatch(/"description":"The id of the group whose frame the node sits in","effect-diagram\/names":\["groups"\]/)
      expect(JSON.stringify((yield* ask("schema", { type: "quadrantChart" })).schema)).not.toContain("effect-diagram/draggable")
    }))
})

layer(Handlers)("a request read and drawn", (it) => {
  const counted = <A>(question: (ask: Ask) => Effect.Effect<A>) =>
    Effect.acquireUseRelease(
      Effect.sync(() => ({ reads: vi.spyOn(mermaid, "read"), draws: vi.spyOn(Flowchart.type, "draw") })),
      ({ reads, draws }) => Effect.map(asked(question), (answer) => ({ answer, counts: { reads: reads.mock.calls.length, draws: draws.mock.calls.length } })),
      ({ reads, draws }) =>
        Effect.sync(() => {
          reads.mockRestore()
          draws.mockRestore()
        })
    )

  const text = "flowchart LR\n  a --> b\n  b --> c"
  const asking = {
    check: (call: Ask) => Effect.map(call("check", { text }), (answer) => answer.problems),
    draw: (call: Ask) => Effect.map(call("draw", { text }), (answer) => answer.problems),
    look: (call: Ask) => Effect.map(call("look", { text }), (answer) => answer.problems),
    marks: (call: Ask) => Effect.map(call("marks", { text }), (answer) => answer.problems)
  }

  it.effect.each(["check", "draw", "look", "marks"] as const)("reads its text once and draws it once for %s, where draw, look and marks once read it twice and drew it twice", (tag) =>
    Effect.gen(function*() {
      const { answer, counts } = yield* counted(asking[tag])
      expect(answer).toEqual([])
      expect(counts).toEqual({ reads: 1, draws: 1 })
    }))

  it.effect("reads each text of a diff once and draws each once", () =>
    Effect.gen(function*() {
      const { answer, counts } = yield* counted((call) => call("diff", { before: "flowchart LR\n  a --> b", after: text }))
      expect(answer.words).toBe("Came: edge:b>c, node:c.")
      expect(counts).toEqual({ reads: 2, draws: 2 })
    }))
})

describe("the MCP server's layer", () => {
  it.effect("registers every tool before the first request, lists matching titles/schemas, and enforces strict arguments", () =>
    Effect.gen(function*() {
      const mcp = yield* mcpClient()
      const { tools } = yield* mcp.listTools()
      expect(tools.map((tool) => tool.name).sort()).toEqual([...Diagrams.requests.keys()].sort())
      expect(tools.map((tool) => tool.name).sort()).toEqual(["check", "choices", "describe", "diff", "draw", "fix", "look", "marks", "schema", "sheet", "types"])
      for (const tool of tools) {
        const annotations = Diagrams.requests.get(tool.name)?.annotations ?? Context.empty()
        expect([tool.name, tool.title, tool.description, tool.outputSchema === undefined]).toEqual([
          tool.name,
          Context.get(annotations, Title),
          Context.get(annotations, Summary),
          Context.get(annotations, Image)
        ])
        expect([tool.name, tool.annotations]).toEqual([tool.name, { title: tool.title, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }])
        expect((tool.inputSchema as Readonly<{ additionalProperties?: unknown }>).additionalProperties, tool.name).toBe(false)
      }
      const listed = new Map(Commands.command.subcommands.flatMap((group) => group.commands).map((command) => [command.name, command.shortDescription]))
      expect(tools.map((tool) => [tool.name, tool.title])).toEqual(tools.map((tool) => [tool.name, listed.get(tool.name)]))

      // Names every argument a call gets wrong at once.
      const multi = yield* mcp.callTool({ name: "look", arguments: { text: 5, room: "wide" } })
      expect(multi.isError).toBe(true)
      expect((textOf(multi) ?? "").split("\n")).toEqual([
        "error arguments [shape] text: Expected string. The tool's arguments don't match its input schema. Fix: Give each argument as the input schema says",
        "error arguments [shape] room: Expected number | object. The tool's arguments don't match its input schema. Fix: Give each argument as the input schema says"
      ])

      // Refuses unknown keys with nearest-key suggestion.
      const unknown = yield* mcp.callTool({ name: "look", arguments: { text: "flowchart LR\n  a --> b", rooom: 390 } })
      expect(unknown.isError).toBe(true)
      expect(textOf(unknown)).toMatch(/^error arguments \[unknown-key\] rooom: The record has no such key: its keys are .*\. Fix: Change the key to `"room"`$/)
    }))
})

layer(Handlers)("the MCP server tools end-to-end", (it) => {
  it.effect("answers an agent: checks, draws, looks (light/dark PNG), lists marks, draws a sheet and diffs", () =>
    Effect.gen(function*() {
      const mcp = yield* mcpClient(fullPng)
      const check = yield* mcp.callTool({ name: "check", arguments: { text: flow } })
      expect(check.structuredContent).toEqual({ type: "flowchart", problems: [], report: "Nothing is wrong with the diagram." })

      const look = yield* mcp.callTool({ name: "look", arguments: { text: flow } })
      const img = imageOf(look)
      expect([look.isError, img?.mimeType, isPng(img?.data), textOf(look)]).toEqual([false, "image/png", true, "Nothing is wrong with the diagram."])

      const broken = yield* mcp.callTool({ name: "look", arguments: { text: "flowchart LR\n  a -- oops\n" } })
      expect([broken.isError, broken.content.length, textOf(broken)]).toEqual([true, 1, expect.stringContaining("error text [syntax]")])

      const badRoom = yield* mcp.callTool({ name: "look", arguments: { text: flow, room: 5 } })
      expect([badRoom.isError, textOf(badRoom)]).toEqual([true, expect.stringContaining("room")])

      const dark = yield* mcp.callTool({ name: "look", arguments: { text: flow, theme: "dark" } })
      const light = yield* mcp.callTool({ name: "look", arguments: { text: flow, theme: "light" } })
      expect(imageOf(light)?.data).toEqual(img?.data)
      expect(imageOf(dark)?.data).not.toEqual(img?.data)
      expect(isPng(imageOf(dark)?.data)).toBe(true)

      const marks = yield* mcp.callTool({ name: "marks", arguments: { text: flow } })
      expect(marks.structuredContent).toEqual(JSON.parse(JSON.stringify(yield* asked((ask) => ask("marks", { text: flow })))))

      const sheet = yield* mcp.callTool({ name: "sheet", arguments: { text: flow, rooms: [390, 768] } })
      expect(isPng(imageOf(sheet)?.data)).toBe(true)

      const diff = yield* mcp.callTool({ name: "diff", arguments: { before: flow, after: flow.replace("[Ship]", "[Ship it]") } })
      expect([isPng(imageOf(diff)?.data), textOf(diff)]).toEqual([true, "Changed: node:c.\n\nNothing is wrong with either diagram."])

      const badDiff = yield* mcp.callTool({ name: "diff", arguments: { before: "flowchart LR\n  a -- oops\n", after: flow } })
      expect([badDiff.isError, imageOf(badDiff), textOf(badDiff)]).toEqual([true, undefined, expect.stringContaining("error before [syntax]")])
    }))
})

describe("the format names", () => {
  const takenIn = (refusal: string): ReadonlyArray<string> | undefined =>
    /Expected:? ((?:"\w+"(?: \| )?)+)/.exec(refusal)?.[1]?.split(" | ").map((name) => JSON.parse(name))

  it.effect("are the same for the command line's --format and every MCP tool's format: the names of the formats both read", () =>
    Effect.gen(function*() {
      const namesIn = (reads: Layer.Layer<Format.Formats>) => Effect.map(Format.Formats, (installed) => installed.formats.map((format) => format.name)).pipe(Effect.provide(reads))
      const names = yield* namesIn(Served)
      expect(yield* namesIn(Commands.Handlers)).toEqual(names)
      expect(names).toEqual(["markdown", "mermaid", "json", "json5", "yaml", "toml"])

      const cli = yield* runCli("check", "--format", "module", `${PACKAGE}/examples/labelsBank.ts`)
      expect(cli.code).toBe(1)
      expect(takenIn(cli.out)).toEqual(names)

      const mcp = yield* mcpClient()
      const { tools } = yield* mcp.listTools()
      const bad = yield* mcp.callTool({ name: "check", arguments: { text: flow, format: "module" } })
      expect(bad.isError).toBe(true)
      expect(takenIn(textOf(bad) ?? "")).toEqual(names)

      const taking = tools.filter((tool) => (tool.inputSchema as { properties?: Record<string, unknown> }).properties?.["format"] !== undefined)
      expect(taking.map((tool) => tool.name).sort()).toEqual(["check", "choices", "describe", "diff", "draw", "fix", "look", "marks", "sheet"])
      for (const tool of taking) expect((tool.inputSchema as { properties?: Record<string, { enum?: ReadonlyArray<string> }> }).properties?.["format"]?.enum, tool.name).toEqual(names)
    }))
})

layer(Handlers)("a phone's room, over MCP", (it) => {
  it.effect("looks at a flowchart as a page's still board draws it there, on its rail, and draws and lists the same picture", () =>
    Effect.gen(function*() {
      const chain = "flowchart LR\n  a[Write the label] --> b[Weigh the box] --> c[Pay the postage] --> d[Print the label]\n  d --> e[Drop it off]\n"
      const [look, draw, listed, wide] = yield* asked((ask) =>
        Effect.all([ask("look", { text: chain, room: 390 }), ask("draw", { text: chain, room: 390 }), ask("marks", { text: chain, room: 390 }), ask("look", { text: chain, room: 900 })])
      )
      expect(look.svg).toContain('class="ed-m ed-rail"')
      expect(wide.svg).not.toContain('class="ed-m ed-rail"')
      expect(draw.svg).toBe(look.svg)
      expect(listed.marks?.filter((mark) => mark.role === "stop").map((mark) => mark.id)).toEqual(["node:a", "node:b", "node:c", "node:d", "node:e"])
    }))
})

layer(Handlers)("a room with a height, over MCP", (it) => {
  const fan = "flowchart TD\n  a --> b & c & d & e & f & g\n"

  it.effect("draws a flowchart to fit it where a drawing does, and as at the width where none does", () =>
    Effect.gen(function*() {
      const [wide, low, square, across] = yield* asked((ask) =>
        Effect.all([
          ask("draw", { text: fan, room: 400 }),
          ask("marks", { text: fan, room: { width: 400, height: 250 } }),
          ask("marks", { text: fan, room: { width: 300, height: 300 } }),
          ask("marks", { text: fan, room: 300 })
        ])
      )
      expect(wide.height).toBeGreaterThan(250)
      expect(low.width).toBeLessThanOrEqual(400)
      expect(low.height).toBeLessThanOrEqual(250)
      expect(square).toEqual(across)
    }))

  it.effect("takes a room as a width or as a width and a height, and refuses one it can't read", () =>
    Effect.gen(function*() {
      const mcp = yield* mcpClient()
      const ok = yield* mcp.callTool({ name: "marks", arguments: { text: fan, room: { width: 400, height: 250 } } })
      expect(ok.structuredContent).toEqual(JSON.parse(JSON.stringify(yield* asked((ask) => ask("marks", { text: fan, room: { width: 400, height: 250 } })))))
      const bad = yield* mcp.callTool({ name: "marks", arguments: { text: fan, room: { width: 400 } } })
      expect([bad.isError, textOf(bad)]).toEqual([true, expect.stringContaining("error arguments [shape] room.height: Missing key.")])
    }))
})

layer(Handlers)("the handlers with what a page reads", (it) => {
  it.effect("read with the formats and the types the page provides, as `Handlers` reads with the server's", () =>
    Effect.gen(function*() {
      const reads = Format.Formats.layer([Json]).pipe(Layer.provideMerge(Types.layer(Types.Pie)))
      const handlers = HandlersWithoutDependencies.pipe(Layer.provide(reads))
      const ask = <A>(question: (ask: Ask) => Effect.Effect<A>) => Effect.scoped(asked(question)).pipe(Effect.provide(handlers, { local: true }))
      expect(yield* ask((ask) => ask("types", {}))).toEqual({ types: ["pie"], formats: ["json"] })
      const pie = JSON.stringify({ title: "Pets", slices: [{ label: "Dogs", value: 3 }, { label: "Cats", value: 2 }] })
      expect(yield* ask((ask) => Effect.map(ask("check", { text: pie }), (answer) => [answer.type, answer.problems]))).toEqual(["pie", []])
      expect((yield* ask((ask) => ask("check", { text: walk }))).problems.map((problem) => problem.code)).not.toEqual([])
      expect((yield* asked((ask) => ask("check", { text: walk }))).problems).toEqual([])
    }))
})

describe("the contract in a page", () => {
  const typo = "title: Links\nnodes:\n  - id: site\n    label: Site\n  - id: bank\n    label: Bank account\nedges:\n  - from: site\n    to: bnak\n"

  type Built = Readonly<{
    failed?: string
    folder?: string
    inputs?: ReadonlyArray<string>
    left?: ReadonlyArray<string>
    outside?: ReadonlyArray<string>
    served?: ReadonlyArray<string>
    bytes?: number
    answers?: Readonly<{
      check: Readonly<{ problems: ReadonlyArray<Readonly<{ code: string; path: string }>> }>
      fix: unknown
      look: Readonly<{ svg?: string; report: string }>
    }>
  }>

  it.effect("loads in a browser, holding neither resvg, Bun's platform nor the MCP server, and checks, fixes and looks at a YAML flowchart with the handlers alone and no PNG writer", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const run = yield* spawnCommand("bun", [new URL("fixtures/browser/run.ts", import.meta.url).pathname, typo])
      const built: Built = JSON.parse(run.stdout === "" ? "{}" : run.stdout)
      expect([built.failed, run.code], run.stderr).toEqual([undefined, 0])
      expect([typeof built.folder, yield* fs.exists(built.folder ?? "") ]).toEqual(["string", false])
      expect([...built.inputs ?? [], ...built.left ?? []].filter((name) => /resvg|@effect\/platform-|^node:|^bun:/.test(name))).toEqual([])
      expect(built.inputs?.some((input) => input.endsWith("src/cli/internal/rpc/Handlers.ts"))).toBe(true)
      expect(built.outside).toEqual([])
      expect(built.served, `${built.bytes} bytes minified`).toEqual([])
      expect(built.answers?.check.problems.map((problem) => [problem.code, problem.path])).toEqual([["missing-node", "edges[0].to"], ["orphan-node", "nodes[1]"]])
      expect(built.answers?.fix).toEqual({ type: "flowchart", text: typo.replace("bnak", "bank"), made: 1, left: [] })
      expect([built.answers?.look.svg?.startsWith("<svg"), built.answers?.look.report]).toEqual([true, "Nothing is wrong with the diagram."])
    }).pipe(Effect.provide(Platform)), 60_000)
})

describe("the font the MCP server measures in", () => {
  const MONO = new URL("../../fonts/geist-mono-latin.woff2", import.meta.url).pathname
  const LATIN = new URL("../../fonts/geist-latin.woff2", import.meta.url).pathname
  const PETS = 'pie title Pets\n  "Dogs" : 1\n  "Parrots" : 2\n  "Cats and kittens" : 3\n'

  type Legend = ReadonlyArray<Readonly<{ words: string; width: number }>>

  const legendOf = (marks: ReadonlyArray<{ role: string; words?: string | undefined; box: { width: number } }>): Legend =>
    marks.filter((mark) => mark.role === "legend").map((mark) => ({ words: mark.words ?? "", width: mark.box.width }))

  const viaMcp = (faces: ReadonlyArray<FontFile.Face>) =>
    Effect.scoped(
      Effect.gen(function*() {
        const mcp = yield* mcpClient(noPng, faces)
        const reply = yield* mcp.callTool({ name: "marks", arguments: { text: PETS } })
        const structured = reply.structuredContent as { marks?: ReadonlyArray<{ role: string; words?: string | undefined; box: { width: number } }> } | undefined
        return legendOf(structured?.marks ?? [])
      })
    )

  const measuredIn = (faces: ReadonlyArray<FontFile.Face>) =>
    asked((ask) => ask("marks", { text: PETS })).pipe(
      Effect.map((answer) => legendOf(answer.marks ?? [])),
      Effect.scoped,
      Effect.provide(Handlers),
      Effect.provide(Fonts.fromFiles(faces)),
      Effect.provide(BunFileSystem.layer)
    )

  it.effect("measures in the provided font faces, and Geist's where none are provided", () =>
    Effect.gen(function*() {
      const mono = yield* viaMcp([{ role: "regular", path: MONO, weight: 400 }])
      expect(mono).toEqual(yield* measuredIn([{ role: "regular", path: MONO, weight: 400 }]))
      expect(new Set(mono.map(({ words, width }) => Math.round((width / words.length) * 1000))).size).toBe(1)
      const geist = yield* viaMcp([])
      expect(geist).toEqual(yield* measuredIn([]))
      expect(geist).not.toEqual(mono)
      expect(yield* viaMcp([{ role: "regular", path: LATIN, weight: 400 }, { role: "mono", path: MONO, weight: 400 }])).toEqual(geist)
    }))

  it.effect.each([
    ["a face with no role", "fonts/geist-latin.woff2", '"fonts/geist-latin.woff2" is no face'],
    ["a list with a face that is none", "regular=fonts/geist-latin.woff2,italic=fonts/geist-latin.woff2", '"italic=fonts/geist-latin.woff2" is no face'],
    ["a comma left at the end", "regular=fonts/geist-latin.woff2,", '"" is no face'],
    ["a file that isn't there", "regular=fonts/no-such-font.woff2", "fonts/no-such-font.woff2"],
    ["a file that is no font", "regular=fonts/OFL.txt", "fonts/OFL.txt can't be read as a font"],
    ["faces with no regular one", "bold=fonts/geist-latin.woff2@600", "no regular one"],
    ["a role named twice", "regular=fonts/geist-latin.woff2,regular=fonts/geist-mono-latin.woff2", "name regular twice"]
  ] as const)("refuses %s when it's launched, says why on stderr, and answers nothing", ([, fonts, says]) =>
    Effect.gen(function*() {
      const init = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "0" } } })
      const run = yield* spawnCommand("bun", ["--conditions=@effect-diagram/source", MCP_MAIN, "--fonts", fonts], { cwd: PACKAGE, stdin: `${init}\n` })
      expect([run.code, run.stderr]).toEqual([1, expect.stringContaining(says)])
      expect(run.stdout).not.toContain("jsonrpc")
    }), 20_000)
})
