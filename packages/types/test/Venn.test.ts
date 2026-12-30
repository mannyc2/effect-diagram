import * as Diagram from "@effect-diagram/core/Diagram"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as Data from "@effect-diagram/doc/Data"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Testing from "@effect-diagram/testing/testing/text"
import { Venn } from "@effect-diagram/types/types/venn"
import { mermaid } from "@effect-diagram/types/types/venn/mermaid"
import { expect, layer } from "@effect/vitest"
import { assertDefined } from "@effect/vitest/utils"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as String from "effect/String"
import docs from "../../effect-diagram/test/corpus/venn-docs.json" with { type: "json" }
import { isText } from "./tags.ts"
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(Venn, mermaid)
const read = td.reading().succeed
const write = td.writing().succeed
const draw = (model: Venn, width = 768) => td.drawing().succeedEffect(model, { width })
const laws = td.laws()
const { box, codes, mark } = TestDiagram.Asserts
const models = Array.map(docs, (text) => read(text).model)
const two: Venn = { sets: [{ id: "A" }, { id: "B" }], overlaps: [{ sets: ["A", "B"], label: "both" }] }

layer(Testing.TestTextMetrics.layer())("Venn", (it) => {
  it.effect("passes every law, on its own models and the corpus's", () =>
    Effect.gen(function*() {
      for (const options of [{}, { models }]) yield* laws.verifyEffect(options)
    }))

  it.effect("the corpus law holds on Mermaid's eight examples", () => laws.verifyCorpusEffect(docs, "venn", 8))

  it.effect("stands in the middle under a title wider than its circles", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw({ ...two, title: String.repeat(3)("Who uses the public names ") })
      const a = box(scene, "sets/A")
      const b = box(scene, "sets/B")
      expect((a.x + b.x + b.width) / 2).toBeCloseTo(scene.width / 2, 0)
    }))

  it("reads sets, unions, texts in either form and styles as Mermaid's lexer does", () => {
    const { model, problems } = read(
      "venn-beta\n  title Skills\n  set A[\"Alpha\"]:20\n    text A1[\"React\"]\n  SET \"B two\"[Beta]\n  set A:30\n" +
        "  union A,\"B two\"[\"AB\"]:3\n    text AB1\ntext A T1[\"top\"]\n  style A fill:#ff6b6b, stroke-width:2px\n" +
        "  style A1 color:\"dark red\""
    )
    expect(problems).toEqual([])
    expect(model).toEqual({
      title: "Skills",
      sets: [{ id: "A", size: 30 }, { id: "B two", label: "Beta" }],
      overlaps: [{ sets: ["A", "B two"], label: "AB", size: 3 }],
      texts: [{ id: "A1", label: "React", in: ["A"] }, { id: "AB1", in: ["A", "B two"] }, {
        id: "T1",
        label: "top",
        in: ["A"]
      }],
      styles: [{ on: ["A"], style: { fill: "#ff6b6b", "stroke-width": "2 px" } }, {
        on: ["A1"],
        style: { color: "dark red" }
      }]
    })
  })

  it("refuses what Mermaid refuses", () => {
    const fails = (text: string) => Result.isFailure(Mermaid.read([mermaid])(`venn-beta\n  set A\n  ${text}`))
    expect(Array.map(["union A,B", "union A", "set B:x", "text A,B", "style A fill", "set B[\"x\"] y"], fails))
      .toEqual([true, true, true, true, true, true])
  })

  it("writes what the model holds back as Mermaid and front matter, and refuses what Mermaid cannot read", () => {
    const seventh = models[7]
    assertDefined(seventh)
    const model: Venn = { ...seventh, title: "A; B", description: "two sets" }
    const { text, problems } = write(model)
    expect([problems, String.includes(text, "title: A; B"), String.includes(text, "text A A1[\"React\"]")]).toEqual([
      [],
      true,
      true
    ])
    expect(read(text).model).toEqual(model)
    const odd: Venn = {
      sets: [{ id: "set" }, { id: "title" }, { id: "1" }],
      overlaps: [{ sets: ["1", "set", "title"] }],
      styles: [{ on: ["set"], style: { "stroke-width": "2px", fill: "#ff" } }]
    }
    expect(read(write(odd).text).model).toEqual(odd)
    const refused = write({
      sets: [{ id: "A", label: "say \"hi\"" }, { id: "B\"" }],
      overlaps: [{ sets: ["A"] }]
    })
    expect(Array.map(refused.problems, (p) => [p.code, String.slice(p.message, 0, 78)])).toEqual([
      ["unsupported", "Mermaid would not read this back: line 2: does not read: set A[\"say \"hi\"\"]; ex"],
      ["unsupported", "Mermaid would not read this back: line 3: does not read: set \"B\"\"; expected a "],
      ["unsupported", "Mermaid would not read this back: line 4: a union names two or more sets"],
      ["unsupported", "Mermaid would not read this back: Expected at least 2 items"],
      ["unsupported", "Mermaid would not read this back: sets names A, which is no part of sets"]
    ])
  })

  it.effect("checks for nothing to draw, sizes, overlaps too big, styles on nothing and colours", () =>
    Effect.gen(function*() {
      const at = (m: Venn) =>
        draw(m).pipe(
          Effect.map((d) =>
            Array.map(Array.filter(d.problems, (p) => String.startsWith(p.code, "venn/")), (p) => [p.code, p.at])
          )
        )
      expect(yield* at({ sets: [] })).toEqual([["venn/empty", "/sets"]])
      expect(
        yield* at({ sets: [{ id: "a/b", size: 0 }, { id: "c", size: 4 }], overlaps: [{ sets: ["a/b", "c"], size: 5 }] })
      )
        .toEqual([["venn/size", "/sets/a~1b/size"], ["venn/big", "/overlaps/#0/size"]])
      expect(yield* at({ ...two, styles: [{ on: ["C"], style: {} }, { on: ["A", "B"], style: { fill: "nope" } }] }))
        .toEqual([
          ["venn/style", "/styles/0/on"],
          ["venn/color", "/styles/1/style/fill"]
        ])
      const named = Diagram.problems(Venn, { sets: [{ id: "A" }, { id: "A" }], overlaps: [{ sets: ["A", "Z"] }] })
      expect(Array.map(named, (p) => [p.code, p.at])).toEqual([
        ["duplicate-id", "/sets/1"],
        ["dangling-ref", "/overlaps/#0/sets/1"]
      ])
    }))

  it.effect("says what it leaves out: an overlap of one set, a text in no set or in a region not stated", () =>
    Effect.gen(function*() {
      const { problems } = yield* draw({
        sets: [{ id: "A" }, { id: "B" }],
        overlaps: [{ sets: ["A", "A"] }],
        texts: [{ id: "t", in: [] }, { id: "u", in: ["A", "B"] }]
      })
      expect(Array.map(Array.filter(problems, (p) => p.code === "omitted"), (p) => p.at)).toEqual([
        "/overlaps/#0",
        "/texts/t",
        "/texts/u"
      ])
    }))

  it.effect("reads CSV as its sets, by header", () =>
    Effect.gen(function*() {
      const read = yield* Data.csv(Venn)("id,label,size\nA,Alpha,20\nB,Beta,12\n")
      expect(read).toEqual({
        sets: [{ id: "A", label: "Alpha", size: 20 }, { id: "B", label: "Beta", size: 12 }]
      })
    }))
})

