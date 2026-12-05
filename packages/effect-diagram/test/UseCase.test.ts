import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Testing from "effect-diagram/testing"
import { Model as UseCaseModel, UseCaseDiagram } from "effect-diagram/types/usecase"
import type { Model_ as Model } from "effect-diagram/types/usecase"
import { mermaid } from "effect-diagram/types/usecase/mermaid"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import docs from "./corpus/usecase-docs.json" with { type: "json" }

const isModel = Schema.is(UseCaseModel)
const read = (text: string): Model => {
  const r = Mermaid.read([mermaid])(text)
  if (Result.isFailure(r)) throw new Error(JSON.stringify(r.failure.reason))
  if (!isModel(r.success.model)) throw new Error("reads to a model the type refuses")
  return r.success.model
}
const draw = (model: Model, width = 1440) =>
  Effect.runSync(Diagram.draw(UseCaseDiagram)(model, { width }).pipe(Effect.provide(Testing.fixedText())))

describe("UseCaseDiagram", () => {
  it.effect("passes every law", () =>
    Effect.gen(function*() {
      const results = yield* Testing.laws(UseCaseDiagram)
      expect(results.filter((r) => !r.ok).map((r) => `${r.law}: ${r.message}`)).toEqual([])
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("the corpus law holds on Mermaid's 24 examples", () =>
    Effect.gen(function*() {
      const result = yield* Testing.corpus(mermaid, docs.map((text, i) => ({ name: `usecase #${i}`, text })))
      expect(result).toEqual({ law: "corpus", ok: true, held: 24, total: 24 })
    }))

  it("reads actors met late, boxes, meta, boundaries, data, notes and every line", () => {
    const m = read(`usecase-beta
  A --> Pay
  actor A("A buyer")@{ type: hollow, business: true } <<Person>>:::warm
  systemBoundary shop["The shop"]@{ type: package }
    Pay[Pay now]
    "Track it"
  end
  json Cart@{ "items": 2,
    "paid": false }
  note for Pay "\`**checked** first\`"
  A first@-- "starts" ---> "Track it"
  Pay ..> : include Cart
  Pay --|> A
  A <-- Pay
  A o--x Pay
  first@{ animation: fast }
  class first warm
  style shop stroke:#000`)
    expect(m.actors).toEqual([
      { id: "A", label: "A buyer", kind: "hollow", business: true, stereotype: "Person", class: "warm" }
    ])
    expect(m.useCases).toEqual([
      { id: "Pay", label: "Pay now", shape: "rect", boundary: "shop" },
      { id: "Track_it", label: "Track it", boundary: "shop" }
    ])
    expect(m.boundaries).toEqual([{ id: "shop", label: "The shop", kind: "package" }])
    expect(m.data).toEqual([{ id: "Cart", json: { items: 2, paid: false } }])
    expect(m.notes).toEqual([{ id: "note0", text: "**checked** first", for: "Pay" }])
    expect(m.relationships).toEqual([
      { from: "A", to: "Pay" },
      { from: "A", to: "Track_it", id: "first", label: "starts", length: 2, class: "warm" },
      { from: "Pay", to: "Cart", type: "include" },
      { from: "Pay", to: "A", type: "generalization" },
      { from: "A", to: "Pay", head: "none", tail: "arrow" },
      { from: "A", to: "Pay", head: "cross", tail: "circle" }
    ])
    expect(m.look).toEqual({ rules: [{ when: { ids: ["boundaries/shop"] }, set: { stroke: "#000" } }] })
  })

  it("draws actors as figures over their labels, and reports what does not fit on the docs' examples", () => {
    const { scene, problems } = draw(read(docs[2] ?? ""))
    expect(problems).toEqual([])
    // The stick figure's head, then its limbs in one stroke; the label's first baseline below the feet.
    const [body, label] = ["actors/Customer#1", "actors/Customer#label"].map((id) =>
      scene.marks.find((k) => k.id === id)
    )
    const feet = body?._tag === "Path" ? Math.max(...body.outline.points.filter((_, i) => i % 2 === 1)) : Infinity
    expect(label?._tag === "Text" && label.y > feet).toBe(true)
    const found = [390, 768, 1440].flatMap((width) =>
      docs.flatMap((text, i) =>
        draw(read(text), width).problems.filter((p) =>
          !["lossy", "form-changed", "wrapped", "moved-label", "text-floor"].includes(p.code)
        )
          .map((p) => `#${i}@${width} ${p.code}`)
      )
    )
    // At 390 px every drawing fits (the four that scrolled are stacked), and at 768 one line crosses an actor's label,
    // reported. The authors' colours under 3:1 are kept and said at each width: #9's boundary outline in the dark
    // scheme, #22's in light and its line pays in dark.
    expect(found).toEqual([
      "#9@390 low-contrast",
      "#22@390 low-contrast",
      "#22@390 low-contrast",
      "#9@768 low-contrast",
      "#22@768 overlap",
      "#22@768 low-contrast",
      "#22@768 low-contrast",
      "#9@1440 low-contrast",
      "#22@1440 low-contrast",
      "#22@1440 low-contrast"
    ])
  })

  it("writes what it reads", () => {
    const text = `usecase-beta
  accDescr: buying and tracking
  direction TB
  actor Buyer@{ type: awesome, icon: "fa:user" }
  systemBoundary shop["The shop"]
    Pay[Pay]
    Track("Track the parcel")@{ business: true } <<Core>>:::hot
  end
  json Cart@{ "items": [1, 2], "note": "x" }
  note for Track "follows payment"
  Buyer --> Pay
  Buyer lead@-- "may" ---> Track
  Track ..> : extend Pay
  Pay --x Cart
  class lead hot
  classDef hot fill:#f96
  style Pay stroke:#000`
    const m = read(text)
    const written = Mermaid.write(mermaid)(m)
    expect(written.problems).toEqual([])
    expect(read(written.text)).toEqual(m)
  })
})
