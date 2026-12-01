/**
 * The agent flow's Mermaid reader and diagram type: corpus round-tripping, checking, lowering, layout and description.
 */
import { describe, expect, it } from "@effect/vitest"
import { Result, Schema } from "effect"
import { Mark, Problem, Type } from "effect-diagram"
import { Mermaid } from "effect-diagram/mermaid"
import { TestFont } from "effect-diagram/testing"
import { Agentflow } from "effect-diagram/types"
import { corpus, encoded } from "../harness.ts"

describe("agentflow reader", () => {
  describe("round trip", () => {
    corpus("agentflow").forEach((text, index) => {
      it(`writes example ${index} back as the same model`, () => {
        const read = Mermaid.Agentflow.decode(text)
        if (Result.isFailure(read)) return
        const written = encoded(Mermaid.Agentflow, read.success)
        const again = Mermaid.Agentflow.decode(written)
        if (Result.isFailure(again)) throw new Error(`${again.failure.message}\n${written}`)
        expect(again.success).toEqual(read.success)
      })
    })
  })
})

const sample = Agentflow.make({
  title: "Release",
  flows: { writer: { label: "Drafting Agent" }, reviewer: { label: "Review Agent", collapsed: true } },
  steps: {
    brief: { label: "Release brief", kind: "input" },
    draft: { label: "Draft", kind: "task", flow: "writer" },
    guide: { label: "Tone of voice", kind: "refdoc", flow: "writer" },
    check: { label: "Check", kind: "task", flow: "reviewer" },
    publish: { label: "Publish", kind: "action" }
  },
  lines: [
    { from: "brief", to: "writer" },
    { from: "draft", to: "guide", semantic: "reference" },
    { from: "writer", to: "reviewer" },
    { from: "reviewer", to: "publish", semantic: "failure", label: "no" }
  ]
})

/** The sample's steps that are drawn: `check` is hidden in its collapsed flow. */
const Shown = Schema.Literals(["brief", "draft", "guide", "publish"])

