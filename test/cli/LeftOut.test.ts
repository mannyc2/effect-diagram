/**
 * What a reader leaves out of a text reaches whoever asked for the text to be read. A grammar that can leave a part
 * out gives a warning for each part with the model, through its reader's `read`, each at its line and column where
 * the grammar knows them. A successful read returns those warnings through the core's `read` and `render`, and
 * through the contract's handlers on the command line and in the MCP server. A warning fails nothing: the diagram is
 * still read, checked, drawn, said and fixed, and a failure is still said by its own error.
 */
import { describe, expect, it, layer } from "@effect/vitest"
import { Effect, Layer, Result } from "effect"
import { RpcTest } from "effect/rpc"
import { Format, type Problem } from "effect-diagram"
import { Handlers as Cli } from "effect-diagram/cli"
import { Markdown } from "effect-diagram/formats"
import { Diagrams, Handlers as Mcp, HandlersWithoutDependencies } from "effect-diagram/cli/mcp"
import { all, Mermaid } from "effect-diagram/mermaid"
import * as Types from "effect-diagram/types"
import { runBin, withDir } from "./cliRunner.ts"

/** T1's probe: a style whose two parts run together at a ";", which Mermaid reads as one part, and no browser draws. */
const TEXT = "block\n  a b\n  style a fill:#f9f;stroke:#333\n"

/** The warning the block reader gives for it, at the style's line and column. */
const LEFT_OUT = {
  code: "left-out",
  severity: "warning",
  path: "items[0].style",
  what: 'The style "fill:#f9f;stroke:#333" is left out',
  at: { line: 3, column: 11, source: "  style a fill:#f9f;stroke:#333" }
}

/** A flowchart whose style has a part the allow-list refuses. */
const FLOW = "flowchart LR\n  a --> b\n  style a fill:#f00,font-family:serif\n"

/** The warning the flowchart reader gives for it, at the path of the node's style, and at the line and column of its `style`. */
const FLOW_LEFT_OUT = {
  code: "left-out",
  severity: "warning",
  path: "nodes[0].style",
  what: 'The style "font-family:serif" is left out',
  at: { line: 3, column: 3, source: "  style a fill:#f00,font-family:serif" }
}

/** The block's text in a Markdown file, three lines down, where the warning is at its line in the file. */
const NOTES = `# Notes\n\n\`\`\`mermaid\n${TEXT}\`\`\`\n`

/** The block's text, then the flowchart's, in one Markdown file: each its own diagram, with its own warning. */
const BOTH = `${NOTES}\n\`\`\`mermaid\n${FLOW}\`\`\`\n`

/** The two warnings in it, each at its line in the file: the block's three lines down, and the flowchart's nine. */
const BOTH_LEFT_OUT = [{ ...LEFT_OUT, at: { ...LEFT_OUT.at, line: 6 } }, { ...FLOW_LEFT_OUT, at: { ...FLOW_LEFT_OUT.at, line: 12 } }] as const

/** Each problem as its code, severity, path, words and place: what a caller reads of it. */
const said = (problems: ReadonlyArray<Problem.Problem>) => problems.map(({ code, severity, path, what, at }) => ({ code, severity, path, what, at }))

/** Each problem as its severity and code. */
const codes = (problems: ReadonlyArray<Problem.Problem>) => problems.map((problem) => `${problem.severity} ${problem.code}`)

describe("a grammar's read", () => {
  it("is the one way to read a block or a flowchart with what it left out: the Mermaid entry holds no reader beside its grammars", () => {
    // Its only functions read a text's source, the kind its first line names and its front matter and directives, and
    // make a grammar a codec, which reads through the grammar it is given.
    expect(Object.entries(Mermaid).flatMap(([name, value]) => (typeof value === "function" ? [name] : []))).toEqual(["codec", "detect", "readSource"])
  })

  it("gives the block's model, as decode gives it, with the warning at the line and column of what it left out", () => {
    const found = Result.getOrThrow(Mermaid.Block.read(TEXT))
    expect(found.model).toEqual(Result.getOrThrow(Mermaid.Block.decode(TEXT)))
    expect(said(found.notes)).toEqual([LEFT_OUT])
  })

  it("gives the flowchart's model, as decode gives it, with the warning at the path, line and column of what the allow-list left out", () => {
    const found = Result.getOrThrow(Mermaid.Flowchart.read(FLOW))
    expect(found.model).toEqual(Result.getOrThrow(Mermaid.Flowchart.decode(FLOW)))
    expect(found.model.nodes[0]?.style).toEqual({ fill: "#f00" })
    expect(said(found.notes)).toEqual([FLOW_LEFT_OUT])
  })

  it("puts each of the flowchart's notes at the line and column of the statement that wrote what it left out", () => {
    const text = [
      "flowchart LR",
      "  a --> b",
      "  b --> c",
      "  click a \"javascript:alert(1)\"",
      "  c@{ img: \"ftp://example.com/c.png\" }",
      "  linkStyle 1 stroke:#f00,font-family:serif",
      "  classDef serif font-family:serif",
      "  class b serif",
      "  d:::serif --> a",
      "  linkStyle 1 stroke:#00f,font-family:mono"
    ].join("\n")
    const found = Result.getOrThrow(Mermaid.Flowchart.read(text))
    expect(found.notes.map(({ path, at }) => [path, at?.line, at?.column])).toEqual([
      // a's link at the id its click names, as `click ` is no token of Mermaid's; c's image at its `@{`; and b's
      // style and d's at the classDef that wrote what they leave out, not the `class` or `:::` that gives it them.
      ["nodes[0].link", 4, 9],
      ["nodes[1].style", 7, 3],
      ["nodes[2].image", 5, 4],
      ["nodes[3].style", 7, 3],
      // The second line's style, at the last linkStyle that names it, whose styles take the place of the first's.
      ["edges[1].style", 10, 3]
    ])
    expect(found.notes.map((note) => note.at?.source)).toEqual([4, 7, 5, 7, 10].map((line) => text.split("\n")[line - 1]))
  })

  it("stops the flowchart at the most edges it's given, as decode does", () => {
    const found = Mermaid.Flowchart.read("flowchart LR\n  a & b --> c & d\n", { maxEdges: 3 })
    expect(Result.isFailure(found) ? found.failure.problems.map((problem) => problem.code) : []).toEqual(["too-many-edges"])
  })
})

