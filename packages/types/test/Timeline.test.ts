import * as Diagram from "@effect-diagram/core/Diagram"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Testing from "@effect-diagram/testing/testing/text"
import * as Text from "@effect-diagram/text/Text"
import { Timeline } from "@effect-diagram/types/types/timeline"
import { drawable } from "@effect-diagram/types/types/timeline/draw"
import { mermaid } from "@effect-diagram/types/types/timeline/mermaid"
import { expect, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as String from "effect/String"
import docs from "../../effect-diagram/test/corpus/timeline-docs.json" with { type: "json" }
import { isRect, isText } from "./tags.ts"
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(Timeline, mermaid)
const reading = td.reading()
const readAll = reading.all
const read = (text: string): Timeline => reading.succeed(text).model
const write = td.writing().succeed
const draw = (model: Timeline, width?: number, layout?: Diagram.DrawOptions["layout"]) =>
  td.drawing().succeedEffect(model, { width, layout })
const laws = td.laws()
const { box, codes, lines } = TestDiagram.Asserts
const inputs = Array.map(docs, read)

layer(Testing.TestTextMetrics.layer())("Timeline", (it) => {
  it.effect("passes every law", () => laws.verifyEffect())

  it.effect("the corpus law holds on Mermaid's 14 examples", () => laws.verifyCorpusEffect(docs, "timeline-docs", 14))

  it.effect("a name with no space breaks inside its box", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw({ periods: [{ name: String.repeat("com.example.orders.", 4) }] })
      const own = Array.filter(scene.marks, (m) => String.startsWith(m.part ?? "", "periods/"))
      const words = Array.filter(own, isText)
      const all = Scene.bounds(Array.filter(own, isRect))
      expect(words).toHaveLength(1)
      expect(Scene.bounds(words).width).toBeLessThanOrEqual(all.width)
    }).pipe(Effect.provide(Text.layerBuiltin)))

  it("reads periods, their events on later lines even past a section, line breaks, the title and TD", () => {
    const m = read(
      "timeline TD\n  title Ages\n  accDescr: How it went\n  2002 : LinkedIn\n  section Then<br>now\n  2004 : A : B<br/>C\n  : D\n  section Later\n  : E\n  2005"
    )
    expect(m).toEqual({
      title: "Ages",
      description: "How it went",
      layout: { direction: "TB" },
      sections: [{ id: "Then-now", name: "Then\nnow" }, { id: "Later", name: "Later" }],
      periods: [
        { name: "2002", events: ["LinkedIn"] },
        { name: "2004", section: "Then-now", events: ["A", "B\nC", "D", "E"] },
        { name: "2005", section: "Later" }
      ]
    })
    expect(read("---\nconfig:\n  timeline:\n    disableMulticolor: true\n---\ntimeline\n  2002 : x").periods).toEqual([
      { name: "2002", events: ["x"] }
    ])
  })

  it("refuses an event with no period, a colon with no space after it and a header direction it does not know", () => {
    const at = (text: string) =>
      Array.map(Array.filter(readAll(text).problems, (p) => p.code === "syntax"), (p) => p.message)
    expect(at("timeline\n  : orphan")).toEqual([expect.stringMatching(/^line 2: events need a period/)])
    expect(at("timeline\n  10:30 : meeting")).toEqual([
      expect.stringMatching(/^line 2: .*expected a section, or a period/)
    ])
    expect(at("timeline BT\n  2002")).toEqual([expect.stringMatching(/^line 1: timeline takes LR or TD/)])
  })

  it("writes what no section holds, then the sections, line breaks as <br>, and says what Mermaid cannot hold", () => {
    const m: Timeline = {
      title: "T",
      layout: { direction: "TB" },
      sections: [{ id: "a", name: "A: one" }, { id: "b", name: "Empty" }],
      periods: [{ name: "x", events: ["e: f", "g\nh"] }, { name: "y", section: "a" }, { name: "z" }]
    }
    const r = write(m)
    expect(lines(r.text)).toEqual([
      "title: T",
      "timeline TD",
      "x : e  f : g<br>h",
      "z",
      "section A  one",
      "y",
      "section Empty"
    ])
    // A section's id comes from its name, a colon before a space is a space, and z comes before y.
    expect(Array.map(r.problems, (p) => p.message)).toEqual([
      "/sections/a is not kept",
      "/sections/b is not kept",
      "the text adds {\"id\":\"A-one\",\"name\":\"A  one\"} at /sections",
      "the text adds {\"id\":\"Empty\",\"name\":\"Empty\"} at /sections",
      "/periods/#0/events reads back as [\"e  f\",\"g\\nh\"]",
      "/periods/#1/section is not kept",
      "/periods/#1/name reads back as \"z\"",
      "/periods/#2/name reads back as \"y\"",
      "the text adds \"A-one\" at /periods/#2/section"
    ])
  })

  it.effect("draws every docs example inside 390, 768 and 1440 px with no text under 12 px and no overlap", () =>
    Effect.gen(function*() {
      for (const m of inputs) {
        for (const width of [390, 768, 1440]) {
          const { scene, problems } = yield* draw(m, width)
          expect(scene.width * scene.fit.scale).toBeLessThanOrEqual(width)
          expect(scene.fit.smallestText).toBeGreaterThanOrEqual(12)
          expect(Array.filter(problems, (p) => p.code === "scrolls" || p.code === "overlap" || p.code === "omitted"))
            .toEqual(
              []
            )
          expect(Array.filter(Scene.lint(scene), (p) => p.code !== "small-target")).toEqual([])
        }
      }
    }))

  it.effect("runs periods across under their sections with events below, and down at 390 px, saying so", () =>
    Effect.gen(function*() {
      const m = Option.getOrUndefined(Array.findFirst(inputs, (x) => (x.sections?.length ?? 0) > 1)) ?? { periods: [] }
      const wide = (yield* draw(m, 1440)).scene
      const p0 = box(wide, `periods/#0#box`)
      const p1 = box(wide, `periods/#1#box`)
      expect([p1.x > p0.x, p1.y]).toEqual([true, p0.y])
      expect(box(wide, `periods/#0#events/0#box`).y).toBeGreaterThan(p0.y + p0.height)
      const s = box(wide, `sections/${m.sections?.[0]?.id}#box`)
      expect(s.y + s.height).toBeLessThanOrEqual(p0.y)
      const { scene, problems } = yield* draw(m, 390)
      expect([scene.fit.form, codes(problems)]).toEqual(["narrow", ["form-changed"]])
      const n0 = box(scene, `periods/#0#box`)
      const n1 = box(scene, `periods/#1#box`)
      expect(n1.y).toBeGreaterThan(n0.y)
      expect(box(scene, `periods/#0#events/0#box`).x).toBeGreaterThan(n0.x + n0.width)
    }))

  it.effect("sorts periods by an Order rule, sets them apart by a Gap rule, and reports a rule it does not honour", () =>
    Effect.gen(function*() {
      const m: Timeline = { periods: [{ id: "a", name: "A" }, { id: "b", name: "B" }, { id: "c", name: "C" }] }
      const x = (s: Scene.Scene, id: string) => box(s, `periods/${id}#box`).x
      const ordered = (yield* draw(m, 1440, { rules: [{ _tag: "Order", targets: ["c", "b", "a"] }] })).scene
      expect(x(ordered, "c")).toBeLessThan(x(ordered, "b"))
      const plain = (yield* draw(m, 1440)).scene
      const apart = (yield* draw(m, 1440, { rules: [{ _tag: "Gap", axis: "x", from: "a", to: "b", min: 400 }] })).scene
      expect(x(apart, "b") - x(apart, "a")).toBeGreaterThan(x(plain, "b") - x(plain, "a"))
      const pinned = yield* draw(m, 1440, { rules: [{ _tag: "Pin", part: "a", x: 0, y: 0 }] })
      expect(codes(pinned.problems)).toContain("unhonored")
    }))

  it.effect("reports a section with no periods, which it does not draw", () =>
    Effect.gen(function*() {
      const m: Timeline = { sections: [{ id: "s", name: "S" }], periods: [{ name: "x" }] }
      const { scene, problems } = yield* draw(m, 1440)
      expect(Array.map(Array.filter(problems, (p) => p.code === "omitted"), (p) => p.at)).toEqual(["/sections/s"])
      expect(Array.some(scene.marks, (k) => String.startsWith(k.id, "sections/"))).toBe(false)
    }))

  it.effect(
    "paints by the look's rules: a period's box and words, a period hidden; a weight it measures before is unhonored",
    () =>
      Effect.gen(function*() {
        const m: Timeline = {
          sections: [{ id: "s", name: "Early" }],
          periods: [{ id: "p1", name: "2001", section: "s", events: ["one"] }, { id: "p2", name: "2002", section: "s" }]
        }
        const { scene, problems } = yield* draw({
          ...m,
          look: {
            rules: [
              { when: { ids: ["p1"] }, set: { fill: "dangerTint", stroke: "danger", color: "danger", weight: 700 } },
              { when: { ids: ["p2"] }, set: { hidden: true } }
            ]
          }
        })
        const paint = (id: string) => Option.getOrUndefined(Array.findFirst(scene.marks, (k) => k.id === id))?.paint
        expect([paint("periods/p1#box"), paint("periods/p1")?.fill]).toEqual([
          expect.objectContaining({ fill: "dangerTint", stroke: "danger" }),
          "danger"
        ])
        expect(Array.filter(scene.marks, (k) => k.part === "periods/p2")).toEqual([])
        expect(Array.map(Array.filter(problems, (p) => p.code === "unhonored"), (p) => p.at)).toEqual([
          "/look/rules/0/set/weight"
        ])
      })
  )

  it.effect("draws the same through the Schema-free drawable and the type, problems included", () =>
    Effect.gen(function*() {
      const m = inputs[3] ?? { periods: [] }
      const a = yield* Diagram.draw(drawable, m, { width: 768 })
      expect(a).toEqual(yield* draw(m, 768))
    }))
})