layer(Testing.TestTextMetrics.layer())("Venn", (it) => {
  it.effect("draws every input at 390, 768 and 1440 inside the room, every set, overlap and text, nothing overlapping", () =>
    Effect.gen(function*() {
      for (const model of models) {
        for (const width of [390, 768, 1440]) {
          const { problems, scene } = yield* draw(model, width)
          expect(scene.width * scene.fit.scale).toBeLessThanOrEqual(width)
          expect(codes(problems)).not.toContain("scrolls")
          expect(Array.filter(Scene.lint(scene), (p) => p.code !== "small-target" && p.code !== "low-contrast"))
            .toEqual([])
          for (const s of model.sets) {
            expect([mark(scene, `sets/${s.id}`)._tag, mark(scene, `sets/${s.id}#label`)._tag]).toEqual([
              "Ellipse",
              "Text"
            ])
          }
          Array.forEach(model.overlaps ?? [], (_, i) => expect(mark(scene, `overlaps/#${i}`)._tag).toBe("Path"))
          for (const t of model.texts ?? []) expect(mark(scene, `texts/${t.id}`)._tag).toBe("Text")
        }
      }
    }))

  it.effect("keeps a set's and an overlap's fill and outline, and a text's colour and weight, saying colours under floor", () =>
    Effect.gen(function*() {
      const { problems, scene } = yield* draw({
        ...two,
        texts: [{ id: "t", in: ["A"] }],
        styles: [
          { on: ["A"], style: { fill: "#ff6b6b", stroke: "#333", "stroke-width": "3" } },
          { on: ["B", "A"], style: { fill: "#ffee00", "fill-opacity": "0.5" } },
          { on: ["t"], style: { color: "#aaa", "font-weight": "bold" } }
        ]
      })
      expect([mark(scene, "sets/A").paint, mark(scene, "sets/A#outline").paint]).toEqual([
        { fill: "#ff6b6b", opacity: 0.2 },
        { fill: "none", stroke: "#333", strokeWidth: 3 }
      ])
      expect(mark(scene, "overlaps/#0").paint).toEqual({ fill: "#ffee00", opacity: 0.5 })
      const t = mark(scene, "texts/t")
      expect([t.paint?.fill, isText(t) && t.font.weight]).toEqual(["#aaa", 600])
      // The text under 4.5:1, and the outline #333 under 3:1 on the dark scheme's canvas.
      expect(Array.map(problems, (p) => [p.code, p.at])).toEqual([["low-contrast", "/texts/t"], [
        "low-contrast",
        "/sets/A"
      ]])
      expect(problems[1]?.message).toBe("sets/A#outline (#333) on #111418 in dark is 1.46:1, under 3:1")
    }))

  it.effect("nudges a set's circle and words with a layout rule", () =>
    Effect.gen(function*() {
      const plain = (yield* draw(two)).scene
      const nudged = (yield* draw({ ...two, layout: { rules: [{ _tag: "Nudge", targets: ["sets/A"], dx: 1 }] } })).scene
      for (const id of ["sets/A", "sets/A#outline", "sets/A#label"]) {
        expect(box(nudged, id).x - box(plain, id).x).toBeCloseTo(14, 6)
      }
      expect(box(nudged, "sets/B").x).toBeCloseTo(box(plain, "sets/B").x, 6)
    }))

  it.effect("reports a rule it does not honour and an engine that is not its own", () =>
    Effect.gen(function*() {
      const { problems } = yield* draw({
        ...two,
        layout: { engine: "layered", rules: [{ _tag: "Order", targets: ["A"] }] }
      })
      expect(Array.map(problems, (p) => [p.code, p.at])).toEqual([
        ["unknown-engine", "/layout/engine"],
        ["unhonored", "/layout/rules/0"]
      ])
    }))

  it.effect(
    "paints a set's circle, an overlap and words from look rules over the styles, hides a part, and says what it does not draw",
    () =>
      Effect.gen(function*() {
        const look = {
          rules: [
            {
              when: { collection: "sets" },
              set: { fill: "danger", opacity: 0.5, stroke: "accentLine", dash: [3, 2], color: "accent" }
            },
            { when: { collection: "overlaps" }, set: { fill: "warning", font: "mono" as const } },
            { when: { collection: "texts" }, set: { hidden: true } }
          ]
        }
        const model: Venn = {
          ...two,
          texts: [{ id: "t", in: ["A"] }],
          styles: [{ on: ["B"], style: { fill: "#336699" } }],
          look
        }
        const { problems, scene } = yield* draw(model)
        const paint = (id: string) => mark(scene, id).paint
        expect(paint("sets/A")).toMatchObject({ fill: "danger", opacity: 0.5 })
        expect(paint("sets/A#outline")).toMatchObject({ fill: "none", stroke: "accentLine", dash: [3, 2] })
        // A style is the drawing's own paint, as a type's own colours are: the look's rules paint over it.
        expect(paint("sets/B")?.fill).toBe("danger")
        expect(paint("sets/A#label")?.fill).toBe("accent")
        expect(paint("overlaps/#0")?.fill).toBe("warning")
        expect(Array.some(scene.marks, (k) => k.part === "texts/t")).toBe(false)
        expect(Array.map(Array.filter(problems, (p) => p.code === "unhonored"), (p) => p.at)).toEqual([
          "/look/rules/1/set/font"
        ])
      })
  )

  it("rejects empty ids, overlaps with fewer than 2 distinct sets, empty text.in, and avoids Style_1 in JSON Schema", () => {
    const ok = (input: unknown) => Result.isSuccess(Diagram.check(Venn, input))
    expect(ok({ sets: [{ id: "" }] })).toBe(false)
    expect(ok({ sets: [{ id: "A" }], texts: [{ id: "", in: ["A"] }] })).toBe(false)
    expect(ok({ sets: [{ id: "A" }], texts: [{ id: "t", in: [] }] })).toBe(false)
    expect(ok({ sets: [{ id: "A" }, { id: "B" }], overlaps: [{ sets: [] }] })).toBe(false)
    expect(ok({ sets: [{ id: "A" }, { id: "B" }], overlaps: [{ sets: ["A"] }] })).toBe(false)
    expect(ok({ sets: [{ id: "A" }, { id: "B" }], overlaps: [{ sets: ["A", "A"] }] })).toBe(false)
    expect(ok({ sets: [{ id: "A" }, { id: "B" }], overlaps: [{ sets: ["A", "B"] }] })).toBe(true)
    const defs = Record.keys(Diagram.toJsonSchema(Venn).definitions ?? {})
    expect(defs).toContain("VennRule")
    expect(Array.filter(defs, (k) => /_\d+$/.test(k))).toEqual([])
  })

  it("writes a text that names its sets at the start of its line, the one place Mermaid reads it", () => {
    const text = "venn-beta\n" +
      "  set A\n" +
      "  set B\n" +
      "  union A, B\n" +
      "text A A1[\"React\"]\n" +
      "text A, B t\n" +
      "  style A fill:red\n" +
      "  style B fill:blue\n"
    expect(write(read(text).model).text).toBe(text)
  })

  it("reads a title with the quotes round it off, as Mermaid does", () => {
    expect(read("venn-beta\ntitle \"Team overlap\"\nset A").model.title).toBe("Team overlap")
  })

  it("says an error for a label with a line break, which Mermaid reads none of", () => {
    expect(Array.map(write({ sets: [{ id: "A", label: "a\nb" }] }).problems, (p) => [p.severity, p.message])).toEqual([
      ["error", "Mermaid reads no line break in a label: a\nb"]
    ])
  })
})
