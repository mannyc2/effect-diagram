import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Testing from "effect-diagram/testing"
import { ClassDiagram, Model as ClassModel } from "effect-diagram/types/class"
import type { Model_ as Model } from "effect-diagram/types/class"
import { mermaid } from "effect-diagram/types/class/mermaid"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import docs from "./corpus/class-docs.json" with { type: "json" }

const isModel = Schema.is(ClassModel)
const read = (text: string): Model => {
  const r = Mermaid.read([mermaid])(text)
  if (Result.isFailure(r)) throw new Error(JSON.stringify(r.failure.reason))
  if (!isModel(r.success.model)) throw new Error("reads to a model the type refuses")
  return r.success.model
}
const draw = (model: Model, width = 1440) =>
  Effect.runSync(Diagram.draw(ClassDiagram)(model, { width }).pipe(Effect.provide(Testing.fixedText())))

describe("ClassDiagram", () => {
  it.effect("passes every law", () =>
    Effect.gen(function*() {
      const results = yield* Testing.laws(ClassDiagram)
      expect(results.filter((r) => !r.ok).map((r) => `${r.law}: ${r.message}`)).toEqual([])
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("the corpus law holds on Mermaid's 38 examples", () =>
    Effect.gen(function*() {
      const result = yield* Testing.corpus(mermaid, docs.map((text, i) => ({ name: `class #${i}`, text })))
      expect(result).toEqual({ law: "corpus", ok: true, held: 38, total: 38 })
    }))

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
    expect(m.classes.filter((c) => c.kind === "lollipop").map((c) => c.label)).toEqual(["bar", "foo"])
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
    expect(m.classes.map((c) => c.namespace)).toEqual(["Company.Engineering", "Company.Engineering.Backend"])
    expect(m.notes).toEqual([{ id: "note0", text: "alone" }, { id: "note1", text: "writes\ncode", for: "Dev" }])
  })

  it("draws compartments, end marks and counts, and reports nothing on the docs' examples", () => {
    const m = read(docs[1] ?? "")
    const { scene, problems } = draw(m)
    const texts = scene.marks.flatMap((k) => (k._tag === "Text" ? k.lines : []))
    expect(texts).toEqual(expect.arrayContaining(["+String name", "+total() Money", "«interface»", "1", "*"]))
    expect(scene.marks.some((k) => k.id === "relations/Order->LineItem#tail0" && k.paint?.fill === "edge")).toBe(true)
    expect(problems.filter((p) => p.code !== "lossy")).toEqual([])
    for (const width of [390, 768]) {
      for (const text of docs) {
        const drawn = draw(read(text), width)
        expect(drawn.problems.filter((p) => !["lossy", "form-changed", "wrapped", "low-contrast"].includes(p.code)))
          .toEqual([])
      }
    }
    // The authors' text colours under 4.5:1 on their own fills are kept and said, with the part and the ratio.
    const low = docs.flatMap((text, k) =>
      draw(read(text), 390).problems.flatMap((p) => (p.code === "low-contrast" ? [`#${k} ${p.message}`] : []))
    )
    expect(low).toEqual([
      "#32 classes/Mineral#label (#fff) on #bbf in light is 1.80:1, under 4.5:1",
      "#35 classes/Animal#label (#f9f) on #f96 in light is 1.13:1, under 4.5:1",
      "#35 classes/Mineral#label (red) on #f96 in light is 1.90:1, under 4.5:1"
    ])
  })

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
    const written = Mermaid.write(mermaid)(m)
    expect(written.problems).toEqual([])
    expect(read(written.text)).toEqual(m)
    expect(m.look?.rules).toEqual([{ when: { ids: ["classes/Duck"] }, set: { fill: "#f96" } }])
  })
})
