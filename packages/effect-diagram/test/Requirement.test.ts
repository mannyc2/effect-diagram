import { expect, layer } from "@effect/vitest"
import * as Testing from "effect-diagram/testing"
import { RequirementDiagram } from "effect-diagram/types/requirement"
import type { Model_ as Model } from "effect-diagram/types/requirement"
import { mermaid } from "effect-diagram/types/requirement/mermaid"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as String from "effect/String"
import docs from "./corpus/requirement-docs.json" with { type: "json" }
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(RequirementDiagram, mermaid)
const read = (text: string): Model => td.reading().succeed(text).model
const write = td.writing().succeed
const draw = (model: Model, width = 1440) => td.drawing().succeedEffect(model, { width })
const laws = td.laws()

layer(Testing.TestTextMetrics.layer())("RequirementDiagram", (it) => {
  it.effect("passes every law", () => laws.verifyEffect())

  it.effect("the corpus law holds on Mermaid's 9 examples", () => laws.verifyCorpusEffect(docs, "requirement", 9))

  it("reads kinds, fields (the first of each counting), names, both arrows, classes and styles", () => {
    const m = read(`requirementDiagram
  direction LR
  performanceRequirement "fast pay":::hot {
    ID: 1.2
    text: "Pays in a second"
    risk: Medium
    verifyMethod: Test
    text: ignored
  }
  element shop {
    type: "web app"
    docRef: shop.md
  }
  shop - satisfies -> "fast pay"
  "fast pay" <- verifies - shop
  shop:::cool
  classDef hot fill:#f96
  style shop,nobody stroke:#000`)
    expect(m.requirements).toEqual([
      {
        id: "fast_pay",
        label: "fast pay",
        kind: "performance",
        number: "1.2",
        text: "Pays in a second",
        risk: "medium",
        verification: "test",
        class: "hot"
      }
    ])
    expect(m.elements).toEqual([{ id: "shop", type: "web app", reference: "shop.md", class: "cool" }])
    expect(m.relations).toEqual([
      { from: "shop", to: "fast_pay", type: "satisfies" },
      { from: "shop", to: "fast_pay", type: "verifies" }
    ])
    expect(m.layout).toEqual({ direction: "LR" })
    expect(m.look).toEqual({
      rules: [
        { when: { class: "hot" }, set: { fill: "#f96" } },
        { when: { ids: ["elements/shop"] }, set: { stroke: "#000" } }
      ]
    })
  })

  it.effect("draws boxes and ends, and reports nothing on the docs' examples, at 390 px either", () =>
    Effect.gen(function*() {
      const { scene, problems } = yield* draw(read(docs[2] ?? ""))
      expect(problems).toEqual([])
      const ends = (id: string) =>
        Array.filter(Array.map(scene.marks, (k) => k.id), (k) => /#(head|tail)/.test(k) && String.includes(k, id))
      // Contains ends in a circled cross at the container and nothing at the part, the others in an arrow.
      expect(ends("checkout_req->payment_req")).toEqual(
        Array.map(["#tail0", "#tail1"], (e) => `relations/checkout_req->payment_req${e}`)
      )
      expect(ends("checkout_service->payment_req")).toEqual(["relations/checkout_service->payment_req#head0"])
      const told = ["lossy", "form-changed", "wrapped", "moved-label", "text-floor"]
      const found: Array<string> = []
      for (const width of [390, 768, 1440]) {
        for (const [i, text] of docs.entries()) {
          const { problems: ps } = yield* draw(read(text), width)
          found.push(...Array.map(Array.filter(ps, (p) => !told.includes(p.code)), (p) => `#${i}@${width} ${p.code}`))
        }
      }
      // At 390 px, boxes side by side (#1 and #2 505 px wide, #4 549 px) stack one a row instead of scrolling.
      expect(found).toEqual([])
    }))

  it.effect("stacks one box a row where side by side would scroll: sources first, a line beside a box it passes", () =>
    Effect.gen(function*() {
      const m = read(`requirementDiagram
  requirement contrast {
    id: "1.4.3"
    text: "Text has a contrast ratio of at least 4.5:1"
  }
  requirement nontext {
    id: "1.4.11"
    text: "Graphical objects have a contrast ratio of at least 3:1"
  }
  element check {
    type: "testing.contrast"
  }
  check - verifies -> contrast
  check - verifies -> nontext`)
      const wide = yield* draw(m)
      expect(wide.scene.fit.form).toBe("tall")
      const { scene, problems } = yield* draw(m, 390)
      expect(scene.fit.form).toBe("stacked")
      expect(Array.filter(problems, (p) => p.severity !== "info")).toEqual([])
      const box = (part: string) => {
        const r = Option.getOrUndefined(
          Array.findFirst(scene.marks, (k) => k.part === part && k._tag === "Rect" && k.role === "node")
        )
        if (r?._tag !== "Rect") throw new Error(`no box for ${part}`)
        return r
      }
      const check = box("elements/check")
      const contrast = box("requirements/contrast")
      const nontext = box("requirements/nontext")
      // One column, the element that verifies both above them, in the model's order after it.
      const middles = Array.map([check, contrast, nontext], (r) => r.x + r.width / 2)
      expect(Number.ReducerMax.combineAll(middles) - Number.ReducerMin.combineAll(middles)).toBeLessThan(2)
      expect(check.y < contrast.y && contrast.y < nontext.y).toBe(true)
      // The line to nontext goes round contrast, not through it.
      const line = Option.getOrUndefined(Array.findFirst(scene.marks, (k) => k.id === "relations/check->nontext"))
      const xs = line?._tag === "Path"
        ? Array.filter(line.outline.contours[0]?.points ?? [], (_, i) => i % 2 === 0)
        : []
      expect(Number.ReducerMax.combineAll(xs)).toBeGreaterThan(contrast.x + contrast.width)
    }))

  it.effect("stacks a rank too wide for 390 px in one column, its lines beside it, every word kept", () =>
    Effect.gen(function*() {
      // Four of WCAG 2.2's success criteria, by name, that one page satisfies: a rank four boxes wide, which scrolled at
      // 390 side by side.
      const text = `requirementDiagram
  element page {
    type: "web page"
  }
  requirement contrast {
    id: "1.4.3"
    text: "Contrast (Minimum)"
  }
  requirement resize {
    id: "1.4.4"
    text: "Resize Text"
  }
  requirement reflow {
    id: "1.4.10"
    text: "Reflow"
  }
  requirement nontext {
    id: "1.4.11"
    text: "Non-text Contrast"
  }
  page - satisfies -> contrast
  page - satisfies -> resize
  page - satisfies -> reflow
  page - satisfies -> nontext`
      const { scene, problems } = yield* draw(read(text), 390)
      expect(scene.fit.form).toBe("stacked")
      expect(scene.width * scene.fit.scale).toBeLessThanOrEqual(390)
      expect(Array.filter(problems, (p) => p.severity !== "info")).toEqual([])
      const boxes = Array.filter(scene.marks, (m) => m._tag === "Rect" && m.role === "node")
      const middles = Array.map(boxes, (m) => (m._tag === "Rect" ? m.x + m.width / 2 : 0))
      expect(boxes.length).toBe(5)
      expect(Number.ReducerMax.combineAll(middles) - Number.ReducerMin.combineAll(middles)).toBeLessThan(2)
      const right = Number.ReducerMax.combineAll(Array.map(boxes, (m) => (m._tag === "Rect" ? m.x + m.width : 0)))
      const xs = Array.flatMap(
        scene.marks,
        (m) =>
          m._tag === "Path" && m.role === "edge"
            ? Array.filter(m.outline.contours[0]?.points ?? [], (_, i) => i % 2 === 0)
            : []
      )
      expect(Number.ReducerMax.combineAll(xs)).toBeGreaterThan(right)
      const drawn = Array.flatMap(
        scene.marks,
        (m) => (m._tag === "Text" ? String.split(Array.join(m.lines, " "), /\s+/) : [])
      )
      const said = Array.flatMap([...String.matchAll(text, /text: "([^"]+)"/g)], (m) => String.split(m[1] ?? "", " "))
      expect(Array.filter([...said, "page", "contrast", "resize", "reflow", "nontext"], (w) => !drawn.includes(w)))
        .toEqual([])
    }))

  it("writes what it reads", () => {
    const text = `requirementDiagram
  accDescr: what the shop must do
  direction LR
  designConstraint "the limit" {
    id: "7"
    text: "Under 1 MB"
    risk: low
    verifymethod: inspection
  }
  requirement plain {
  }
  element shop {
    type: "web app"
    docref: "shop.md"
  }
  shop - satisfies -> "the limit"
  plain - derives -> "the limit"
  class shop cool
  classDef cool fill:#9cf
  style plain stroke:#000`
    const m = read(text)
    const written = write(m)
    expect(written.problems).toEqual([])
    expect(read(written.text)).toEqual(m)
  })
})
