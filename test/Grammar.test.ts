import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { Mermaid } from "effect-diagram/mermaid"

type Read = Result.Result<unknown, { readonly problems: ReadonlyArray<{ readonly code: string; readonly what: string; readonly why?: string | undefined; readonly at?: unknown }> }>

const problem = (read: Read) => Result.match(read, { onFailure: (error) => error.problems[0], onSuccess: () => undefined })

describe("a text read by a type's grammar", () => {
  it("is read from the line that names the type, as though it ended in a line end, with the front matter's title", () => {
    // An entity relationship diagram's grammar reads no blank line before the line that names its type, and no
    // style on a last line with no line end.
    const read = Mermaid.Er.decode("---\ntitle: Door\n---\n\n  erDiagram\n  A ||--|| B : has\n  style A fill:#f9f")
    expect(Result.map(read, ({ title, entities }) => ({ title, entities: entities.map(({ id, style }) => ({ id, style })) }))).toEqual(
      Result.succeed({ title: "Door", entities: [{ id: "A", style: { fill: "#f9f" } }, { id: "B" }] })
    )
  })

  it("puts a failure at the line and column the author wrote, where a code was hidden or a style's last semicolon dropped before it", () => {
    // Mermaid reads each `#quot;` as eight characters of its own, so the grammar finds the mark four further
    // along than the author wrote it, at column 20: two spaces, `A[`, two codes of six, `x`, `]` and a space.
    expect(problem(Mermaid.Flowchart.decode("flowchart LR\n  A[#quot;x#quot;] !\n"))?.at).toEqual({ line: 2, column: 20, source: "  A[#quot;x#quot;] !" })
    // Mermaid drops a style's last semicolon after its colour, so the grammar finds the mark one sooner.
    expect(problem(Mermaid.Er.decode("erDiagram\n  style a fill:#f00; !\n"))?.at).toEqual({ line: 2, column: 22, source: "  style a fill:#f00; !" })
  })

  it("puts a failure where the text ends just after its last character, on its line", () => {
    expect(problem(Mermaid.Flowchart.decode("flowchart LR\n  A -->\n\n\n"))).toEqual(expect.objectContaining({ code: "syntax", at: { line: 2, column: 8, source: "  A -->" } }))
  })

  it("puts a failure with no place at the line that names the type, with its words on one line", () => {
    // A state that holds others takes no words of its own, and the state grammar's failure names no line.
    expect(problem(Mermaid.State.decode("---\ntitle: T\n---\nstateDiagram-v2\n  state A {\n    b\n  }\n  A : one\n  A : two\n"))).toEqual(
      expect.objectContaining({ code: "meaning", what: "Group nodes can only have label. Remove the additional description for node [A]", at: { line: 4, column: 1, source: "stateDiagram-v2" } })
    )
    // The use case grammar writes what it expected over four lines.
    expect(problem(Mermaid.Usecase.decode("usecase-beta !\n"))?.what).toBe(
      "Error parsing usecase diagram: Expecting: one of these possible Token sequences: 1. [NEWLINE] 2. [EOF] but found: '!' at line 1, column 14 [13,14)"
    )
  })

  it("won't read a text whose first line names another type, or none", () => {
    expect(problem(Mermaid.State.decode("---\ntitle: T\n---\npie\n  \"a\": 1\n"))).toEqual(
      expect.objectContaining({ code: "wrong-type", what: "The first line names a pie diagram, not a state one", at: { line: 4, column: 1, source: "pie" } })
    )
    expect(problem(Mermaid.State.decode("  A --> B\n"))).toEqual(expect.objectContaining({ code: "wrong-type", what: "No diagram type is named on the first line" }))
  })

  it("fails a grammar that runs out of stack as too deep, and throws nothing", () => {
    // Twenty thousand states, each inside the one before.
    const nested = `stateDiagram-v2\n${Array.from({ length: 20_000 }, (_, at) => `state s${at} {\n`).join("")}${"}\n".repeat(20_000)}`
    expect(problem(Mermaid.State.decode(nested))?.code).toBe("too-deep")
  })
})

describe("a text a chart's parser can't read", () => {
  // Each chart's first line, and its reader. A `§` is no part of any chart.
  const charts = [["sankey-beta", Mermaid.Sankey], ["xychart-beta", Mermaid.XyChart], ["pie", Mermaid.Pie], ["quadrantChart", Mermaid.Quadrant], ["venn-beta", Mermaid.Venn], ["radar-beta", Mermaid.Radar], ["treemap-beta", Mermaid.Treemap]] as const
  const failed = charts.map(([first, chart]) => problem(chart.decode(`${first}\n  §\n`)))

  it("says it can't be drawn, naming the chart as its type does", () => {
    expect(failed.map((each) => each?.why)).toEqual([
      "A Sankey diagram can't be drawn from text it can't read",
      "An xy chart can't be drawn from text it can't read",
      "A pie chart can't be drawn from text it can't read",
      "A quadrant chart can't be drawn from text it can't read",
      "A Venn diagram can't be drawn from text it can't read",
      "A radar chart can't be drawn from text it can't read",
      "A treemap can't be drawn from text it can't read"
    ])
  })

  it("says text its lexer doesn't know is no part of the chart, by the same name", () => {
    expect(failed.flatMap((each) => (each?.code.endsWith("-unrecognized") === true ? [each.what] : []))).toEqual([
      "This text isn't part of an xy chart",
      "This text isn't part of a pie chart",
      "This text isn't part of a Venn diagram",
      "This text isn't part of a radar chart",
      "This text isn't part of a treemap"
    ])
  })
})