layer(Format.Formats.layer([all, Markdown]))("the core's read and render", (it) => {
  const rendered = (source: Format.Source, index?: number) => Effect.result(Format.render(source, index === undefined ? {} : { index }))

  it.effect("reads the block with the warning its reader gives, at the line and column of what it left out", () =>
    Effect.gen(function*() {
      const read = yield* Format.read({ text: TEXT })
      expect(read.entries.map((entry) => entry.type.name)).toEqual(["block"])
      expect(said(read.problems)).toEqual([LEFT_OUT])
    }))

  it.effect("reads the flowchart with the warning its reader gives, at the path, line and column of what it left out", () =>
    Effect.gen(function*() {
      const read = yield* Format.read({ text: FLOW })
      expect(read.entries.map((entry) => entry.type.name)).toEqual(["flowchart"])
      expect(said(read.problems)).toEqual([FLOW_LEFT_OUT])
    }))

  it.effect("draws the block, with the reader's warning among its warnings", () =>
    Effect.gen(function*() {
      const drawn = yield* rendered({ text: TEXT })
      if (Result.isFailure(drawn)) throw new Error(String(drawn.failure))
      expect(drawn.success.svg).toContain("<svg")
      expect(said(drawn.success.warnings)).toContainEqual(LEFT_OUT)
    }))

  it.effect("reads each block of a Markdown file with its own warning, and draws each with its own, not the other's", () =>
    Effect.gen(function*() {
      const read = yield* Format.read({ text: BOTH, format: "markdown" })
      const [block, flow] = BOTH_LEFT_OUT
      expect(said(read.problems)).toEqual([block, flow])
      expect(read.entries.map((entry) => said(entry.notes ?? []))).toEqual([[block], [flow]])
      const leftOut = (index: number) =>
        Effect.map(rendered({ text: BOTH, format: "markdown" }, index), (drawn) => {
          if (Result.isFailure(drawn)) throw new Error(String(drawn.failure))
          return said(drawn.success.warnings.filter((problem) => problem.code === "left-out"))
        })
      expect([yield* leftOut(0), yield* leftOut(1)]).toEqual([[block], [flow]])
    }))

  it.effect("fails a diagram the text doesn't hold with no-diagram, the warning beside it, not with the warning alone", () =>
    Effect.gen(function*() {
      const drawn = yield* rendered({ text: TEXT }, 1)
      if (Result.isSuccess(drawn)) throw new Error("drew a diagram the text doesn't hold")
      expect(drawn.failure._tag === "InvalidDiagram" ? codes(drawn.failure.problems) : drawn.failure._tag).toEqual(["warning left-out", "error no-diagram"])
    }))
})

/** The contract's client, asked in-process, as a tool or a command asks it. */
const client = RpcTest.makeClient(Diagrams, { flatten: true })

type Ask = Effect.Success<typeof client>

/** The answer to a question asked of the handlers the test's layer provides. */
const asked = <A>(question: (ask: Ask) => Effect.Effect<A>) => Effect.flatMap(client, question)

