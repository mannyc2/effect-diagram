import { expect, layer } from "@effect/vitest"
import { assertTrue } from "@effect/vitest/utils"
import type * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import * as Text from "effect-diagram/Text"
import { Treemap } from "effect-diagram/types/treemap"
import type { Model_ as Model } from "effect-diagram/types/treemap"
import { mermaid } from "effect-diagram/types/treemap/mermaid"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as String from "effect/String"
import docs from "./corpus/treemap-docs.json" with { type: "json" }
import { isRect, isText } from "./tags.ts"
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(Treemap, mermaid)
const read = td.reading().succeed
const model = (text: string): Model => read(text).model
const write = td.writing().succeed
const draw = (m: Model, width = 1440) => td.drawing().succeedEffect(m, { width })
const laws = td.laws()
const rect = (scene: Scene.Scene, id: string) => {
  const m = Option.getOrUndefined(Array.findFirst(scene.marks, (k) => k.id === `nodes/${id}`))
  return isRect(m) ? m : undefined
}
const words = (scene: Scene.Scene, id: string) => {
  const m = Option.getOrUndefined(Array.findFirst(scene.marks, (k) => k.id === id))
  return isText(m) ? Array.join(m.lines, " ") : undefined
}

layer(Testing.TestTextMetrics.layer())("Treemap", (it) => {
  it.effect("passes every law", () =>
    Effect.gen(function*() {
      const results = yield* Testing.laws(Treemap)
      expect(Array.map(results, (r) => r.law)).toEqual([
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
      expect(Array.map(Array.filter(results, (r) => !r.ok), (r) => `${r.law}: ${r.message}`)).toEqual([])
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
    expect(Array.map(read(`treemap-beta\n"A": 1\nclassDef cc font-size:20px`).problems, (p) => p.code)).toEqual([
      "lossy"
    ])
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
    // An id comes from the name, so each node is one gone and one more.
    expect(Array.map(problems, (p) => p.at)).toEqual(["/nodes/ops", "/nodes/pay", "/nodes", "/nodes"])
    const back = model(text)
    expect(back.look).toEqual(m.look)
    expect(Array.map(back.nodes, (n) => [n.id, n.parent, n.value, n.class])).toEqual([
      ["Ops", undefined, undefined, undefined],
      ["Pay", "Ops", 1e-7, "hot"]
    ])
    const lost = write({ nodes: [{ id: "a", value: 2, class: "x y" }, { id: "b", parent: "a" }] })
    expect(Array.map(lost.problems, (p) => p.message)).toEqual([
      "/nodes/a/value is not kept",
      "/nodes/a/class is not kept"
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
      expect(Array.map(Array.filter(zero.problems, (p) => p.code === "omitted"), (p) => [p.severity, p.at])).toEqual([
        ["warning", "/nodes/a"],
        ["warning", "/nodes/c"]
      ])
      const longName = "A section whose name runs on and on, far past the width of its box"
      const cut = yield* draw(model(`treemap-beta\n"${longName}"\n    "a": 1`), 390)
      expect(Option.getOrUndefined(Array.findFirst(cut.problems, (p) => p.code === "overflow"))).toMatchObject({
        severity: "warning",
        message: `${longName}'s name is cut short`
      })
      const narrow = (yield* draw(m, 390)).scene
      expect(narrow.width).toBeLessThanOrEqual(390)
    }))
})

layer(Testing.TestTextMetrics.layer())("Treemap", (it) => {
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
            ...Array.map(leaves, ([name, value, parent]) => ({
              id: String.replace(name, / /g, "_"),
              name,
              value,
              ...(parent ? { parent } : {})
            }))
          ]
        }
        for (const width of [390, 1440]) {
          const { problems, scene } = yield* draw(m, width)
          const said = (id: string) => Array.some(problems, (p) => p.code === "omitted" && p.at === `/nodes/${id}`)
          for (const [name] of leaves) {
            const id = String.replace(name, / /g, "_")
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
        const files = Array.map([
          "Diagram.ts Scene.ts Layout.ts Problem.ts Text.ts Look.ts Motion.ts Track.ts Scale.ts Drag.ts Board.ts Grammar.ts",
          "network.ts pipeline.ts geist.ts hash.ts grammar.ts text.ts schemas.ts sliced.ts served.ts manual.ts streams.ts",
          "OrderedCollectionPage SchemaRepresentation HttpClientRequest observability persistence Homeland Wardley workflow",
          "layered.ts stress.ts radial.ts tree.ts grid.ts order.ts compact.ts packing.ts ui io fs os vm db id"
        ], (line) => String.split(line, " "))
        const m: Model = {
          nodes: Array.flatMap(files, (names, s) => [
            { id: `s${s}`, name: ["src", "internal", "types", "engines"][s] ?? "" },
            ...Array.map(names, (name, i) => ({
              id: `f${s}_${i}`,
              name,
              parent: `s${s}`,
              value: Math.round(4000 / (s + i + 1))
            }))
          ])
        }
        const named = new Map(Array.map(m.nodes, (n) => [n.id, n.name ?? n.id]))
        for (const width of [390, 1440]) {
          const { problems, scene } = yield* draw(m, width)
          const labels = Array.flatMap(
            scene.marks,
            (k) => (isText(k) && String.endsWith(k.id, "#label") ? [k] : [])
          )
          const fonts = Array.map(labels, (k) => k.font)
          assertTrue(Array.isReadonlyArrayNonEmpty(fonts))
          const caption = Array.min(fonts, Order.Struct({ size: Number.Order }))
          const measure = yield* Text.metricsBuiltin.prepare([caption])
          for (const k of labels) {
            const id = String.slice(k.id, 6, -6)
            const cell = rect(scene, String.slice(k.id, 6, -6))
            if (String.startsWith(id, "s") || cell === undefined) continue
            expect(Number.ReducerMax.combineAll(k.widths), `${id}'s label at ${width}`).toBeLessThanOrEqual(
              cell.width - 8 + 0.01
            )
            for (const line of k.lines) {
              expect(line.length >= 3 || line === named.get(id), `"${line}" of ${named.get(id)} at ${width}`).toBe(true)
            }
          }
          expect(Array.filter(problems, (p) => p.code === "overlap")).toEqual([])
          for (
            const p of Array.filter(
              problems,
              (p) => p.code === "omitted" && String.includes(p.message, "name is not drawn")
            )
          ) {
            const id = String.slice(p.at, 7)
            const cell = rect(scene, String.slice(p.at, 7))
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
      expect(Array.map(Array.filter(problems, (p) => String.startsWith(p.at, "/layout/")), (p) => [p.code, p.message]))
        .toEqual([
          ["unhonored", "a treemap places its parts itself and honours no Nudge rule: its cells tile the room by value"]
        ])
    }))
})
