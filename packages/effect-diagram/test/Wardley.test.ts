import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Testing from "effect-diagram/testing"
import { Wardley } from "effect-diagram/types/wardley"
import type { Model_ as Model } from "effect-diagram/types/wardley"
import { mermaid } from "effect-diagram/types/wardley/mermaid"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import docs from "./corpus/wardley-docs.json" with { type: "json" }

const read = (text: string) => Mermaid.read([mermaid])(text).pipe(Result.getOrThrow)
const model = (text: string) => read(text).model as Model
const draw = (m: Model, width = 1440) =>
  Effect.runSync(Diagram.draw(Wardley)(m, { width }).pipe(Effect.provide(Testing.fixedText())))

describe("Wardley", () => {
  it.effect("passes every law", () =>
    Effect.gen(function*() {
      const results = yield* Testing.laws(Wardley)
      expect(results.filter((r) => !r.ok).map((r) => `${r.law}: ${r.message}`)).toEqual([])
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("the corpus law holds on Mermaid's 19 examples", () =>
    Effect.gen(function*() {
      const examples = docs.map((text, i) => ({ name: `wardley #${i}`, text }))
      expect(yield* Testing.corpus(mermaid, examples)).toEqual({ law: "corpus", ok: true, held: 19, total: 19 })
    }))

  it("reads places as fractions or percentages, labels, sourcing, inertia, pipelines and links with flows", () => {
    const m = model(`wardley-beta
title Tea
anchor Business [0.95, 63]
component Cup of Tea [0.79, 0.61] label [-50, 10] (build) (inertia)
component "Kettle" [0.43, 0.35]
pipeline Kettle {
  component Electric [0.6]
}
Business -> Cup of Tea
Cup of Tea +> Kettle
Kettle +'heat'<> Business
Kettle -.-> Business ; spare
evolve Kettle 0.62
note "Standardising" [0.3, 0.8]
annotation 2,[0.5, 0.5] "Layer"
annotations [0.1, 0.2]
accelerator Open source [0.4, 0.6]
deaccelerator "Inertia" [0.2, 0.3]`)
    expect(m.title).toBe("Tea")
    expect(m.nodes.map((n) => [n.id, n.label, n.kind, n.visibility, n.evolution, n.pipeline])).toEqual([
      ["Business", undefined, "anchor", 95, 63, undefined],
      ["Cup_of_Tea", "Cup of Tea", undefined, 79, 61, undefined],
      ["Kettle", undefined, undefined, 43, 35, undefined],
      ["Kettle_Electric", "Electric", undefined, 43, 60, "Kettle"]
    ])
    expect(m.nodes[1]).toMatchObject({ labelOffset: { x: -50, y: 10 }, sourcing: "build", inertia: true })
    expect(m.nodes[2]?.evolve).toBe(62)
    expect(m.links).toEqual([
      { from: "Business", to: "Cup_of_Tea" },
      { from: "Cup_of_Tea", to: "Kettle", flow: "forward" },
      { from: "Kettle", to: "Business", label: "heat", flow: "bidirectional" },
      { from: "Kettle", to: "Business", dashed: true, label: "spare" }
    ])
    expect(m.notes).toEqual([{ text: "Standardising", visibility: 30, evolution: 80 }])
    expect(m.annotations).toEqual([{ number: 2, visibility: 50, evolution: 50, text: "Layer" }])
    expect(m.annotationsAt).toEqual({ visibility: 10, evolution: 20 })
    expect(m.forces).toEqual([
      { name: "Open source", visibility: 40, evolution: 60 },
      { name: "Inertia", visibility: 20, evolution: 30, slows: true }
    ])
    const { text } = Mermaid.write(mermaid)(m)
    expect(read(text).model).toEqual(m)
  })

  it("refuses a place past 100 and drops a link to no node, saying so", () => {
    const bad = Mermaid.read([mermaid])("wardley-beta\ncomponent A [1.5, 120]")
    expect(Result.isFailure(bad) && JSON.stringify(bad.failure)).toContain("percentage")
    const r = read("wardley-beta\ncomponent A [0.5, 0.5]\nA -> Nowhere")
    expect((r.model as Model).links).toEqual([])
    expect(r.problems.map((p) => p.code)).toContain("omitted")
  })

  it("draws dots, a pipeline's square on its box, arrowheads for flow and the evolve arrow, and narrows the plot", () => {
    const m = model(docs[0] ?? "")
    const wide = draw(m)
    expect(wide.scene.marks.some((k) => k.part === "nodes/Kettle" && k.role === "node")).toBe(true)
    expect(wide.scene.marks.some((k) => k.id === "nodes/Kettle#evolve")).toBe(true)
    const narrow = draw(m, 390).scene
    expect(narrow.width).toBeLessThanOrEqual(390)
    const flows = draw(model("wardley-beta\ncomponent A [0.8, 0.2]\ncomponent B [0.2, 0.8]\nA +<> B")).scene
    expect(flows.marks.filter((k) => k.part === "links/A->B").map((k) => k.id)).toEqual([
      "links/A->B",
      "links/A->B#head",
      "links/A->B#tail"
    ])
  })
})