for (const [whose, handlers] of [["the command line's", Cli], ["the MCP server's", Mcp]] as const) layer(handlers)(`${whose} handlers`, (it) => {
  it.effect("check the block and give the reader's warning at its line and column, in the problems and in the report", () =>
    Effect.gen(function*() {
      const answer = yield* asked((ask) => ask("check", { text: TEXT }))
      expect(answer.type).toBe("block")
      expect(said(answer.problems)).toContainEqual(LEFT_OUT)
      expect(answer.report).toContain("[left-out] items[0].style (line 3, column 11)")
      expect(answer.report).toContain(`3 |   style a fill:#f9f;stroke:#333\n${" ".repeat(14)}^`)
    }))

  it.effect("give a fenced block's warning at its line in the Markdown file", () =>
    Effect.gen(function*() {
      const answer = yield* asked((ask) => ask("check", { text: NOTES, format: "markdown" }))
      expect(said(answer.problems)).toContainEqual({ ...LEFT_OUT, at: { ...LEFT_OUT.at, line: 6 } })
    }))

  it.effect("give the warning of the Markdown file's block they're asked about, not every block's", () =>
    Effect.gen(function*() {
      const leftOut = (problems: ReadonlyArray<Problem.Problem>) => said(problems.filter((problem) => problem.code === "left-out"))
      const asks = yield* Effect.all([0, 1].flatMap((index) => [
        Effect.map(asked((ask) => ask("check", { text: BOTH, format: "markdown", index })), (answer) => leftOut(answer.problems)),
        Effect.map(asked((ask) => ask("draw", { text: BOTH, format: "markdown", index })), (answer) => leftOut(answer.problems)),
        Effect.map(asked((ask) => ask("describe", { text: BOTH, format: "markdown", index })), (answer) => leftOut(answer.problems))
      ]), { concurrency: "unbounded" })
      const [block, flow] = BOTH_LEFT_OUT.map((each) => [each])
      expect(asks).toEqual([block, block, block, flow, flow, flow])
      // What kept another block from being read is still said: it is why the blocks after it are numbered as they are.
      const broken = yield* asked((ask) => ask("check", { text: `${BOTH}\n\`\`\`mermaid\nflowchart LR\n  a -->\n\`\`\`\n`, format: "markdown", index: 1 }))
      expect(codes(broken.problems).filter((code) => code.startsWith("error") || code.endsWith("left-out"))).toEqual(["error syntax", "warning left-out"])
    }))

  it.effect("draw the block, and describe it, with the warning: a warning is no reason to draw nothing", () =>
    Effect.gen(function*() {
      const drawn = yield* asked((ask) => ask("draw", { text: TEXT }))
      expect(drawn.svg).toContain("<svg")
      expect(said(drawn.problems)).toContainEqual(LEFT_OUT)
      const described = yield* asked((ask) => ask("describe", { text: TEXT }))
      expect(described.markdown).toBeDefined()
      expect(said(described.problems)).toEqual([LEFT_OUT])
    }))

  it.effect("fix the block, writing it back, with the warning among what is left, since the text written back leaves it out too", () =>
    Effect.gen(function*() {
      const fixed = yield* asked((ask) => ask("fix", { text: TEXT }))
      expect(fixed.text).toBeDefined()
      expect(said(fixed.left)).toContainEqual(LEFT_OUT)
    }))

  it.effect("answer a diagram the text doesn't hold with no-diagram, the warning beside it, not with the warning alone", () =>
    Effect.gen(function*() {
      const answer = yield* asked((ask) => ask("check", { text: TEXT, index: 1 }))
      expect(codes(answer.problems)).toEqual(["warning left-out", "error no-diagram"])
    }))
})

// Mermaid's grammar reads the block into its type, and the fix asks the types for the block's module, which won't load.
const offline = Types.layerLazy({ block: () => Promise.reject(new Error("offline")) })

layer(HandlersWithoutDependencies.pipe(Layer.provide(Format.Formats.layer([all]).pipe(Layer.provideMerge(offline)))))("the contract's fix, where the diagram's type won't load", (it) => {
  it.effect("leaves the reader's warning beside the problem that the type didn't load, as it leaves it where the type loads", () =>
    Effect.gen(function*() {
      const fixed = yield* asked((ask) => ask("fix", { text: TEXT }))
      expect([fixed.made, fixed.text, codes(fixed.left)]).toEqual([0, undefined, ["warning left-out", "error not-loaded"]])
      expect(said(fixed.left)[0]).toEqual(LEFT_OUT)
    }))
})

describe("the command line", () => {
  it.effect("checks and draws the block, saying the warning at its line with a caret under its column, and fails on it with --strict alone", () =>
    withDir({ "styled.mmd": TEXT }, (dir, fs, path) =>
      Effect.gen(function*() {
        const file = path.join(dir, "styled.mmd")
        const checked = yield* runBin("check", file)
        expect(checked.out).toContain("[left-out] items[0].style (line 3, column 11)")
        expect(checked.out).toContain(`3 |   style a fill:#f9f;stroke:#333\n${" ".repeat(14)}^`)
        expect(checked.out.trimEnd().endsWith("1 diagram checked: 0 errors, 1 warning")).toBe(true)
        expect(checked.code).toBe(0)
        expect((yield* runBin("check", "--strict", file)).code).toBe(1)
        const drawn = yield* runBin("draw", file)
        expect(drawn.out).toContain("[left-out] items[0].style (line 3, column 11)")
        expect(drawn.code).toBe(0)
        expect(yield* fs.exists(file.replace(/\.mmd$/, ".svg"))).toBe(true)
      })))
})
