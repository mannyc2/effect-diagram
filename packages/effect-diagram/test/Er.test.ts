import { expect, layer } from "@effect/vitest"
import * as Testing from "effect-diagram/testing/text"
import { ErDiagram } from "effect-diagram/types/er"
import type { Model_ as Model } from "effect-diagram/types/er"
import { mermaid } from "effect-diagram/types/er/mermaid"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as String from "effect/String"
import docs from "./corpus/er-docs.json" with { type: "json" }
import { isPath, isRect, isText } from "./tags.ts"
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(ErDiagram, mermaid)
const read = (text: string): Model => td.reading().succeed(text).model
const write = td.writing().succeed
const draw = (model: Model, width = 1440) => td.drawing().succeedEffect(model, { width })
const laws = td.laws()

layer(Testing.TestTextMetrics.layer())("ErDiagram", (it) => {
  it.effect("passes every law", () => laws.verifyEffect())

  it.effect("the corpus law holds on Mermaid's 25 examples", () => laws.verifyCorpusEffect(docs, "er", 25))

  it("reads entities, attributes with keys and comments, aliases, classes, and cardinalities as marks or words", () => {
    const m = read(`erDiagram
  "Customer Account" ||--o{ ORDER : "places many"
  p[Person]:::warm {
    string(99) name PK, FK "the name"
    \`my type\` \`odd name\` UK
    int age
  }
  p one or more optionally to zero or one ORDER : has
  classDef warm fill:#f96
  class ORDER warm`)
    expect(m.entities).toEqual([
      { id: "Customer_Account", label: "Customer Account" },
      { id: "ORDER", class: "warm" },
      {
        id: "p",
        label: "Person",
        class: "warm",
        attributes: [
          { type: "string(99)", name: "name", keys: ["PK", "FK"], comment: "the name" },
          { type: "my type", name: "odd name", keys: ["UK"] },
          { type: "int", name: "age" }
        ]
      }
    ])
    expect(m.relationships).toEqual([
      {
        from: "Customer_Account",
        to: "ORDER",
        fromCardinality: "only-one",
        toCardinality: "zero-or-more",
        label: "places many"
      },
      {
        from: "p",
        to: "ORDER",
        fromCardinality: "one-or-more",
        toCardinality: "zero-or-one",
        label: "has",
        identifying: false
      }
    ])
    expect(m.look).toEqual({ rules: [{ when: { class: "warm" }, set: { fill: "#f96" } }] })
  })

  it.each(["float", "varchar(255)", "string[]", "PK", "int \"the age\"", "\"the car's age\""])(
    "says that an attribute's line with no type and name does not read, and cuts no word of it: %s",
    (line) => {
      const problems = td.reading().fail(`erDiagram\n  CAR {\n    string make\n    ${line}\n  }`)
      expect(Array.map(problems, (p) => [p.code, p.span?.line])).toEqual([["syntax", 4]])
      expect(problems[0]?.message).toContain(`does not read: ${line}; expected`)
    }
  )

  it("reads every attribute of a line, and passes over a word that is of none", () => {
    const attributes = (line: string) => read(`erDiagram\n  CAR {\n    ${line}\n  }`).entities[0]?.attributes
    const make = { type: "string", name: "make" }
    const age = { type: "int", name: "age" }
    expect(attributes("string make PK \"a b c\" int age")).toEqual([{ ...make, keys: ["PK"], comment: "a b c" }, age])
    expect(attributes("string make int age float")).toEqual([make, age])
    expect(attributes("string make PKx")).toEqual([make])
    expect(attributes("string make \"a\" \"b c\" int age")).toEqual([{ ...make, comment: "a" }, age])
    expect(attributes("`5\" pipe` size int age")).toEqual([{ type: "5\" pipe", name: "size" }, age])
    // A quote that nothing closes takes the rest of its line.
    expect(attributes("string make \"a b int age")).toEqual([make])
    // Each word is looked at once, so a line of thousands reads at once too.
    expect(attributes(Array.join(Array.makeBy(2000, (i) => `string a${i}`), " "))?.length).toBe(2000)
  })

  it("puts an entity or a frame in the first frame to close whose lines name it, and keeps frames' directions", () => {
    const m = read(`erDiagram
  direction LR
  subgraph outer [The outside]
    direction TB
    A
    subgraph inner
      A ||--|| B : x
    end
    C
  end
  subgraph later
    B
    C
  end
  outer ||--|| later : y`)
    expect(m.entities).toEqual([{ id: "C", frame: "outer" }, { id: "A", frame: "inner" }, { id: "B", frame: "inner" }])
    expect(m.frames).toEqual([{ id: "outer", label: "The outside" }, { id: "inner", parent: "outer" }, { id: "later" }])
    expect(Array.map(m.relationships, (r) => [r.from, r.to])).toEqual([["A", "B"], ["outer", "later"]])
    expect(m.layout).toEqual({ direction: "LR", rules: [{ _tag: "Group", group: "outer", direction: "TB" }] })
  })
})

