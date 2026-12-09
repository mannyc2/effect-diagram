import { expect, layer } from "@effect/vitest"
import type * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import * as Text from "effect-diagram/Text"
import { Treemap } from "effect-diagram/types/treemap"
import type { Model_ as Model } from "effect-diagram/types/treemap"
import { mermaid } from "effect-diagram/types/treemap/mermaid"
import * as Effect from "effect/Effect"
import docs from "./corpus/treemap-docs.json" with { type: "json" }
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(Treemap, mermaid)
const read = td.reading().succeed
const model = (text: string): Model => read(text).model
const write = td.writing().succeed
const draw = (m: Model, width = 1440) => td.drawing().succeedEffect(m, { width })
const laws = td.laws()
const rect = (scene: Scene.Scene, id: string) => {
  const m = scene.marks.find((k) => k.id === `nodes/${id}`)
  return m?._tag === "Rect" ? m : undefined
}
const words = (scene: Scene.Scene, id: string) => {
  const m = scene.marks.find((k) => k.id === id)
  return m?._tag === "Text" ? m.lines.join(" ") : undefined
}

layer(Testing.TestTextMetrics.layer())("Treemap", (it) => {
  it.effect("passes every law", () =>
    Effect.gen(function*() {
      const results = yield* Testing.laws(Treemap)
      expect(results.map((r) => r.law)).toEqual([
        "roundTrip",
        "drawTotal",
        "fitSound",
        "patchInverse",
        "contrast",
        "layoutHonest",
        "nearStill",
        "groupsCompose",
        "paintOnly",
        "cameraText",
        "reducedCuts"
      ])
      expect(results.filter((r) => !r.ok).map((r) => `${r.law}: ${r.message}`)).toEqual([])
    }))

  it.effect("the corpus law holds on Mermaid's 8 examples", () => laws.verifyCorpusEffect(docs, "treemap", 8))

  it("reads sections by indent, leaves by value, classes as look rules, and the front matter's settings", () => {
    const m = model(`---
config:
  treemap:
    valueFormat: "$,"
    showValues: false
    nodeWidth: 50
---
treemap
title Spend
accDescr { Where it
  goes }
"Ops"
    "Pay": 1,200:::hot
    'Say "hi"', 3
    "Kit"
        "Desk": 4
"Ops": 2
classDef hot fill:#f96,stroke-width:2px,font-size:20px;`)
    expect(m.title).toBe("Spend")
    expect(m.description).toBe("Where it\ngoes")
    expect(m.nodes).toEqual([
      { id: "Ops" },
      { id: "Pay", parent: "Ops", value: 1200, class: "hot" },
      { id: "Say_hi_", name: "Say \"hi\"", parent: "Ops", value: 3 },
      { id: "Kit", parent: "Ops" },
      { id: "Desk", parent: "Kit", value: 4 },
      { id: "Ops_2", name: "Ops", value: 2 }
    ])
    expect(m.look?.rules).toEqual([{ when: { class: "hot" }, set: { fill: "#f96", strokeWidth: 2 } }])
    expect([m.valueFormat, m.showValues, m.width]).toEqual(["$,", false, 500])
    expect(read(`treemap-beta\n"A": 1\nclassDef cc font-size:20px`).problems.map((p) => p.code)).toEqual(["lossy"])
  })

  it("writes the indented form and classDef lines Mermaid reads back, saying what it cannot hold", () => {
    const m: Model = {
      title: "Spend",
      valueFormat: "$,",
      height: 300,
      look: {
        rules: [{ when: { role: "node" }, set: { weight: 600 } }, { when: { class: "hot" }, set: { fill: "red" } }]
      },
      nodes: [{ id: "ops", name: "Ops" }, { id: "pay", name: "Pay", parent: "ops", value: 1e-7, class: "hot" }]
    }
    const { problems, text } = write(m)
    expect(text).toContain("treemap-beta\n  \"Ops\"\n    \"Pay\": 0.0000001:::hot\n  classDef hot fill:red;\n")
    expect(text).toContain("nodeHeight: 30")
    expect(problems.map((p) => p.at)).toEqual(["/nodes/ops", "/nodes/pay"])
    const back = model(text)
    expect(back.look).toEqual(m.look)
    expect(back.nodes.map((n) => [n.id, n.parent, n.value, n.class])).toEqual([
      ["Ops", undefined, undefined, undefined],
      ["Pay", "Ops", 1e-7, "hot"]
    ])
    const lost = write({ nodes: [{ id: "a", value: 2, class: "x y" }, { id: "b", parent: "a" }] })
    expect(lost.problems.map((p) => p.message)).toEqual([
      "a's value is not kept",
      "a's class x y is not kept: Mermaid takes one class name"
    ])
  })

  it.effect("draws each leaf's area as its share, sections headed, classes styled, a node with no area said omitted", () =>
    Effect.gen(function*() {
      const m = model(docs[6] ?? "")
      const { problems, scene } = yield* draw(m, 768)
      const area = (id: string) => {
        const r = rect(scene, id)
        return r === undefined ? NaN : r.width * r.height
      }
      expect(area("Salaries") / area("Equipment")).toBeCloseTo(3.5, 0)
      expect(area("Advertising") / area("Events")).toBeCloseTo(4, 0)
      expect(words(scene, "nodes/Budget#value")).toBe("$1,500,000")
      expect(words(scene, "nodes/Salaries#label")).toBe("Salaries")
      expect(words(scene, "nodes/Salaries#value")).toBe("$700,000")
      expect(problems).toEqual([])
      const styled = yield* draw(model(docs[3] ?? ""))
      expect(rect(styled.scene, "B")?.paint).toMatchObject({ fill: "#f96", stroke: "#333", strokeWidth: 2 })
      const zero = yield* draw({ nodes: [{ id: "a", value: 0 }, { id: "b", value: 5 }, { id: "c" }] })
      expect(zero.problems.filter((p) => p.code === "omitted").map((p) => [p.severity, p.at])).toEqual([
        ["warning", "/nodes/a"],
        ["warning", "/nodes/c"]
      ])
      const longName = "A section whose name runs on and on, far past the width of its box"
      const cut = yield* draw(model(`treemap-beta\n"${longName}"\n    "a": 1`), 390)
      expect(cut.problems.find((p) => p.code === "overflow")).toMatchObject({
        severity: "warning",
        message: `${longName}'s name is cut short`
      })
      const narrow = (yield* draw(m, 390)).scene
      expect(narrow.width).toBeLessThanOrEqual(390)
    }))

  it.effect(
    "keeps a small leaf's name whole at the caption size, its value where it fits, and says each value it leaves out",
    () =>
      Effect.gen(function*() {
        // The library's source by folder (the docs' treemap-src-by-folder): at 390 px `testing` was broken across two
        // lines and three values went undrawn, unsaid.
        const leaves: ReadonlyArray<readonly [string, number, string?]> = [
          ["other", 14724, "types"],
          ["Sequence", 2390, "types"],
          ["XY chart", 1229, "types"],
          ["Gantt", 1205, "types"],
          ["Wardley", 1040, "types"],
          ["Flowchart", 1020, "types"],
          ["internal", 10151],
          ["public modules", 5918],
          ["engines", 2230],
          ["testing", 1382],
          ["ui", 1108]
        ]
        const m: Model = {
          nodes: [
            { id: "types" },
            ...leaves.map(([name, value, parent]) => ({
              id: name.replace(/ /g, "_"),
              name,
              value,
              ...(parent ? { parent } : {})
            }))
          ]
        }
        for (const width of [390, 1440]) {
          const { problems, scene } = yield* draw(m, width)
          const said = (id: string) => problems.some((p) => p.code === "omitted" && p.at === `/nodes/${id}`)
          for (const [name] of leaves) {
            const id = name.replace(/ /g, "_")
            expect(words(scene, `nodes/${id}#value`) !== undefined || said(id), `${id} at ${width}`).toBe(true)
          }
          expect([words(scene, "nodes/testing#label"), words(scene, "nodes/testing#value")]).toEqual([
            "testing",
            "1,382"
          ])
        }
      }).pipe(Effect.provideService(Text.TextMetrics, Text.metricsBuiltin))
  )

  it.effect(
    "breaks a long name at a natural boundary, keeps each label in its cell, and draws every name its cell holds",
    () =>
      Effect.gen(function*() {
        // Fifty files of a bundle (the docs' treemap-types-bundle): at 390 px "networ-k.ts", "Homelan-d", labels wider
        // than their cells, and small cells that could hold a short name at the caption size dropping it.
        const files = [
          "Diagram.ts Scene.ts Layout.ts Problem.ts Text.ts Look.ts Motion.ts Track.ts Scale.ts Drag.ts Board.ts Grammar.ts",
          "network.ts pipeline.ts geist.ts hash.ts grammar.ts text.ts schemas.ts sliced.ts served.ts manual.ts streams.ts",
          "OrderedCollectionPage SchemaRepresentation HttpClientRequest observability persistence Homeland Wardley workflow",
          "layered.ts stress.ts radial.ts tree.ts grid.ts order.ts compact.ts packing.ts ui io fs os vm db id"
        ].map((line) => line.split(" "))
        const m: Model = {
          nodes: files.flatMap((names, s) => [
            { id: `s${s}`, name: ["src", "internal", "types", "engines"][s] ?? "" },
            ...names.map((name, i) => ({
              id: `f${s}_${i}`,
              name,
              parent: `s${s}`,
              value: Math.round(4000 / (s + i + 1))
            }))
          ])
        }
        const named = new Map(m.nodes.map((n) => [n.id, n.name ?? n.id]))
        for (const width of [390, 1440]) {
          const { problems, scene } = yield* draw(m, width)
          const labels = scene.marks.flatMap((k) => (k._tag === "Text" && k.id.endsWith("#label") ? [k] : []))
          const caption = labels.map((k) => k.font).reduce((a, b) => (b.size < a.size ? b : a))
          const measure = yield* Text.metricsBuiltin.prepare([caption])
          for (const k of labels) {
            const [id, cell] = [k.id.slice(6, -6), rect(scene, k.id.slice(6, -6))]
            if (id.startsWith("s") || cell === undefined) continue
            expect(Math.max(...k.widths), `${id}'s label at ${width}`).toBeLessThanOrEqual(cell.width - 8 + 0.01)
            for (const line of k.lines) {
              expect(line.length >= 3 || line === named.get(id), `"${line}" of ${named.get(id)} at ${width}`).toBe(true)
            }
          }
          expect(problems.filter((p) => p.code === "overlap")).toEqual([])
          for (const p of problems.filter((p) => p.code === "omitted" && p.message.includes("name is not drawn"))) {
            const [id, cell] = [p.at.slice(7), rect(scene, p.at.slice(7))]
            const box = measure({ text: named.get(id) ?? id, font: caption })
            const holds = cell !== undefined && box.width <= cell.width - 8 && cell.height - 4 >= box.height
            expect(holds, `${named.get(id)} dropped at ${width} from ${cell?.width}x${cell?.height}`).toBe(false)
          }
        }
      }).pipe(Effect.provideService(Text.TextMetrics, Text.metricsBuiltin))
  )

  it.effect("keeps its cells where they tile, saying why it honours no Nudge", () =>
    Effect.gen(function*() {
      // It said every rule unhonored with no reason, and the declarations said every type honours `Nudge`.
      const m = model(docs[0] ?? "")
      const { problems } = yield* draw({ ...m, layout: { rules: [{ _tag: "Nudge", targets: ["x"], dx: 1 }] } })
      expect(problems.filter((p) => p.at.startsWith("/layout/")).map((p) => [p.code, p.message])).toEqual([
        ["unhonored", "a treemap places its parts itself and honours no Nudge rule: its cells tile the room by value"]
      ])
    }))
})
