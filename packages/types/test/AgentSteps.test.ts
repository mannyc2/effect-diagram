/**
 * An agent flow's statements: what each Mermaid line makes of a step, a flow and the lines between them, how each is
 * written back, and what a collapsed flow is drawn as.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Testing from "@effect-diagram/testing/testing/text"
import { AgentFlow } from "@effect-diagram/types/types/agentflow"
import { mermaid } from "@effect-diagram/types/types/agentflow/mermaid"
import { describe, expect, it, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Order from "effect/Order"
import * as String from "effect/String"
import { isText } from "./tags.ts"
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(AgentFlow, mermaid)
const read = td.reading().all
const write = td.writing().succeed
const { lines } = TestDiagram.Asserts

type Step = AgentFlow["steps"][number]
type Flow = NonNullable<AgentFlow["flows"]>[number]
type Line = AgentFlow["lines"][number]
const said = (text: string) => Array.map(read(`agentflow-beta\n${text}`).problems, (p) => [p.code, p.message])

describe("a line in Mermaid's agentflow-beta", () => {
  const cases: ReadonlyArray<readonly [line: string, more: Omit<Line, "from" | "to">, written?: string]> = [
    ["a --> b", {}],
    ["a ---> b", {}, "a --> b"],
    ["a -.-> b", {}, "a --> b"],
    ["a ==> b", {}, "a --> b"],
    ["a -.- b", { kind: "reference" }],
    ["a -..- b", { kind: "reference" }, "a -.- b"],
    ["a --x b", { kind: "failure" }],
    ["a -.-x b", { kind: "failure" }, "a --x b"],
    ["a -->|\"then\"| b", { label: "then" }],
    ["a -->|then go| b", { label: "then go" }, "a -->|\"then go\"| b"],
    ["a -- then --> b", { label: "then" }, "a -->|\"then\"| b"],
    ["a -- \"then\" --x b", { label: "then", kind: "failure" }, "a --x|\"then\"| b"],
    ["a -.-|\"reads\"| b", { label: "reads", kind: "reference" }],
    ["a e1@--> b", { id: "e1" }],
    ["a e1@--x|\"no\"| b", { id: "e1", kind: "failure", label: "no" }]
  ]
  for (const [line, more, written = line] of cases) {
    it(`${line} is read as it says, and written so that it reads the same`, () => {
      const model: AgentFlow = { steps: [{ id: "a" }, { id: "b" }], lines: [{ from: "a", to: "b", ...more }] }
      expect(read(`agentflow-beta\n${line}`)).toEqual({ model, problems: [] })
      const { problems, text } = write(model)
      expect(problems).toEqual([])
      expect(lines(text)).toContain(written)
      expect(read(text)).toEqual({ model, problems: [] })
    })
  }

  it("goes on from step to step, each with what is said of it there", () => {
    const { model, problems } = read("agentflow-beta\na[\"One\"] --> b@{ shape: tool } --x c")
    expect(problems).toEqual([])
    expect(model).toEqual({
      steps: [{ id: "a", label: "One" }, { id: "b", kind: "tool" }, { id: "c" }],
      lines: [{ from: "a", to: "b" }, { from: "b", to: "c", kind: "failure" }]
    })
  })

  it("loses what is said of it, and says so by its keys", () => {
    expect(said("a e1@--> b\ne1@{ animate: true, speed: fast }")).toEqual([
      ["lossy", "animate, speed on the line e1 is not kept"]
    ])
  })
})

describe("a step in Mermaid's agentflow-beta", () => {
  const cases: ReadonlyArray<readonly [line: string, step: Step]> = [
    ["a", { id: "a" }],
    ["a[\"Plan it\"]", { id: "a", label: "Plan it" }],
    ["a[Plan it]", { id: "a", label: "Plan it" }],
    ["a@{ label: \"Plan it\" }", { id: "a", label: "Plan it" }],
    ["a@{ shape: task }", { id: "a", kind: "task" }],
    ["a@{ shape: tool }", { id: "a", kind: "tool" }],
    ["a@{ shape: input }", { id: "a", kind: "input" }],
    ["a@{ shape: decision }", { id: "a", kind: "decision" }],
    ["a@{ shape: refdoc }", { id: "a", kind: "refdoc" }],
    ["a@{ shape: action }", { id: "a", kind: "action" }],
    ["a@{ shape: tool, params: \"q\", returns: \"list\" }", {
      id: "a",
      kind: "tool",
      meta: { params: "q", returns: "list" }
    }],
    ["connector a", { id: "a", kind: "connector" }],
    ["connector a[\"Mail\"]", { id: "a", label: "Mail", kind: "connector" }],
    ["connector a\na@{ protocol: \"http\" }", { id: "a", kind: "connector", meta: { protocol: "http" } }]
  ]
  for (const [line, step] of cases) {
    it(`${line} is read as it says, and reads the same when written`, () => {
      const model: AgentFlow = { steps: [step], lines: [] }
      expect(read(`agentflow-beta\n${line}`)).toEqual({ model, problems: [] })
      const { problems, text } = write(model)
      expect([problems, read(text)]).toEqual([[], { model, problems: [] }])
    })
  }

  it("of a shape that is no kind is a task, and that is said", () => {
    expect(read("agentflow-beta\na@{ shape: star }").model?.steps).toEqual([{ id: "a" }])
    expect(said("a@{ shape: star }")).toEqual([["lossy", "the shape star of a is drawn as a task"]])
  })
})

describe("a flow in Mermaid's agentflow-beta", () => {
  const cases: ReadonlyArray<readonly [name: string, text: string, flow: Flow]> = [
    ["with a name", "flow f[\"Team\"]\na\nend", { id: "f", label: "Team" }],
    ["collapsed", "flow f\na\nend\nf@{ view: \"collapsed\" }", { id: "f", collapsed: true }],
    ["of another view, kept as it is written", "flow f\na\nend\nf@{ view: \"open\" }", {
      id: "f",
      meta: { view: "open" }
    }],
    ["told what to do, a shape being none of its own", "flow f\na\nend\nf@{ instruction: \"go\", shape: \"tool\" }", {
      id: "f",
      meta: { instruction: "go", shape: "tool" }
    }]
  ]
  for (const [name, text, flow] of cases) {
    it(`${name} is read as it says, and reads the same when written`, () => {
      const model: AgentFlow = { steps: [{ id: "a", flow: "f" }], flows: [flow], lines: [] }
      expect(read(`agentflow-beta\n${text}`)).toEqual({ model, problems: [] })
      const { problems, text: written } = write(model)
      expect([problems, read(written)]).toEqual([[], { model, problems: [] }])
    })
  }

  it("shared by all is one, however many blocks add to it", () => {
    const { model, problems } = read("agentflow-beta\nglobal\na\nend\nflow f\nb\nend\nglobal\nc\nend")
    expect(problems).toEqual([])
    expect(model).toEqual({
      steps: [{ id: "a", flow: "global" }, { id: "b", flow: "f" }, { id: "c", flow: "global" }],
      flows: [{ id: "global", shared: true }, { id: "f" }],
      lines: []
    })
    expect(model && read(write(model).text).model?.flows).toEqual(model?.flows)
  })

  it("in a flow has it as its parent", () => {
    const { model } = read("agentflow-beta\nflow f\nflow g\na\nend\nb\nend")
    expect([model?.flows, model?.steps]).toEqual([
      [{ id: "f" }, { id: "g", parent: "f" }],
      [{ id: "a", flow: "g" }, { id: "b", flow: "f" }]
    ])
  })
})

describe("an agent flow's alt text", () => {
  it("names its flows, or its steps when it has none", () => {
    const steps = [{ id: "a", label: "Plan" }, { id: "b" }]
    expect(Diagram.describe(AgentFlow, { steps, lines: [{ from: "a", to: "b" }] })).toBe(
      "An agent flow of 2 steps and 1 line: Plan; b."
    )
    expect(Diagram.describe(AgentFlow, { steps, flows: [{ id: "f", label: "Team" }], lines: [] })).toBe(
      "An agent flow of 2 steps and 0 lines in 1 flow: Team."
    )
  })
})

layer(Testing.TestTextMetrics.layer())("an agent flow drawn", (it) => {
  const draw = (model: AgentFlow) =>
    Effect.map(td.drawing().succeedEffect(model, { width: 1440 }), ({ scene }) => scene)
  const words = (scene: Scene.Scene, part: string) =>
    Array.flatMap(scene.marks, (m) => (isText(m) && m.part === part ? m.lines : []))
  const parts = (scene: Scene.Scene, coll: string) =>
    Array.dedupe(
      Array.flatMap(
        scene.marks,
        ({ part }) => (part !== undefined && String.startsWith(`${coll}/`)(part) ? [part] : [])
      )
    )

  it.effect("a collapsed flow says how many steps it holds, those of the flows in it with them", () =>
    Effect.gen(function*() {
      const scene = yield* draw({
        steps: [{ id: "a", flow: "f" }, { id: "b", flow: "g" }, { id: "c", flow: "h" }, { id: "d" }],
        flows: [{ id: "f", collapsed: true }, { id: "g", parent: "f" }, { id: "h", collapsed: true }],
        lines: [{ from: "a", to: "d" }, { from: "c", to: "d" }]
      })
      expect([words(scene, "flows/f"), words(scene, "flows/h")]).toEqual([["f", "2 steps"], ["h", "1 step"]])
      expect(parts(scene, "steps")).toEqual(["steps/d"])
      expect(Array.sort(parts(scene, "flows"), Order.String)).toEqual(["flows/f", "flows/h"])
      expect(Array.sort(parts(scene, "lines"), Order.String)).toEqual(["lines/a->d", "lines/c->d"])
    }))

  it.effect("one collapsed inside a collapsed one is not drawn: the outermost stands for both", () =>
    Effect.gen(function*() {
      const scene = yield* draw({
        steps: [{ id: "a", flow: "g" }, { id: "b" }],
        flows: [{ id: "f", collapsed: true }, { id: "g", parent: "f", collapsed: true }],
        lines: [{ from: "a", to: "b" }]
      })
      expect(parts(scene, "flows")).toEqual(["flows/f"])
      expect(words(scene, "flows/f")).toEqual(["f", "1 step"])
    }))

  it.effect("one collapsed inside an open one is a box in it", () =>
    Effect.gen(function*() {
      const scene = yield* draw({
        steps: [{ id: "a", flow: "g" }, { id: "b", flow: "f" }],
        flows: [{ id: "f" }, { id: "g", parent: "f", collapsed: true }],
        lines: [{ from: "a", to: "b" }]
      })
      const [outer, inner] = Array.map(["flows/f", "flows/g"], (id) => TestDiagram.Asserts.box(scene, id))
      expect(parts(scene, "steps")).toEqual(["steps/b"])
      expect(outer && inner && outer.x < inner.x && outer.x + outer.width > inner.x + inner.width).toBe(true)
    }))

  it.effect("only what reads is dotted, and it has no head; what follows and what fails have one", () =>
    Effect.gen(function*() {
      const scene = yield* draw({
        steps: [{ id: "a" }, { id: "b" }],
        lines: [
          { id: "plain", from: "a", to: "b" },
          { id: "next", from: "a", to: "b", kind: "sequence" },
          { id: "reads", from: "a", to: "b", kind: "reference" },
          { id: "fails", from: "a", to: "b", kind: "failure" }
        ]
      })
      const of = (id: string) => [
        Array.some(scene.marks, (m) => m.id === `lines/${id}` && m.paint?.dash !== undefined),
        Array.some(scene.marks, (m) => m.id === `lines/${id}#head0`)
      ]
      expect(Array.map(["plain", "next", "reads", "fails"], of)).toEqual([
        [false, true],
        [false, true],
        [true, false],
        [false, true]
      ])
    }))
})
