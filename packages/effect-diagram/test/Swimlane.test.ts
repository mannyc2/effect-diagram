import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import type * as Layout from "effect-diagram/Layout"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import { Model as SwimlaneModel, Swimlane } from "effect-diagram/types/swimlane"
import type { Model_ as Model } from "effect-diagram/types/swimlane"
import { mermaid } from "effect-diagram/types/swimlane/mermaid"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import docs from "./corpus/swimlane-docs.json" with { type: "json" }

const isModel = Schema.is(SwimlaneModel)
const read = (text: string): Model => {
  const r = Mermaid.read([mermaid])(text)
  if (Result.isFailure(r)) throw new Error(JSON.stringify(r.failure.reason))
  if (!isModel(r.success.model)) throw new Error("reads to a model the type refuses")
  return r.success.model
}
const draw = (model: Model, width = 1440) =>
  Effect.runSync(Diagram.draw(Swimlane)(model, { width }).pipe(Effect.provide(Testing.fixedText())))

describe("Swimlane", () => {
  it.effect("passes every law", () =>
    Effect.gen(function*() {
      // An invisible line (`~~~`) only spaces its ends, as flowchart's does: fitSound expects no mark for it.
      const invisible = (id: string, model: Model) =>
        model.edges.some((e) =>
          e.line === "invisible" && [e.id, `${e.from}->${e.to}`].includes(id.replace(/#\d+$/, ""))
        )
      const results = yield* Testing.laws(Swimlane, {
        drawn: (part, model) => !(part.collection === "edges" && isModel(model) && invisible(part.id, model))
      })
      expect(results.filter((r) => !r.ok).map((r) => `${r.law}: ${r.message}`)).toEqual([])
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("the corpus law holds on Mermaid's 13 examples", () =>
    Effect.gen(function*() {
      const result = yield* Testing.corpus(mermaid, docs.map((text, i) => ({ name: `swimlane #${i}`, text })))
      expect(result).toEqual({ law: "corpus", ok: true, held: 13, total: 13 })
    }))

  it("reads flowchart's lines under its header, the subgraphs as lanes", () => {
    const m = read(`swimlane-beta LR
  subgraph sales [Sales team]
    lead[Qualify lead]
  end
  subgraph Finance
    review{Ready?}
  end
  loose((Loose))
  lead -->|ok| review --> loose
  classDef hot fill:#f96
  class review hot`)
    expect(m.groups).toEqual([{ id: "sales", label: "Sales team" }, { id: "Finance" }])
    expect(m.nodes).toEqual([
      { id: "lead", label: "Qualify lead", group: "sales" },
      { id: "review", label: "Ready?", shape: "diamond", group: "Finance", class: "hot" },
      { id: "loose", label: "Loose", shape: "circle" }
    ])
    expect(m.edges).toEqual([{ from: "lead", to: "review", label: "ok" }, { from: "review", to: "loose" }])
    expect(m.layout).toEqual({ direction: "LR" })
  })

  it("draws each lane a band across the drawing, its nodes in it, and reports what does not fit", () => {
    const across = (m: Model, axis: "x" | "y") => {
      const { scene, problems } = draw(m)
      expect(problems).toEqual([])
      const box = (id: string) => Scene.bounds(scene.marks.filter((k) => k.id === id))
      const [at, size] = axis === "y" ? (["y", "height"] as const) : (["x", "width"] as const)
      const lanes = (m.groups ?? []).map((g) => box(`groups/${g.id}`))
      // Bands in the groups' order, apart, and each node inside its own.
      lanes.forEach((b, i) => expect(b[at]).toBeGreaterThan((lanes[i - 1]?.[at] ?? -1) + (lanes[i - 1]?.[size] ?? 0)))
      for (const n of m.nodes) {
        const [b, lane] = [box(`nodes/${n.id}`), lanes[(m.groups ?? []).findIndex((g) => g.id === n.group)]]
        expect(b[at] >= (lane?.[at] ?? 0) && b[at] + b[size] <= (lane?.[at] ?? 0) + (lane?.[size] ?? 0)).toBe(true)
      }
      return lanes
    }
    // Rows for LR, as long as the drawing; columns for TB.
    const rows = across(read(docs[9] ?? ""), "y")
    expect(new Set(rows.map((b) => `${b.x} ${b.width}`)).size).toBe(1)
    const columns = across(read(docs[10] ?? ""), "x")
    expect(new Set(columns.map((b) => `${b.y} ${b.height}`)).size).toBe(1)
    const told = ["lossy", "form-changed", "wrapped", "moved-label", "text-floor"]
    const found = [390, 768, 1440].flatMap((width) =>
      docs.flatMap((text, i) =>
        draw(read(text), width).problems.filter((p) => !told.includes(p.code)).map((p) => `#${i}@${width} ${p.code}`)
      )
    )
    // At 390 px seven drawings whose author holds their direction scroll, reported (today's draws them 640 to 1,595 px
    // wide with no warning).
    expect(found).toEqual([0, 1, 2, 8, 9, 10, 12].map((i) => `#${i}@390 scrolls`))
  })

  it("says unmet a rule that places a lane, or one that relates parts of two lanes across the flow", () => {
    const m = read(docs[9] ?? "")
    const rules: ReadonlyArray<Layout.Rule> = [
      { _tag: "Align", targets: ["Applicant", "screen"], axis: "x" },
      { _tag: "Align", targets: ["apply", "screen"], axis: "y" }
    ]
    const { problems } = draw({ ...m, layout: { ...m.layout, rules } })
    expect(problems.filter((p) => p.code === "unmet").map((p) => p.at)).toEqual(["/layout/rules/0", "/layout/rules/1"])
  })

  it("writes what it reads", () => {
    const text = `swimlane-beta TB
  accDescr: who does what
  subgraph buyer [The buyer]
    pick([Pick])
    pay[Pay]
  end
  subgraph store
    ship[[Ship]]
  end
  pick --> pay -->|"paid"| ship
  class ship hot
  classDef hot fill:#f96
  style pay stroke:#000`
    const m = read(text)
    const written = Mermaid.write(mermaid)(m)
    expect(written.problems).toEqual([])
    expect(written.text.startsWith("swimlane-beta TB")).toBe(true)
    expect(read(written.text)).toEqual(m)
  })
})
