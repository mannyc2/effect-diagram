import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Testing from "effect-diagram/testing"
import { AgentFlow, Model as AgentFlowModel } from "effect-diagram/types/agentflow"
import type { Model_ as Model } from "effect-diagram/types/agentflow"
import { mermaid } from "effect-diagram/types/agentflow/mermaid"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import docs from "./corpus/agentflow-docs.json" with { type: "json" }

const isModel = Schema.is(AgentFlowModel)
const read = (text: string) => {
  const r = Mermaid.read([mermaid])(text)
  if (Result.isFailure(r)) throw new Error(JSON.stringify(r.failure.reason))
  if (!isModel(r.success.model)) throw new Error("reads to a model the type refuses")
  return { model: r.success.model, problems: r.success.problems.map((p) => p.message) }
}
const draw = (model: Model, width = 1440) =>
  Effect.runSync(Diagram.draw(AgentFlow)(model, { width }).pipe(Effect.provide(Testing.fixedText())))

describe("AgentFlow", () => {
  it.effect("passes every law", () =>
    Effect.gen(function*() {
      const results = yield* Testing.laws(AgentFlow)
      expect(results.filter((r) => !r.ok).map((r) => `${r.law}: ${r.message}`)).toEqual([])
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("the corpus law holds on Mermaid's 12 examples", () =>
    Effect.gen(function*() {
      const result = yield* Testing.corpus(mermaid, docs.map((text, i) => ({ name: `agentflow #${i}`, text })))
      expect(result).toEqual({ law: "corpus", ok: true, held: 12, total: 12 })
    }))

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
    expect(problems).toEqual(["animate on the line e1 is not kept", "click lines are not kept"])
    // Written and read again, the same model: steps declared first, then the flows that hold them.
    const w = Mermaid.write(mermaid)(m)
    expect(w.problems).toEqual([])
    expect(read(w.text).model).toEqual(m)
    expect(w.text).toContain("config:\n  agentflow:\n    nodeSpacing: 70\n")
    expect(w.text).toContain(`agentflow-beta LR
  connector api["Chat API"]
  api@{ protocol: "http" }
  ask["Question"]@{ shape: input }`)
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

  it("draws a folded flow as one box that counts its steps, its lines to it, and reports what it hides", () => {
    const { scene, problems } = draw(read(docs[7] ?? "").model)
    expect(problems.map((p) => `${p.code} ${p.severity} ${p.at}`)).toEqual([
      "omitted warning /steps/validate",
      "omitted warning /steps/enrich",
      "omitted warning /lines/validate->enrich"
    ])
    const parts = new Set(scene.marks.map((k) => k.part))
    expect([...parts].filter((p) => p !== undefined && !p.startsWith("flows/intake")).sort()).toEqual([
      "flows/output",
      "flows/processing",
      "lines/enrich->publish",
      "lines/receive->validate",
      "steps/publish",
      "steps/receive"
    ])
    const said = scene.marks.flatMap((k) => (k._tag === "Text" && k.part === "flows/processing" ? k.lines : []))
    expect(said).toEqual(["Processing", "2 steps"])
  })

  it("stacks a rank too wide for 390 px in one column, its lines beside it, every word kept", () => {
    const { scene, problems } = draw(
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
    expect(problems.filter((p) => p.severity !== "info")).toEqual([])
    const boxes = scene.marks.filter((m) => m._tag === "Rect" && m.role === "node")
    const middles = boxes.map((m) => (m._tag === "Rect" ? m.x + m.width / 2 : 0))
    expect(Math.max(...middles) - Math.min(...middles)).toBeLessThan(2)
    const right = Math.max(...boxes.map((m) => (m._tag === "Rect" ? m.x + m.width : 0)))
    const xs = scene.marks.flatMap((m) =>
      m._tag === "Path" && m.role === "edge" ? m.outline.points.filter((_, i) => i % 2 === 0) : []
    )
    expect(Math.max(...xs)).toBeGreaterThan(right)
    const drawn = scene.marks.flatMap((m) => (m._tag === "Text" ? m.lines.join(" ").split(/\s+/) : []))
    for (
      const word
        of "Release brief Draft the notes Check claims Publish changelog_search Tone of voice guide Contributor list Issue tracker"
          .split(" ")
    ) expect(drawn).toContain(word)
  })

  it("stacks flows joined to nothing one under another at 390 px, each flow's steps in its column", () => {
    // Anthropic's five workflows, three of them here: side by side at 390 they needed 970 px, scrolling.
    const { scene, problems } = draw(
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
    expect(problems.filter((p) => p.severity !== "info")).toEqual([])
    const flows = ["chaining", "parallel", "evaluation"].map((id) =>
      scene.marks.find((m) => m.id === `flows/${id}` && m._tag === "Rect")
    )
    const boxes = flows.map((m) => (m?._tag === "Rect" ? m : { x: 0, y: 0, width: 0, height: 0 }))
    expect(boxes.map((b, i) => i === 0 || b.y >= (boxes[i - 1]?.y ?? 0) + (boxes[i - 1]?.height ?? 0))).toEqual([
      true,
      true,
      true
    ])
  })
})