describe("the agent flow type", () => {
  it("finds a line that ends at nothing, a flow inside itself and a name used twice", () => {
    const broken: Agentflow.Model = {
      ...sample,
      steps: [...sample.steps, { id: "draft", label: "Again", kind: "task" }],
      flows: sample.flows.map((flow) => (flow.id === "writer" ? { ...flow, flow: "writer" } : flow)),
      lines: [...sample.lines, { from: "draft", to: "nowhere", semantic: "sequence" }]
    }
    const codes = Agentflow.check(broken).map((problem) => problem.code)
    expect(codes).toContain("duplicate-id")
    expect(codes).toContain("flow-cycle")
    expect(codes).toContain("unknown-end")
  })

  it("draws flows that sit inside each other, which its check refuses, where it ran out of stack or drew forever", () => {
    // A derived drag draws a state before its check refuses it, as it does one that puts a flow inside its own.
    const open: Agentflow.Model = {
      title: "Loop",
      direction: "down",
      flows: [{ id: "a", label: "A", flow: "b" }, { id: "b", label: "B", flow: "a" }],
      steps: [{ id: "s", label: "S", kind: "task", flow: "a" }, { id: "t", label: "T", kind: "task" }],
      lines: [{ from: "s", to: "t", semantic: "sequence" }]
    }
    // With `b` collapsed, a line to `a` looks for a step inside the two.
    const folded: Agentflow.Model = {
      ...open,
      flows: [{ id: "a", label: "A", flow: "b" }, { id: "b", label: "B", flow: "a", collapsed: true }],
      steps: [{ id: "t", label: "T", kind: "task" }],
      lines: [{ from: "t", to: "a", semantic: "sequence" }]
    }
    expect([folded, open].map((model) => Agentflow.check(model).some((problem) => problem.code === "flow-cycle"))).toEqual([true, true])
    // The second draws the step outside the two, and the layout refuses the first's frames inside each other.
    expect(Agentflow.type.draw(folded).marks.map((mark) => mark.id)).toEqual(["node:t", "node:t:label"])
    expect(Agentflow.type.draw(open).marks).toEqual([])
  })

  it("changes the flow a flow sits in to the nearest flow that isn't it or inside it", () => {
    const sitting = (outer: string): Agentflow.Model => ({
      title: "T",
      direction: "right",
      flows: [{ id: "writer", label: "Writer", flow: outer }, { id: "writers", label: "Inside", flow: "writer" }, { id: "review", label: "Review" }],
      steps: [],
      lines: []
    })
    const changes = (model: Agentflow.Model) => Agentflow.check(model).flatMap((problem) => (problem.code === "unknown-flow" ? [problem.change] : []))
    expect(changes(sitting("reviw"))).toEqual([Problem.set("flows[0].flow", "review")])
    // One letter off its own id and the id of the flow inside it, and nowhere near the third.
    expect(changes(sitting("writr"))).toEqual([undefined])
  })

  it("changes a connectorRef that names no step to the nearest connector, and leaves one that names a step of another kind", () => {
    const calling = (ref: string): Agentflow.Model => ({
      ...sample,
      steps: [{ id: "github", label: "GitHub", kind: "connector" }, { id: "githubs", label: "Task", kind: "task" }, { id: "t", label: "t", kind: "tool", meta: { connectorRef: ref } }],
      flows: [],
      lines: []
    })
    const changes = (model: Agentflow.Model) => Agentflow.check(model).flatMap((problem) => (problem.code === "connector-unresolved" ? [problem.change] : []))
    expect(changes(calling("githb.create_issue"))).toEqual([Problem.set("steps[2].meta.connectorRef", "github.create_issue")])
    expect(changes(calling("githubz"))).toEqual([Problem.set("steps[2].meta.connectorRef", "github")])
    // A step that isn't a connector: the name names something, of the wrong kind.
    expect(changes(calling("githubs.create_issue"))).toEqual([undefined])
  })

  it("says what a connectorRef names when it is a step of another kind, and doesn't ask for a second step of its id", () => {
    const model: Agentflow.Model = { ...sample, steps: [{ id: "github", label: "GitHub", kind: "task" }, { id: "t", label: "t", kind: "tool", meta: { connectorRef: "github.create_issue" } }], flows: [], lines: [] }
    const found = Agentflow.check(model)
    expect(found.map((problem) => [problem.code, problem.what, problem.fix])).toEqual([
      ["connector-unresolved", `"t" names the connector "github", which is a task, not a connector`, `Make "github" a connector, or name a connector step`]
    ])
    // Adding the step its fix asked for before gives a second error, two steps of one id.
    const added: Agentflow.Model = { ...model, steps: [...model.steps, { id: "github", label: "GitHub", kind: "connector" }] }
    expect(Agentflow.check(added).map((problem) => problem.code)).toContain("duplicate-id")
  })

  it("warns about a connectorRef no connector answers", () => {
    const model: Agentflow.Model = { ...sample, steps: [{ id: "t", label: "t", kind: "tool", meta: { connectorRef: "github.create_issue" } }], flows: [], lines: [] }
    const found = Agentflow.check(model)
    expect(found.map((problem) => [problem.code, problem.severity])).toEqual([["connector-unresolved", "warning"]])
  })

  /** What the check finds, and the lines drawn. */
  const found = (model: Agentflow.Model): ReadonlyArray<ReadonlyArray<string>> => Agentflow.check(model).map((problem) => [problem.code, problem.severity, problem.path])
  const linesOf = (model: Agentflow.Model): ReadonlyArray<string> => Agentflow.type.draw(model).marks.filter((mark) => mark.role === "line").map((mark) => mark.id)
  const again = (id: string): Agentflow.Model["lines"][number] => ({ from: id, to: id, semantic: "sequence" })

  it("says which line it leaves out, for one from a step or a flow back to itself", () => {
    // Mermaid and Pele draw such a line as a loop. The flow layout holds none, so the rest is drawn and the check names what is missing, with the code the flowchart gives such a line.
    const model: Agentflow.Model = { ...sample, lines: [again("publish"), ...sample.lines, again("reviewer")] }
    expect(found(model)).toEqual([["self-edge", "warning", "lines[0]"], ["self-edge", "warning", "lines[5]"]])
    expect(linesOf(model)).toEqual(linesOf(sample))
  })

  it("says so too for a flow drawn as a frame around its one step", () => {
    const model: Agentflow.Model = {
      ...sample,
      flows: [...sample.flows, { id: "solo", label: "Solo" }],
      steps: [...sample.steps, { id: "only", label: "Only", kind: "task", flow: "solo" }],
      lines: [...sample.lines, again("solo")]
    }
    expect(found(model)).toEqual([["self-edge", "warning", "lines[4]"]])
    expect(linesOf(model)).toEqual(linesOf(sample))
  })

  it("says nothing of a line that a collapsed flow hides with its steps", () => {
    // `check` and `recheck` are steps of the collapsed flow, and `inner` is a flow in it. None is drawn, nor a line of their own, as Mermaid draws a collapsed flow.
    const model: Agentflow.Model = {
      ...sample,
      flows: [...sample.flows, { id: "inner", label: "Inner", flow: "reviewer" }],
      steps: [...sample.steps, { id: "recheck", label: "Check again", kind: "task", flow: "reviewer" }, { id: "deep", label: "Deep", kind: "task", flow: "inner" }],
      lines: [...sample.lines, again("check"), { from: "check", to: "recheck", semantic: "sequence" }, { from: "reviewer", to: "check", semantic: "sequence" }, again("inner")]
    }
    expect(found(model)).toEqual([])
    expect(linesOf(model)).toEqual(linesOf(sample))
  })

  it("draws a flow's line back to itself from its last step to its first, and says nothing of it", () => {
    // The sample's line from `writer` leaves at `guide`, and its line to `writer` ends at `draft`.
    const model: Agentflow.Model = { ...sample, lines: [...sample.lines, again("writer")] }
    expect(found(model)).toEqual([])
    expect(Agentflow.lower(model).edges.map((edge) => [edge.from, edge.to]).at(-1)).toEqual(["guide", "draft"])
  })

  it.prop("draws each line between two steps or says it is left out", { ends: Schema.Array(Schema.Tuple([Shown, Shown])) }, ({ ends }) => {
    const model: Agentflow.Model = { ...sample, lines: ends.slice(0, 6).map(([from, to]) => ({ from, to, semantic: "sequence" as const })) }
    const leftOut = found(model).filter(([code]) => code === "self-edge").map(([, , path]) => path)
    expect(leftOut).toEqual(model.lines.flatMap((line, index) => (line.from === line.to ? [`lines[${index}]`] : [])))
    expect(linesOf(model).length + leftOut.length).toBe(model.lines.length)
  }, { arbitrary: { runs: 100 } })

  it("draws a collapsed flow as one box that the lines to its steps end at, with three dots", () => {
    const graph = Agentflow.lower(sample)
    expect(graph.nodes.map((node) => node.id)).toEqual(["brief", "draft", "guide", "publish", "reviewer"])
    expect(graph.edges.map((edge) => [edge.from, edge.to])).toEqual([["brief", "draft"], ["draft", "guide"], ["guide", "reviewer"], ["reviewer", "publish"]])
    const picture = Agentflow.type.draw(sample)
    expect(picture.marks.filter((mark) => mark.id.startsWith("node:reviewer:dot:")).length).toBe(3)
    expect(Type.problems(Agentflow.type, sample)).toEqual([])
  })

  it("names in each mark's `of`, and each line's `joins`, the step, flow or line of the model it draws, past a line it leaves out", () => {
    // The line from `check` back to itself is hidden with its collapsed flow, so the first line drawn is the model's second.
    const model: Agentflow.Model = { ...sample, lines: [again("check"), ...sample.lines] }
    const marks = new Map(Agentflow.type.draw(model).marks.map((mark) => [mark.id, mark] as const))
    const ids = ["node:brief", "node:publish", "node:publish:label", "node:reviewer", "node:reviewer:dot:0", "frame:writer", "edge:brief>draft", "edge:reviewer>publish:label"]
    expect(ids.map((id) => marks.get(id)?.of)).toEqual([["steps", 0], ["steps", 4], ["steps", 4, "label"], ["flows", 1], ["flows", 1], ["flows", 0], ["lines", 1], ["lines", 4, "label"]])
    // A line joins the step or the collapsed flow at each of its ends.
    expect(marks.get("edge:reviewer>publish")?.joins).toEqual([["flows", 1], ["steps", 4]])
  })

  it("gives each kind of step its own tone and each line its meaning", () => {
    const picture = Agentflow.type.draw(sample)
    const stroke = (id: string) => picture.marks.find((mark) => mark.id === id)?.stroke
    expect(stroke("node:brief")).not.toBe(stroke("node:draft"))
    const lines = picture.marks.filter((mark) => mark.role === "line")
    expect(lines.some((mark) => mark.dash === "dotted")).toBe(true)
  })

  it("keeps between two steps, across and down, the room of the words drawn on their line, with an icon the page draws as without, as a flowchart keeps it", () => {
    const icons = (code: string) => (code === "fa:fa-car" ? { path: "M0 0h24v24H0z" } : undefined)
    // The gap between the two steps, side by side or one over the other, less the pill drawn on the line between them.
    const spare = (direction: "LR" | "TB", said: string, options?: Type.Drawing): number => {
      const marks = Agentflow.type.draw(Result.getOrThrow(Mermaid.Agentflow.decode(`agentflow-beta ${direction}\n  a["Client"]@{ shape: task }\n  b["Server"]@{ shape: task }\n  a -- "${said}" --> b\n`)), options).marks
      const box = (id: string) => {
        const shape = marks.find((mark) => mark.id === id)?.shape
        return shape?.type === "box" ? shape : { x: Number.NaN, y: Number.NaN, width: Number.NaN, height: Number.NaN }
      }
      const [a, b, pill] = [box("node:a"), box("node:b"), box("edge:a>b:label")]
      return direction === "TB" ? b.y - (a.y + a.height) - pill.height : b.x - (a.x + a.width) - pill.width
    }
    for (const direction of ["LR", "TB"] as const) {
      const plain = spare(direction, "Drives the parcel")
      // With an icon, its words on one line, and wrapped onto two as the drawing wraps them. Before, the flow kept the
      // room of the text, the icon's name left out, so the wrapped words left 92 across and 95 down where plain words leave 96.
      const iconed = ["fa:fa-car Drives the parcel", "fa:fa-car Drives the parcel from the depot to the door"]
      for (const said of iconed) expect(spare(direction, said, { icons }), `${direction}: ${said}`).toBe(plain)
    }
  })

  it("sets a line's words by the page's measure and icons, in the room they take by them, as a flowchart does", () => {
    // Every letter 10 wide, and an icon as a path: neither is what a drawing gets with no options.
    const options: Type.Drawing = { measure: TestFont.fixed(10).measure, icons: () => ({ path: "M0 0h24v24H0z" }) }
    const model = (said: string) => Result.getOrThrow(Mermaid.Agentflow.decode(`agentflow-beta LR\n  a["Client"]@{ shape: task }\n  b["Server"]@{ shape: task }\n  a -- "${said}" --> b\n`))
    const boxOf = (marks: ReadonlyArray<Mark.Mark>, id: string) => {
      const shape = marks.find((mark) => mark.id === id)?.shape
      return shape?.type === "box" ? shape : { x: Number.NaN, y: Number.NaN, width: Number.NaN, height: Number.NaN }
    }
    // The gap between the two steps less the pill on the line between them.
    const spare = (marks: ReadonlyArray<Mark.Mark>) => boxOf(marks, "node:b").x - (boxOf(marks, "node:a").x + boxOf(marks, "node:a").width) - boxOf(marks, "edge:a>b:label").width
    const marks = Agentflow.type.draw(model("fa:fa-car ships"), options).marks
    // " ships" is six letters with its space, so 60 wide by this measure, after an icon 1.25 times the words' 12. Before,
    // the agent flow set its words by the width table whatever the page measured by.
    expect(marks.find((mark) => mark.id === "edge:a>b:label")?.words?.width).toBe(60 + 12 * 1.25)
    expect(boxOf(marks, "edge:a>b:label").width).toBe(75 + 18)
    // And the flow keeps the room of those words between the steps, as it keeps plain words' with no options.
    expect(spare(marks)).toBe(spare(Agentflow.type.draw(model("Drives the parcel")).marks))
  })

  it("says the flow in words", () => {
    const words = Agentflow.type.describe(sample)
    expect(words).toContain("Drafting Agent")
    expect(words).toContain("Tone of voice (refdoc)")
    expect(words).toContain("Release brief then Drafting Agent")
    expect(words).toContain("Review Agent fails to Publish (no)")
  })
})
