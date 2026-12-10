import { expect, layer } from "@effect/vitest"
import * as Testing from "effect-diagram/testing"
import { Cynefin } from "effect-diagram/types/cynefin"
import type { Model_ as Model } from "effect-diagram/types/cynefin"
import { mermaid } from "effect-diagram/types/cynefin/mermaid"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import docs from "./corpus/cynefin-docs.json" with { type: "json" }
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(Cynefin, mermaid)
const reading = td.reading()
const read = reading.succeed
const model = (text: string): Model => read(text).model
const write = td.writing().succeed
const draw = (m: Model, width?: number) => td.drawing().succeedEffect(m, { width })
const laws = td.laws()
const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))

layer(Testing.TestTextMetrics.layer())("Cynefin", (it) => {
  it.effect("passes every law", () => laws.verifyEffect())

  it.effect("the corpus law holds on Mermaid's 3 examples", () => laws.verifyCorpusEffect(docs, "cynefin", 3))

  it("reads blocks, items on a domain's line, moves and the config, and writes them back", () => {
    const text = `---
config:
  cynefin:
    seed: 42
    showDomainDescriptions: false
---
cynefin-beta
  accTitle: Triage
  complex "Probe" 'Sense'
  clear
    "Restart"
  complex --> chaotic : "Lost control"
  clear --> chaotic`
    const m = model(text)
    expect(m).toMatchObject({ title: "Triage", seed: 42, showDescriptions: false })
    expect(Array.map(m.domains, (d) => d.id)).toEqual(["complex", "clear", "chaotic"])
    expect(m.items).toEqual([
      { id: "Probe", domain: "complex", text: "Probe" },
      { id: "Sense", domain: "complex", text: "Sense" },
      { id: "Restart", domain: "clear", text: "Restart" }
    ])
    expect(m.moves).toEqual([
      { id: "complex-chaotic", from: "complex", to: "chaotic", label: "Lost control" },
      { id: "clear-chaotic", from: "clear", to: "chaotic" }
    ])
    expect(model(write(m).text)).toEqual(m)
  })

  it("keeps a later block's items, reported, and refuses what is not a domain", () => {
    const r = read("cynefin-beta\n  clear\n    \"a\"\n  clear\n    \"b\"")
    expect(Array.map(r.model.items, (i) => i.text)).toEqual(["b"])
    expect(Array.map(r.problems, (p) => [p.code, p.severity])).toEqual([["lossy", "info"]])
    for (const bad of ["complex --> simple", "\"an item first\"", "complex \"a\" b"]) {
      reading.fail(`cynefin-beta\n${bad}`)
    }
  })

  it.effect("draws the five domains in the room, counting what confusion cannot show", () =>
    Effect.gen(function*() {
      const m = model(
        `cynefin-beta\n  confusion\n    "a"\n    "b"\n    "c"\n    "d"\n  complex --> complicated : "Pattern"`
      )
      const d = yield* draw(m, 390)
      expect(d.scene.width).toBeLessThanOrEqual(390)
      expect(Array.filter(d.scene.marks, (k) => k.role === "group").length).toBe(5)
      expect(Array.some(d.scene.marks, (k) => k.id === "more.confusion")).toBe(true)
      expect(Array.map(d.problems, (p) => p.code)).toContain("omitted")
      expect(Array.some(d.scene.marks, (k) => k.id === "moves/complex-complicated#label")).toBe(true)
    }))

  it.effect("honours Nudge on items and words, keeps the regions, and applies the look's rules", () =>
    Effect.gen(function*() {
      // Cynefin reported every layout rule unhonored and ignored the look's rules silently.
      const base = model(docs[1] ?? "")
      const [item, move] = [base.items[0]?.id ?? "", base.moves[0]?.id ?? ""]
      const rules = [
        { _tag: "Nudge" as const, targets: [item], dx: 1, dy: 1 },
        { _tag: "Nudge" as const, targets: ["complex"], dx: -1 },
        { _tag: "Align" as const, targets: [item], axis: "x" as const }
      ]
      const look = {
        rules: [{ when: { collection: "domains", ids: ["clear"] }, set: { fill: "#dcfce7", weight: 700 as const } }]
      }
      const plain = (yield* draw(base, 1440)).scene
      const { problems, scene } = yield* draw({ ...base, layout: { rules }, look }, 1440)
      const box = (s: typeof scene, id: string) => {
        const k = Option.getOrUndefined(Array.findFirst(s.marks, (m) => m.id === id))
        return k === undefined
          ? undefined
          : [
            Math.round(k._tag === "Rect" || k._tag === "Text" ? k.x : 0),
            Math.round(k._tag === "Rect" || k._tag === "Text" ? k.y : 0)
          ]
      }
      const shift = (id: string) => {
        const [a, b] = [box(plain, id) ?? [0, 0], box(scene, id) ?? [0, 0]]
        return [(b[0] ?? 0) - (a[0] ?? 0), (b[1] ?? 0) - (a[1] ?? 0)]
      }
      expect(shift(`items/${item}`)).toEqual([14, 14])
      expect(shift(`items/${item}#text`)).toEqual([14, 14])
      expect(shift("label.complex")).toEqual([-14, 0])
      const region = (s: typeof scene) =>
        Option.getOrUndefined(Array.findFirst(s.marks, (m) => m.id === "region.complex"))
      expect(region(scene)?._tag === "Path" && region(plain)?._tag === "Path").toBe(true)
      expect(yield* encodeJson(region(scene))).toBe(yield* encodeJson(region(plain)))
      expect(
        Array.map(
          Array.filter(problems, (p) => String.startsWith(p.at, "/layout/") || String.startsWith(p.at, "/look/")),
          (p) => [p.code, p.at]
        )
      )
        .toEqual([
          ["unhonored", "/layout/rules/2"],
          ["unhonored", "/look/rules/0/set/weight"]
        ])
      expect(Array.map(Array.filter(scene.marks, (m) => m.paint?.fill === "#dcfce7"), (m) => m.id)).toEqual([
        "region.clear"
      ])
      const still = yield* draw(
        { ...base, layout: { rules: [{ _tag: "Nudge", targets: [`moves/${move}`], dx: 1 }] } },
        1440
      )
      expect(Array.map(Array.filter(still.problems, (p) => String.startsWith(p.at, "/layout/")), (p) => p.code))
        .toEqual(
          base.moves[0]?.label === undefined ? ["unmet"] : []
        )
    }))
})
