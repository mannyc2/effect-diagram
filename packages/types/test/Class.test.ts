import type * as Layout from "@effect-diagram/layout/Layout"
import * as Testing from "@effect-diagram/testing/testing/text"
import * as Text from "@effect-diagram/text/Text"
import { ClassDiagram } from "@effect-diagram/types/types/class"
import { mermaid } from "@effect-diagram/types/types/class/mermaid"
import { expect, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as String from "effect/String"
import docs from "../../effect-diagram/test/corpus/class-docs.json" with { type: "json" }
import { isPath, isRect, isText } from "./tags.ts"
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(ClassDiagram, mermaid)
const read = (text: string): ClassDiagram => td.reading().succeed(text).model
const write = td.writing().succeed
const draw = (model: ClassDiagram, width = 1440) => td.drawing().succeedEffect(model, { width })
const laws = td.laws()

layer(Testing.TestTextMetrics.layer())("ClassDiagram", (it) => {
  it.effect("passes every law", () => laws.verifyEffect())

  it.effect("the corpus law holds on Mermaid's 38 examples", () => laws.verifyCorpusEffect(docs, "class", 38))

  it("reads members, generics, annotations, labels and backticked names", () => {
    const m = read(`classDiagram
  class Square~Shape~ {
    <<interface>>
    -List~int~ position
    +getPoints() List~int~
  }
  Square : +area() double
  class A["A label"]:::warm
  class \`Odd Name!\`
  <<abstract>> A`)
    expect(m.classes).toEqual([
      {
        id: "Square",
        generic: "Shape",
        annotations: ["interface"],
        members: ["-List~int~ position", "+getPoints() List~int~", "+area() double"]
      },
      { id: "A", label: "A label", class: "warm", annotations: ["abstract"] },
      { id: "Odd_Name", label: "Odd Name!" }
    ])
  })

  it("reads relations with both ends, counts, labels and lollipops", () => {
    const m = read(`classDiagram
  Animal <|--|> Zebra
  Order "1" *-- "*" Item : contains
  K ..> L
  Class01 --() bar
  foo ()-- Class01`)
    expect(m.relations).toEqual([
      { from: "Animal", to: "Zebra", head: "triangle", tail: "triangle" },
      { from: "Order", to: "Item", tail: "filled-diamond", label: "contains", fromLabel: "1", toLabel: "*" },
      { from: "K", to: "L", head: "arrow", line: "dashed" },
      { from: "Class01", to: "interface0" },
      { from: "interface1", to: "Class01" }
    ])
    expect(Array.map(Array.filter(m.classes, (c) => c.kind === "lollipop"), (c) => c.label)).toEqual(["bar", "foo"])
  })

  it("reads nested and dotted namespaces as a tree, and notes", () => {
    const m = read(`classDiagram
  namespace Company.Engineering {
    class Lead
    namespace Backend["The back end"] {
      class Dev
    }
  }
  note "alone"
  note for Dev "writes<br>code"`)
    expect(m.namespaces).toEqual([
      { id: "Company" },
      { id: "Company.Engineering", label: "Engineering", parent: "Company" },
      { id: "Company.Engineering.Backend", label: "The back end", parent: "Company.Engineering" }
    ])
    expect(Array.map(m.classes, (c) => c.namespace)).toEqual(["Company.Engineering", "Company.Engineering.Backend"])
    expect(m.notes).toEqual([{ id: "note0", text: "alone" }, { id: "note1", text: "writes\ncode", for: "Dev" }])
  })

  it.effect("draws compartments, end marks and counts, and reports nothing on the docs' examples", () =>
    Effect.gen(function*() {
      const m = read(docs[1] ?? "")
      const { scene, problems } = yield* draw(m)
      const texts = Array.flatMap(scene.marks, (k) => (isText(k) ? k.lines : []))
      expect(texts).toEqual(expect.arrayContaining(["+String name", "+total() Money", "«interface»", "1", "*"]))
      expect(Array.some(scene.marks, (k) => k.id === "relations/Order->LineItem#tail0" && k.paint?.fill === "edge"))
        .toBe(true)
      expect(Array.filter(problems, (p) => p.code !== "lossy")).toEqual([])
      for (const width of [390, 768]) {
        for (const text of docs) {
          const drawn = yield* draw(read(text), width)
          expect(
            Array.filter(drawn.problems, (p) => !["lossy", "form-changed", "wrapped", "low-contrast"].includes(p.code))
          )
            .toEqual([])
        }
      }
      // The authors' colours under their floors are kept and said, with the part and the ratio: text under 4.5:1 on
      // its own fill, an outline under 3:1 on the page where its box's fill does not part it from the page.
      const low: Array<string> = []
      for (const [k, text] of docs.entries()) {
        const { problems: ps } = yield* draw(read(text), 390)
        low.push(...Array.flatMap(ps, (p) => (p.code === "low-contrast" ? [`#${k} ${p.message}`] : [])))
      }
      expect(low).toEqual([
        "#32 classes/Mineral (#f66) on #ffffff in light is 2.86:1, under 3:1",
        "#32 classes/Mineral#label (#fff) on #bbf in light is 1.80:1, under 4.5:1",
        "#35 classes/Animal#label (#f9f) on #f96 in light is 1.13:1, under 4.5:1",
        "#35 classes/Mineral#label (red) on #f96 in light is 1.90:1, under 4.5:1"
      ])
    }))

  it("writes what it reads", () => {
    const text = `classDiagram
  direction LR
  class Duck {
    +swim()
  }
  namespace Pond {
    class Fish
  }
  Duck "1" o-- "*" Fish : eats
  note for Duck "quack"
  click Duck href "https://example.org"
  style Duck fill:#f96`
    const m = read(text)
    const written = write(m)
    expect(written.problems).toEqual([])
    expect(read(written.text)).toEqual(m)
    expect(m.look?.rules).toEqual([{ when: { ids: ["classes/Duck"] }, set: { fill: "#f96" } }])
  })

  it.effect("stacks a rank too wide for 390 px in one column, its lines beside it, every word kept", () =>
    Effect.gen(function*() {
      const { scene, problems } = yield* draw(
        read(`classDiagram
  AccountHolder --> LedgerAccount
  LedgerAccount --> JournalEntry
  JournalEntry --> PostingLine
  AccountHolder --> CustomerProfile
  AccountHolder --> MonthlyStatement
  AccountHolder --> WireTransfer
  AccountHolder --> StandingOrder`),
        390
      )
      expect(scene.fit.form).toBe("stacked")
      expect(scene.width * scene.fit.scale).toBeLessThanOrEqual(390)
      expect(Array.filter(problems, (p) => p.severity !== "info")).toEqual([])
      const boxes = Array.filter(Array.filter(scene.marks, isRect), (m) => m.role === "node")
      const middles = Array.map(boxes, (m) => m.x + m.width / 2)
      expect(Number.ReducerMax.combineAll(middles) - Number.ReducerMin.combineAll(middles)).toBeLessThan(2)
      const right = Number.ReducerMax.combineAll(Array.map(boxes, (m) => m.x + m.width))
      const xs = Array.flatMap(
        scene.marks,
        (m) =>
          isPath(m) && m.role === "edge"
            ? Array.filter(m.outline.contours[0]?.points ?? [], (_, i) => i % 2 === 0)
            : []
      )
      expect(Number.ReducerMax.combineAll(xs)).toBeGreaterThan(right)
      const drawn = Array.flatMap(
        scene.marks,
        (m) => (isText(m) ? String.split(Array.join(m.lines, " "), /\s+/) : [])
      )
      for (
        const word of String.split(
          "AccountHolder LedgerAccount JournalEntry PostingLine CustomerProfile MonthlyStatement WireTransfer StandingOrder",
          " "
        )
      ) expect(drawn).toContain(word)
    }))

  it.effect("wraps a class's name no narrower than its members, so a long name stays one word", () =>
    Effect.gen(function*() {
      // ActivityStreams' OrderedCollectionPage drew as "OrderedCollectionP-" over "age" at 390 and 1440.
      const m = read(`classDiagram
  CollectionPage <|-- OrderedCollectionPage
  class OrderedCollectionPage {
    startIndex: xsd:nonNegativeInteger
  }`)
      for (const width of [390, 1440]) {
        const { scene } = yield* draw(m, width)
        const name = Option.getOrUndefined(
          Array.findFirst(scene.marks, (k) => k.id === "classes/OrderedCollectionPage#label")
        )
        expect(isText(name) ? name.lines : []).toEqual(["OrderedCollectionPage"])
      }
    }).pipe(Effect.provide(Text.layerBuiltin)))

  it.effect("says once each rule that names no part, by id or by selector", () =>
    Effect.gen(function*() {
      const rules: ReadonlyArray<Layout.Rule> = [
        { _tag: "Nudge", targets: ["Nowhere"], dx: 1 },
        { _tag: "Align", targets: ["B", "C"], axis: "y" },
        { _tag: "Order", targets: { class: "none" } }
      ]
      const { problems } = yield* td.drawing().succeedEffect(read("classDiagram\n  A <|-- B\n  A <|-- C"), {
        width: 390,
        layout: { rules }
      })
      expect(Array.map(Array.filter(problems, (p) => String.startsWith(p.at, "/layout/rules")), (p) => [p.code, p.at]))
        .toEqual([
          ["unmet", "/layout/rules/0"],
          ["unmet", "/layout/rules/2"]
        ])
    }))

  it("writes a namespace in another with no label its name says", () => {
    const text = "classDiagram\n" +
      "  namespace Company {\n" +
      "    namespace Engineering {\n" +
      "      class A\n" +
      "    }\n" +
      "    namespace Sales[\"The sales team\"] {\n" +
      "      class B\n" +
      "    }\n" +
      "  }\n"
    expect(write(read(text)).text).toBe(text)
  })

  it("says an error for a member with a brace, where Mermaid ends the class", () => {
    const { problems } = write({ classes: [{ id: "A", members: ["x{y"] }], relations: [] })
    expect(problems[0]).toMatchObject({ severity: "error", message: "Mermaid reads no brace in a member: x{y" })
  })
})
