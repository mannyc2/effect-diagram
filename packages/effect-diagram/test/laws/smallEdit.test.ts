/**
 * `smallEditSmallMoveLaw` on every built-in type, over its guide example, against its kit's bound `k` in
 * bench/budgets.json `kits.k`.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Testing from "effect-diagram/testing"
import * as Types from "effect-diagram/Types"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Record from "effect/Record"
import budgets from "../../../../bench/budgets.json" with { type: "json" }

const { DiagramLaws } = Testing
const types = Array.map(Types.all, (codec) => codec.diagram)

const bounds: Readonly<Record<string, number>> = budgets.kits.k
const families: Readonly<Record<string, ReadonlyArray<string>>> = budgets.kits.families

/** A type's kit, by its name: the family `kits.families` lists it in. */
const kitOf = (name: string): string =>
  Option.getOrElse(
    Option.map(Array.findFirst(Record.toEntries(families), ([, ns]) => ns.includes(name)), ([f]) => f),
    () => "graph"
  )

describe("smallEditSmallMoveLaw", () => {
  it("names a bound for every kit", () => {
    for (const d of types) expect(bounds[kitOf(d.name)], d.name).toBeTypeOf("number")
  })

  it.effect("one node added or removed moves the others by at most the kit's k; drawn again, nothing moves", () =>
    Effect.gen(function*() {
      for (const d of types) {
        const r = yield* DiagramLaws.smallEditSmallMoveLaw(d, d.guide.example, bounds[kitOf(d.name)] ?? 0)
        expect(r, `${d.name}: ${r.message}`).toMatchObject({ ok: true })
      }
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("a treemap drawn ordered (slice and dice) keeps the model's order and holds the tree kit's k", () =>
    Effect.gen(function*() {
      const treemap = Option.getOrThrow(Array.findFirst(types, (d) => d.name === "treemap"))
      const model = { nodes: [{ id: "a", value: 100 }, { id: "b", value: 300 }, { id: "c", value: 200 }] }
      const { scene } = yield* Diagram.drawTotal(treemap, model, { layout: { forms: ["ordered"] } })
      const xs = Array.map(
        ["a", "b", "c"],
        (id) => Option.getOrThrow(Array.findFirst(scene.marks, (m) => m.part === `nodes/${id}` && m._tag === "Rect"))
      )
      expect(Array.map(xs, (m) => (m._tag === "Rect" ? m.x : 0))).toStrictEqual(
        Array.sort(Array.map(xs, (m) => (m._tag === "Rect" ? m.x : 0)), Order.Number)
      )
      expect(scene.fit.form).toBe("ordered")
      const r = yield* DiagramLaws.smallEditSmallMoveLaw(treemap, treemap.guide.example, bounds["tree"] ?? 0, {
        layout: { engine: "ordered" }
      })
      expect(r, r.message).toMatchObject({ ok: true })
    }).pipe(Effect.provide(Testing.fixedText())))
})