layer(Testing.TestTextMetrics.layer())("ErDiagram: drawn and written", (it) => {
  it.effect("draws crow's feet at the ends, and reports nothing on the docs' examples but one scroll", () =>
    Effect.gen(function*() {
      const { scene, problems } = yield* draw(read(docs[11] ?? ""))
      expect(problems).toEqual([])
      const ends = (end: string) =>
        Array.filter(scene.marks, (k) => String.startsWith(k.id, `relationships/CAR->NAMED-DRIVER#${end}`))
      // A foot and a ring for zero or more at NAMED-DRIVER, two bars for exactly one at CAR.
      expect([ends("head").length, ends("tail").length]).toEqual([2, 1])
      // At 390 px #11's attribute tables stay side by side and scroll, reported (today's draws 691 px).
      const told = ["lossy", "form-changed", "wrapped", "moved-label", "text-floor", "low-contrast"]
      const found: Array<string> = []
      for (const width of [390, 768, 1440]) {
        for (const [i, text] of docs.entries()) {
          const { problems: ps } = yield* draw(read(text), width)
          found.push(...Array.map(Array.filter(ps, (p) => !told.includes(p.code)), (p) => `#${i}@${width} ${p.code}`))
        }
      }
      expect(found).toEqual(["#11@390 scrolls"])
      // The authors' colours under their floors are kept and said, with the part and the ratio: text under 4.5:1 on
      // its own fill, an outline under 3:1 on the page where its box's fill does not part it from the page, and a rule
      // under 3:1 on its table's fill.
      const low: Array<string> = []
      for (const [k, text] of docs.entries()) {
        const { problems: ps } = yield* draw(read(text), 390)
        low.push(...Array.flatMap(ps, (p) => (p.code === "low-contrast" ? [`#${k} ${p.message}`] : [])))
      }
      expect(low).toEqual([
        "#20 entities/id2 (#f66) on #ffffff in light is 2.86:1, under 3:1",
        "#20 entities/id2#label (#fff) on #bbf in light is 1.80:1, under 4.5:1",
        "#22 entities/HOUSE (#0f0) on #ffffff in light is 1.37:1, under 3:1",
        "#23 entities/PERSON#rule0 (#f00) on #f9f in light is 2.14:1, under 3:1",
        "#23 entities/HOUSE (#0f0) on #ffffff in light is 1.37:1, under 3:1"
      ])
    }))

  it.effect("puts a self relation's label beside its loop, out from the loop's middle, not a label's width past it", () =>
    Effect.gen(function*() {
      // GTFS's stops.txt names its parent station (er-gtfs-schedule): the loop is on the box's far side.
      const { scene } = yield* draw(read(`erDiagram
  STOP ||--o{ STOP : parent_station
  STOP {
    string stop_id PK
    string stop_name
    string parent_station FK
  }`))
      const mark = (id: string) => Option.getOrUndefined(Array.findFirst(scene.marks, (m) => m.id === id))
      const loop = mark("relationships/STOP->STOP")
      const back = mark("relationships/STOP->STOP#back")
      const box = mark("entities/STOP")
      if (!isPath(loop) || !isRect(back) || !isRect(box)) {
        throw new Error("no loop, label or box")
      }
      // One cubic: its middle is (p0 + 3 p1 + 3 p2 + p3) / 8.
      const p = loop.outline.contours[0]?.points ?? []
      const mid = (i: number) => ((p[i] ?? 0) + 3 * (p[i + 2] ?? 0) + 3 * (p[i + 4] ?? 0) + (p[i + 6] ?? 0)) / 8
      expect(p.length).toBe(8)
      expect(mid(0)).toBeGreaterThan(box.x + box.width)
      expect(Array.map([back.x - mid(0), back.y + back.height / 2 - mid(1)], (n) => Math.round(n))).toEqual([6, 0])
    }))

  it("writes what it reads", () => {
    const text = `erDiagram
  accDescr: customers and their orders
  direction LR
  CUSTOMER["A customer"] {
    int id PK "the key"
    string name
  }
  subgraph shop [The shop]
    direction TB
    ORDER
  end
  CUSTOMER ||--o{ ORDER : places
  ORDER }|..u shop : "is in"
  class CUSTOMER warm
  classDef warm fill:#f96
  style ORDER stroke:#000`
    const m = read(text)
    const written = write(m)
    expect(written.problems).toEqual([])
    expect(read(written.text)).toEqual(m)
  })

  it.effect("stacks a rank too wide for 390 px in one column, its lines beside it, every word kept", () =>
    Effect.gen(function*() {
      const { scene, problems } = yield* draw(
        read(`erDiagram
  CUSTOMER ||--o{ CUSTOMER-ORDER : places
  CUSTOMER-ORDER ||--|{ ORDER-LINE : contains
  ORDER-LINE }o--|| PRODUCT-ITEM : names
  CUSTOMER ||--o{ SALES-INVOICE : receives
  CUSTOMER ||--o{ POSTAL-ADDRESS : has
  CUSTOMER ||--o{ CARD-PAYMENT : makes
  CUSTOMER ||--o{ SUPPORT-TICKET : opens`),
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
          "CUSTOMER CUSTOMER-ORDER ORDER-LINE PRODUCT-ITEM SALES-INVOICE POSTAL-ADDRESS CARD-PAYMENT SUPPORT-TICKET places contains names receives has makes opens",
          " "
        )
      ) expect(drawn).toContain(word)
    }))

  it("keeps the style of an entity with a quoted name in front matter: Mermaid's style line takes no quotes", () => {
    const { text } = write(read("erDiagram\n  \"one\"\n  B\n  style \"one\" fill:red\n  style B fill:blue"))
    expect(text).toContain("ids:\n          - entities/one\n")
    expect(text).toContain("\n  style B fill:blue\n")
  })
})
