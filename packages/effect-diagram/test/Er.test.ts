import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Testing from "effect-diagram/testing"
import { ErDiagram, Model as ErModel } from "effect-diagram/types/er"
import type { Model_ as Model } from "effect-diagram/types/er"
import { mermaid } from "effect-diagram/types/er/mermaid"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import docs from "./corpus/er-docs.json" with { type: "json" }

const isModel = Schema.is(ErModel)
const read = (text: string): Model => {
  const r = Mermaid.read([mermaid])(text)
  if (Result.isFailure(r)) throw new Error(JSON.stringify(r.failure.reason))
  if (!isModel(r.success.model)) throw new Error("reads to a model the type refuses")
  return r.success.model
}
const draw = (model: Model, width = 1440) =>
  Effect.runSync(Diagram.draw(ErDiagram)(model, { width }).pipe(Effect.provide(Testing.fixedText())))

describe("ErDiagram", () => {
  it.effect("passes every law", () =>
    Effect.gen(function*() {
      const results = yield* Testing.laws(ErDiagram)
      expect(results.filter((r) => !r.ok).map((r) => `${r.law}: ${r.message}`)).toEqual([])
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("the corpus law holds on Mermaid's 25 examples", () =>
    Effect.gen(function*() {
      const result = yield* Testing.corpus(mermaid, docs.map((text, i) => ({ name: `er #${i}`, text })))
      expect(result).toEqual({ law: "corpus", ok: true, held: 25, total: 25 })
    }))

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
    expect(m.relationships.map((r) => [r.from, r.to])).toEqual([["A", "B"], ["outer", "later"]])
    expect(m.layout).toEqual({ direction: "LR", rules: [{ _tag: "Group", group: "outer", direction: "TB" }] })
  })

  it("draws crow's feet at the ends, and reports nothing on the docs' examples but one scroll", () => {
    const { scene, problems } = draw(read(docs[11] ?? ""))
    expect(problems).toEqual([])
    const ends = (end: string) => scene.marks.filter((k) => k.id.startsWith(`relationships/CAR->NAMED-DRIVER#${end}`))
    // A foot and a ring for zero or more at NAMED-DRIVER, two bars for exactly one at CAR.
    expect([ends("head").length, ends("tail").length]).toEqual([2, 1])
    // At 390 px #11's attribute tables stay side by side and scroll, reported (today's draws 691 px).
    const told = ["lossy", "form-changed", "wrapped", "moved-label", "text-floor", "low-contrast"]
    const found = [390, 768, 1440].flatMap((width) =>
      docs.flatMap((text, i) =>
        draw(read(text), width).problems.filter((p) => !told.includes(p.code)).map((p) => `#${i}@${width} ${p.code}`)
      )
    )
    expect(found).toEqual(["#11@390 scrolls"])
    // The authors' text colours under 4.5:1 on their own fills are kept and said, with the part and the ratio.
    const low = docs.flatMap((text, k) =>
      draw(read(text), 390).problems.flatMap((p) => (p.code === "low-contrast" ? [`#${k} ${p.message}`] : []))
    )
    expect(low).toEqual([
      "#20 entities/id2#label (#fff) on #bbf in light is 1.80:1, under 4.5:1"
    ])
  })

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
    const written = Mermaid.write(mermaid)(m)
    expect(written.problems).toEqual([])
    expect(read(written.text)).toEqual(m)
  })
})
