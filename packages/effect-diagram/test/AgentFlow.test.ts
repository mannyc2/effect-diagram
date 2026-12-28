import { expect, layer } from "@effect/vitest"
import * as Testing from "effect-diagram/testing/text"
import { AgentFlow } from "effect-diagram/types/agentflow"
import type { Model_ as Model } from "effect-diagram/types/agentflow"
import { mermaid } from "effect-diagram/types/agentflow/mermaid"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as String from "effect/String"
import docs from "./corpus/agentflow-docs.json" with { type: "json" }
import { isPath, isRect, isText } from "./tags.ts"
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(AgentFlow, mermaid)
const reading = td.reading()
const read = (text: string) => {
  const { model, problems } = reading.succeed(text)
  return { model, problems: Array.map(problems, (p) => p.message) }
}
const write = td.writing().succeed
const draw = (model: Model, width = 1440) => td.drawing().succeedEffect(model, { width })
const laws = td.laws()

layer(Testing.TestTextMetrics.layer())("AgentFlow", (it) => {
  it.effect("passes every law", () => laws.verifyEffect())

  it.effect("the corpus law holds on Mermaid's 12 examples", () => laws.verifyCorpusEffect(docs, "agentflow", 12))

  it("reads steps where the first flow to close names them, connectors, meta, folds and every line", () => {
    const { model: m, problems } = read(`---
config:
  agentflow:
    nodeSpacing: 70
---
agentflow-beta LR
  connector api["Chat API"]
  api@{ protocol: "http" }
  ask["Question"]@{ shape: input }:::warm
  flow team["Team"]
    direction TB
    plan["Plan"]@{ shape: decision }
    flow worker
      plan --> act["Act"]@{ shape: tool, connectorRef: "api.chat" }
    end
  end
  team@{ view: "collapsed", instruction: "Be brief" }
  global
    guide["Guide"]@{ shape: refdoc, owner: ops }
  end
  ask -- go --> plan
  act e1@--x|"retry"| plan
  act -.- guide
  e1@{ animate: true }
  class e1 warm
  style plan fill:#f96
  click ask "https://example.com"`)
    expect(m.steps).toEqual([
      { id: "api", label: "Chat API", kind: "connector", meta: { protocol: "http" } },
      { id: "ask", label: "Question", kind: "input", class: "warm" },
      { id: "plan", label: "Plan", kind: "decision", flow: "worker" },
      { id: "act", label: "Act", kind: "tool", meta: { connectorRef: "api.chat" }, flow: "worker" },
      { id: "guide", label: "Guide", kind: "refdoc", meta: { owner: "ops" }, flow: "global" }
    ])
    expect(m.flows).toEqual([
      { id: "team", label: "Team", collapsed: true, meta: { instruction: "Be brief" } },
      { id: "worker", parent: "team" },
      { id: "global", shared: true }
    ])
    expect(m.lines).toEqual([
      { from: "plan", to: "act" },
      { from: "ask", to: "plan", label: "go" },
      { from: "act", to: "plan", id: "e1", kind: "failure", label: "retry", class: "warm" },
      { from: "act", to: "guide", kind: "reference" }
    ])
    expect(m.layout).toEqual({
      direction: "LR",
      spacing: { node: 70 },
      rules: [{ _tag: "Group", group: "team", direction: "TB" }]
    })
    expect(m.look).toEqual({ rules: [{ when: { ids: ["steps/plan"] }, set: { fill: "#f96" } }] })
    expect(problems).toEqual(["animate on the line e1 is not kept", "click ask \"https://example.com\" is not kept"])
    // Written and read again, the same model: steps declared first, then the flows that hold them.
    const w = write(m)
    expect(w.problems).toEqual([])
    expect(read(w.text).model).toEqual(m)
    expect(w.text).toContain("config:\n  agentflow:\n    nodeSpacing: 70\n")
    expect(w.text).toContain(`agentflow-beta LR
  connector api["Chat API"]
  ask["Question"]@{ shape: input }`)
    expect(w.text).toContain("\n  api@{ protocol: \"http\" }\n")
    expect(w.text).toContain(`  flow team["Team"]
    direction TB
    flow worker
      plan
      act
    end
  end
  global
    guide
  end
  team@{ view: "collapsed", instruction: "Be brief" }
  plan --> act
  ask -->|"go"| plan
  act e1@--x|"retry"| plan`)
  })

  it.effect("draws a folded flow as one box that counts its steps, its lines to it, and reports what it hides", () =>
    Effect.gen(function*() {
      const { scene, problems } = yield* draw(read(docs[7] ?? "").model)
      expect(Array.map(problems, (p) => `${p.code} ${p.severity} ${p.at}`)).toEqual([
        "omitted warning /steps/validate",
        "omitted warning /steps/enrich",
        "omitted warning /lines/validate->enrich"
      ])
      const parts = new Set(Array.map(scene.marks, (k) => k.part))
      expect(
        Array.filter([...parts], (p): p is string => p !== undefined && !String.startsWith(p, "flows/intake")).sort()
      ).toEqual([
        "flows/output",
        "flows/processing",
        "lines/enrich->publish",
        "lines/receive->validate",
        "steps/publish",
        "steps/receive"
      ])
      const said = Array.flatMap(
        scene.marks,
        (k) => (isText(k) && k.part === "flows/processing" ? k.lines : [])
      )
      expect(said).toEqual(["Processing", "2 steps"])
    }))

  it.effect("a layout rule may name a step or a line that a folded flow hides: each is a part, so nothing is said", () =>
    Effect.gen(function*() {
      const { model } = read(docs[7] ?? "")
      const rules = [{ _tag: "Size", targets: ["receive", "validate", "lines/validate->enrich"], width: 200 }] as const
      const { problems } = yield* td.drawing().succeedEffect(model, { width: 1440, layout: { rules } })
      expect(Array.filter(problems, (p) => String.startsWith(p.at, "/layout"))).toEqual([])
    }))

  it.effect("stacks a rank too wide for 390 px in one column, its lines beside it, every word kept", () =>
    Effect.gen(function*() {
      const { scene, problems } = yield* draw(
        read(`agentflow-beta TB
  brief["Release brief"]@{ shape: input }
  draft["Draft the notes"]@{ shape: task }
  check["Check the claims"]@{ shape: task }
  publish["Publish the notes"]@{ shape: action }
  search["changelog_search"]@{ shape: tool }
  tone["Tone of voice guide"]@{ shape: refdoc }
  people["Contributor list"]@{ shape: refdoc }
  issues["Issue tracker"]@{ shape: tool }
  brief --> draft --> check --> publish
  brief --> search
  brief --> tone
  brief --> people
  brief --> issues`).model,
        390
      )
      expect(scene.fit.form).toBe("stacked")
      expect(scene.width * scene.fit.scale).toBeLessThanOrEqual(390)
      expect(Array.filter(problems, (p) => p.severity !== "info")).toEqual([])
      const boxes = Array.filter(Array.filter(scene.marks, isRect), (m) => m.role === "node")
      const middles = Array.map(boxes, (m) => m.x + m.width / 2)
      expect(Number.ReducerMax.combineAll(middles) - Number.ReducerMin.combineAll(middles)).toBeLessThan(2)
      const right = Number.ReducerMax.combineAll(Array.map(boxes, (m) => m.x + m.width))
      const xs = Array.flatMap(
        scene.marks,
        (m) =>
          isPath(m) && m.role === "edge"
            ? Array.filter(m.outline.contours[0]?.points ?? [], (_, i) => i % 2 === 0)
            : []
      )
      expect(Number.ReducerMax.combineAll(xs)).toBeGreaterThan(right)
      const drawn = Array.flatMap(
        scene.marks,
        (m) => (isText(m) ? String.split(Array.join(m.lines, " "), /\s+/) : [])
      )
      for (
        const word of String.split(
          "Release brief Draft the notes Check claims Publish changelog_search Tone of voice guide Contributor list Issue tracker",
          " "
        )
      ) expect(drawn).toContain(word)
    }))

  it.effect("stacks flows joined to nothing one under another at 390 px, each flow's steps in its column", () =>
    Effect.gen(function*() {
      // Anthropic's five workflows, three of them here: side by side at 390 they needed 970 px, scrolling.
      const { scene, problems } = yield* draw(
        read(`agentflow-beta
  flow chaining["Prompt chaining"]
    c1["LLM Call 1"]
    gate["Gate"]@{ shape: decision }
    c2["LLM Call 2"]
  end
  flow parallel["Parallelization"]
    p1["LLM Call 1"]
    p2["LLM Call 2"]
    aggregator["Aggregator"]
  end
  flow evaluation["Evaluator-optimizer"]
    generator["LLM Call Generator"]
    evaluator["LLM Call Evaluator"]
  end
  c1 --> gate -- Pass --> c2
  p1 --> aggregator
  p2 --> aggregator
  generator -- Solution --> evaluator
  evaluator -- "Rejected + Feedback" --> generator`).model,
        390
      )
      expect(scene.fit.form).toBe("stacked")
      expect(scene.width * scene.fit.scale).toBeLessThanOrEqual(390)
      expect(Array.filter(problems, (p) => p.severity !== "info")).toEqual([])
      const flows = Array.map(
        ["chaining", "parallel", "evaluation"],
        (id) => Option.getOrUndefined(Array.findFirst(scene.marks, (m) => m.id === `flows/${id}` && isRect(m)))
      )
      const boxes = Array.map(flows, (m) => (isRect(m) ? m : { x: 0, y: 0, width: 0, height: 0 }))
      expect(Array.map(boxes, (b, i) => i === 0 || b.y >= (boxes[i - 1]?.y ?? 0) + (boxes[i - 1]?.height ?? 0)))
        .toEqual([
          true,
          true,
          true
        ])
    }))
})
