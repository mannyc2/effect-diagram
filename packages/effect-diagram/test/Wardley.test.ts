import { expect, layer } from "@effect/vitest"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing/text"
import { Wardley } from "effect-diagram/types/wardley"
import type { Model_ as Model } from "effect-diagram/types/wardley"
import { mermaid } from "effect-diagram/types/wardley/mermaid"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Formatter from "effect/Formatter"
import * as Option from "effect/Option"
import * as String from "effect/String"
import docs from "./corpus/wardley-docs.json" with { type: "json" }
import { isPath, isText } from "./tags.ts"
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(Wardley, mermaid)
const reading = td.reading()
const read = reading.succeed
const model = (text: string): Model => read(text).model
const write = td.writing().succeed
const draw = (m: Model, width = 1440) => td.drawing().succeedEffect(m, { width })
const laws = td.laws()

layer(Testing.TestTextMetrics.layer())("Wardley", (it) => {
  it.effect("passes every law", () => laws.verifyEffect())

  it.effect("the corpus law holds on Mermaid's 19 examples", () => laws.verifyCorpusEffect(docs, "wardley", 19))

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
    expect(Array.map(m.nodes, (n) => [n.id, n.label, n.kind, n.visibility, n.evolution, n.pipeline])).toEqual([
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
    const { text } = write(m)
    expect(model(text)).toEqual(m)
  })

  it.effect("a look's fill for notes does not paint the halo a note's words stand on", () =>
    Effect.gen(function*() {
      const m = model("wardley-beta\nnote \"Standardising\" [0.3, 0.8]")
      const look = { rules: [{ when: { role: "note" as const }, set: { fill: "danger" } }] }
      const { scene: { marks } } = yield* draw({ ...m, look })
      const fills = Array.flatMap(marks, (x) => String.startsWith(x.id, "notes/") ? [[x._tag, x.paint?.fill]] : [])
      expect(fills).toEqual([["Rect", "canvas"], ["Text", "text"]])
    }))

  it("refuses a place past 100 and drops a link to no node, saying so", () => {
    expect(Formatter.format(reading.fail("wardley-beta\ncomponent A [1.5, 120]"))).toContain("percentage")
    const r = read("wardley-beta\ncomponent A [0.5, 0.5]\nA -> Nowhere")
    expect(r.model.links).toEqual([])
    expect(Array.map(r.problems, (p) => p.code)).toContain("omitted")
  })

  it.effect("sets each label clear of every link and the axes, or says it could not", () =>
    Effect.gen(function*() {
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
        const lines = Array.filter(scene.marks, (k) =>
          (k.role === "edge" && !String.includes(k.id, "#")) || k.id === "axis")
        for (let x = b.x + 1; x <= b.x + b.width - 1; x += 1) {
          for (let y = b.y + 1; y <= b.y + b.height - 1; y += 1) {
            if (
              Array.some(lines, (k) =>
                Scene.distance(k, { x, y }) <= 0.75)
            ) return true
          }
        }
        return false
      }
      let clear = 0
      for (const m of [chain, ...Array.map(docs, model)]) {
        for (const width of [390, 768, 1440]) {
          const { problems, scene } = yield* draw(m, width)
          const said = Array.map(Array.filter(problems, (p) => p.code === "overlap"), (p) => p.at)
          for (const back of Array.filter(scene.marks, (k) => String.endsWith(k.id, "#label#back"))) {
            const part = back.part ?? ""
            if (!covered(scene, back)) clear++
            else if (
              !String.startsWith(part, "nodes/") ||
              Option.getOrUndefined(Array.findFirst(m.nodes, (n) => `nodes/${n.id}` === part))?.kind !== "anchor"
            ) {
              expect(said, `${width}: ${part}`).toContain(`/${part}`)
            }
          }
        }
      }
      expect(clear).toBeGreaterThan(0)
      expect(Array.filter((yield* draw(chain, 1440)).problems, (p) => p.code === "overlap")).toEqual([])
    }))

  it.effect("draws dots, a pipeline's square on its box, arrowheads for flow and the evolve arrow, and narrows the plot", () =>
    Effect.gen(function*() {
      const m = model(docs[0] ?? "")
      const wide = yield* draw(m)
      expect(Array.some(wide.scene.marks, (k) => k.part === "nodes/Kettle" && k.role === "node")).toBe(true)
      expect(Array.some(wide.scene.marks, (k) => k.id === "nodes/Kettle#evolve")).toBe(true)
      const narrow = (yield* draw(m, 390)).scene
      expect(narrow.width).toBeLessThanOrEqual(390)
      const flows = (yield* draw(model("wardley-beta\ncomponent A [0.8, 0.2]\ncomponent B [0.2, 0.8]\nA +<> B"))).scene
      expect(Array.map(Array.filter(flows.marks, (k) => k.part === "links/A->B"), (k) => k.id)).toEqual([
        "links/A->B",
        "links/A->B#head",
        "links/A->B#tail"
      ])
    }))

  it.effect("paints a component's dot, a link and its arrowhead and words from look rules, and says what it does not draw", () =>
    Effect.gen(function*() {
      const m = model("wardley-beta\ncomponent A [0.8, 0.2]\ncomponent B [0.2, 0.8]\nA +> B\nnote \"n\" [0.5, 0.5]")
      const look = {
        rules: [
          { when: { collection: "nodes", ids: ["A"] }, set: { fill: "danger", color: "accent", icon: "star" } },
          { when: { collection: "links" }, set: { stroke: "accentLine", dash: [2, 2] } },
          { when: { collection: "nodes", ids: ["B"] }, set: { hidden: true } }
        ]
      }
      const { problems, scene } = yield* draw({ ...m, look })
      const paint = (id: string) => Option.getOrUndefined(Array.findFirst(scene.marks, (k) => k.id === id))?.paint
      expect(paint("nodes/A#dot")?.fill).toBe("danger")
      expect(paint("nodes/A#label")?.fill).toBe("accent")
      expect(paint("nodes/A")?.fill).toBe("none")
      expect(paint("links/A->B")).toMatchObject({ stroke: "accentLine", dash: [2, 2] })
      expect(paint("links/A->B#head")?.fill).toBe("accentLine")
      expect(Array.some(scene.marks, (k) => k.part === "nodes/B")).toBe(false)
      expect(Array.map(Array.filter(problems, (p) => p.code === "unhonored"), (p) => p.at)).toEqual([
        "/look/rules/0/set/icon"
      ])
    }))

  it.effect("honours Nudge: a component and its words move, its links' ends, heads and words follow, other rules say so", () =>
    Effect.gen(function*() {
      // Wardley reported every layout rule unhonored.
      const base = model("wardley-beta\ncomponent A [0.8, 0.2]\ncomponent B [0.4, 0.6]\nA +'feeds'> B")
      const rules = [
        { _tag: "Nudge" as const, targets: ["nodes/B"], dx: 1, dy: 1 },
        { _tag: "Align" as const, targets: ["A"], axis: "x" as const },
        { _tag: "Nudge" as const, targets: ["links/A->B"], dx: 1 }
      ]
      const plain = (yield* draw(base)).scene
      const { problems, scene } = yield* draw({ ...base, layout: { rules } })
      const at = (s: typeof scene, id: string): ReadonlyArray<number> => {
        const k = Option.getOrUndefined(Array.findFirst(s.marks, (m) => m.id === id))
        return isPath(k) ? (k.outline.contours[0]?.points ?? []) : isText(k) ? [k.x, k.y] : []
      }
      const shift = (id: string) => Array.map(at(scene, id), (v, i) => Math.round(v - (at(plain, id)[i] ?? 0)) + 0)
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
      expect(Array.map(Array.filter(problems, (p) => String.startsWith(p.at, "/layout/")), (p) => [p.code, p.at]))
        .toEqual([
          ["unhonored", "/layout/rules/1"],
          ["unmet", "/layout/rules/2"]
        ])
    }))

  it.effect("gives up plot until what reaches past it is inside the room", () =>
    Effect.gen(function*() {
      for (const text of docs) {
        const { scene } = yield* draw(model(text), 900)
        expect(scene.width).toBeLessThanOrEqual(900)
      }
    }))

  it("writes a link with no label with no ;", () => {
    const text = "wardley-beta\n" +
      "  component A [0.5, 0.5]\n" +
      "  component B [0.4, 0.4]\n" +
      "  A -> B\n" +
      "  B -> A ; back\n"
    expect(write(read(text).model).text).toBe(text)
  })
})
