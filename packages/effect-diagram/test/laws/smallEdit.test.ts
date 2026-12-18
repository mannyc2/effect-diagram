/**
 * `smallEditSmallMoveLaw` on every built-in type, over its guide example, against its kit's bound `k` in
 * bench/budgets.json `kits.k`. A type the law finds a bug in goes in `KNOWN`, `it.fails` on it, naming the bug and its
 * milestone; none does. `info` alone is exempt: a page of one title, with no part to edit.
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

/** The types the law fails on, with the bug it finds: none. */
const KNOWN: Readonly<Record<string, string>> = {}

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

  it.effect("one part added or removed moves the others by at most the kit's k; drawn again, nothing moves", () =>
    Effect.gen(function*() {
      const failed: Array<string> = []
      for (const d of types) {
        if (d.name === "info" || d.name in KNOWN) continue
        const r = yield* DiagramLaws.smallEditSmallMoveLaw(d, d.guide.example, bounds[kitOf(d.name)] ?? 0)
        if (!r.ok) failed.push(`${d.name}: ${r.message}`)
      }
      expect(failed).toEqual([])
    }).pipe(Effect.provide(Testing.fixedText())))

  for (const [name, bug] of Record.toEntries(KNOWN)) {
    it.effect.fails(`${name} moves its other parts past its kit's k: ${bug}`, () =>
      Effect.gen(function*() {
        const d = Option.getOrThrow(Array.findFirst(types, (t) => t.name === name))
        const r = yield* DiagramLaws.smallEditSmallMoveLaw(d, d.guide.example, bounds[kitOf(d.name)] ?? 0)
        expect(r, r.message).toMatchObject({ ok: true })
      }).pipe(Effect.provide(Testing.fixedText())))
  }

  it("edits every type but info in the collection its drawing keys, pie's slices and the charts' rows among them", () => {
    const edited = Array.map(
      types,
      (d) => [d.name, Array.map(DiagramLaws.nodeEdits(d, d.guide.example), (e) => e.part)] as const
    )
    expect(Array.filter(edited, ([, parts]) => parts.length === 0)).toEqual([["info", []]])
    expect(
      Record.fromEntries(
        Array.filter(edited, ([n]) => ["pie", "xychart", "journey", "requirement"].includes(n))
      )
    )
      .toEqual({
        journey: ["tasks/#1", "tasks/n1-added"],
        pie: ["slices/Rats", "slices/Rats-added"],
        requirement: ["requirements/pay-added"],
        xychart: ["rows/Q3", "rows/Q3-added"]
      })
  })

  it.effect("a model with no part to edit fails, as a law that checks nothing does (info is one title)", () =>
    Effect.gen(function*() {
      const info = Option.getOrThrow(Array.findFirst(types, (d) => d.name === "info"))
      const r = yield* DiagramLaws.smallEditSmallMoveLaw(info, info.guide.example, 1)
      expect(r.ok).toBe(false)
      expect(r.message).toContain("checks nothing")
    }).pipe(Effect.provide(Testing.fixedText())))

  it("exempts info alone: its catalog has no collection, so it has no part to edit", () => {
    expect(KNOWN).toEqual({})
    const exempt = Array.filter(types, (d) => DiagramLaws.nodeEdits(d, d.guide.example).length === 0)
    expect(Array.map(exempt, (d) => [d.name, d.catalog.collections.length])).toEqual([["info", 0]])
  })

  it.effect("a requirement added with no relation takes the free end of its rank: pay and shop keep their x", () =>
    Effect.gen(function*() {
      const d = Option.getOrThrow(Array.findFirst(types, (t) => t.name === "requirement"))
      const [edit] = DiagramLaws.nodeEdits(d, d.guide.example)
      const before = (yield* Diagram.drawTotal(d, d.guide.example)).scene
      const after = (yield* Diagram.drawUnknown(d, edit?.model, { previous: before })).scene
      const xOf = (scene: typeof before, part: string) =>
        Option.getOrThrow(
          Array.findFirst(scene.marks, (m) => m.part === part && m.role === "node" && m._tag === "Rect")
            .pipe(Option.map((m) => (m._tag === "Rect" ? m.x : NaN)))
        )
      for (const part of ["requirements/pay", "elements/shop"]) expect(xOf(after, part), part).toBe(xOf(before, part))
      expect(xOf(after, "requirements/pay-added")).toBeGreaterThan(xOf(after, "elements/shop"))
      const r = yield* DiagramLaws.smallEditSmallMoveLaw(d, d.guide.example, bounds[kitOf(d.name)] ?? 0)
      expect(r, r.message).toMatchObject({ ok: true })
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
