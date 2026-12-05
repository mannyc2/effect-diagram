import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Scene from "effect-diagram/Scene"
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

  it("sets each label clear of every link and the axes, or says it could not", () => {
    // The docs character's value chain, whose labels at 390 px crossed links and the visibility axis unsaid.
    const chain = model(`wardley-beta
anchor Reader [0.95, 0.5]
component Docs page [0.8, 0.1]
component Character [0.65, 0.1]
component Score [0.5, 0.1]
component effect-diagram [0.35, 0.3]
component Effect UI [0.5, 0.3]
component Browser [0.2, 0.85]
Reader -> Docs page
Docs page -> Character
Character -> Score
Character -> Effect UI
Character -> effect-diagram
Score -> effect-diagram
Effect UI -> Browser
effect-diagram -> Browser`)
    // A label's halo covers a line where one of the points 1 px apart inside it lies on the line.
    const covered = (scene: Scene.Scene, back: Scene.Mark) => {
      const b = Scene.bounds([back])
      const lines = scene.marks.filter((k) => (k.role === "edge" && !k.id.includes("#")) || k.id === "axis")
      for (let x = b.x + 1; x <= b.x + b.width - 1; x += 1) {
        for (let y = b.y + 1; y <= b.y + b.height - 1; y += 1) {
          if (lines.some((k) => Scene.distance(k, { x, y }) <= 0.75)) return true
        }
      }
      return false
    }
    let clear = 0
    for (const m of [chain, ...docs.map(model)]) {
      for (const width of [390, 768, 1440]) {
        const { problems, scene } = draw(m, width)
        const said = problems.filter((p) => p.code === "overlap").map((p) => p.at)
        for (const back of scene.marks.filter((k) => k.id.endsWith("#label#back"))) {
          const part = back.part ?? ""
          if (!covered(scene, back)) clear++
          else if (!part.startsWith("nodes/") || m.nodes.find((n) => `nodes/${n.id}` === part)?.kind !== "anchor") {
            expect(said, `${width}: ${part}`).toContain(`/${part}`)
          }
        }
      }
    }
    expect(clear).toBeGreaterThan(0)
    expect(draw(chain, 1440).problems.filter((p) => p.code === "overlap")).toEqual([])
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

  it("paints a component's dot, a link and its arrowhead and words from look rules, and says what it does not draw", () => {
    const m = model("wardley-beta\ncomponent A [0.8, 0.2]\ncomponent B [0.2, 0.8]\nA +> B\nnote \"n\" [0.5, 0.5]")
    const look = {
      rules: [
        { when: { collection: "nodes", ids: ["A"] }, set: { fill: "danger", color: "accent", icon: "star" } },
        { when: { collection: "links" }, set: { stroke: "accentLine", dash: [2, 2] } },
        { when: { collection: "nodes", ids: ["B"] }, set: { hidden: true } }
      ]
    }
    const { problems, scene } = draw({ ...m, look })
    const paint = (id: string) => scene.marks.find((k) => k.id === id)?.paint
    expect(paint("nodes/A#dot")?.fill).toBe("danger")
    expect(paint("nodes/A#label")?.fill).toBe("accent")
    expect(paint("nodes/A")?.fill).toBe("none")
    expect(paint("links/A->B")).toMatchObject({ stroke: "accentLine", dash: [2, 2] })
    expect(paint("links/A->B#head")?.fill).toBe("accentLine")
    expect(scene.marks.some((k) => k.part === "nodes/B")).toBe(false)
    expect(problems.filter((p) => p.code === "unhonored").map((p) => p.at)).toEqual(["/look/rules/0/set/icon"])
  })

  it("honours Nudge: a component and its words move, its links' ends, heads and words follow, other rules say so", () => {
    // Wardley reported every layout rule unhonored.
    const base = model("wardley-beta\ncomponent A [0.8, 0.2]\ncomponent B [0.4, 0.6]\nA +'feeds'> B")
    const rules = [
      { _tag: "Nudge" as const, targets: ["nodes/B"], dx: 1, dy: 1 },
      { _tag: "Align" as const, targets: ["A"], axis: "x" as const },
      { _tag: "Nudge" as const, targets: ["links/A->B"], dx: 1 }
    ]
    const [plain, { problems, scene }] = [draw(base).scene, draw({ ...base, layout: { rules } })]
    const at = (s: typeof scene, id: string): ReadonlyArray<number> => {
      const k = s.marks.find((m) => m.id === id)
      return k?._tag === "Path" ? k.outline.points : k?._tag === "Text" ? [k.x, k.y] : []
    }
    const shift = (id: string) => at(scene, id).map((v, i) => Math.round(v - (at(plain, id)[i] ?? 0)))
    const em = 14
    expect(shift("nodes/B#label")).toEqual([em, em])
    expect(shift("nodes/A#label")).toEqual([0, 0])
    expect([scene.points["nodes/B"]?.x, scene.points["nodes/B"]?.y]).toEqual([
      (plain.points["nodes/B"]?.x ?? 0) + em,
      (plain.points["nodes/B"]?.y ?? 0) + em
    ])
    // The line leaves A where it did and reaches B where it moved; its head and words come along.
    expect(shift("links/A->B").slice(0, 2)).toEqual([0, 0])
    expect(shift("links/A->B").slice(-2)).toEqual([em, em])
    expect(new Set(shift("links/A->B#head"))).toEqual(new Set([em]))
    expect(shift("links/A->B#label")).toEqual([em / 2, em / 2])
    expect(problems.filter((p) => p.at.startsWith("/layout/")).map((p) => [p.code, p.at])).toEqual([
      ["unhonored", "/layout/rules/1"],
      ["unmet", "/layout/rules/2"]
    ])
  })
})
