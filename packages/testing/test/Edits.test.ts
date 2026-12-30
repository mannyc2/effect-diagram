/** `arbitrary`, a type's random models, and `edits`, random edits of one: both are the type's own, whatever is drawn. */
import * as Data from "@effect-diagram/doc/Data"
import * as Patch from "@effect-diagram/doc/Patch"
import * as Testing from "@effect-diagram/testing/testing"
import { describe, expect, it } from "@effect/vitest"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as EffectData from "effect/Data"
import * as Effect from "effect/Effect"
import * as Order from "effect/Order"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as String from "effect/String"
import { Boxes, type Model, Model as BoxesModel } from "./boxes.ts"

/** Every string in a value, its keys too. */
const strings = (u: unknown): ReadonlyArray<string> =>
  Predicate.isString(u)
    ? [u]
    : Array.isArray(u)
    ? Array.flatMap(u, strings)
    : Predicate.isObject(u)
    ? Array.flatMap(Record.toEntries(u), ([k, v]) => [k, ...strings(v)])
    : []
/** Whether a string is well-formed UTF-16: `encodeURIComponent` throws on half of a pair. */
const wellFormed = (s: string) => Result.isSuccess(Result.try(() => encodeURIComponent(s)))

const isFalsified = EffectData.taggedEnum<Arbitrary.CheckResult<ReadonlyArray<Testing.Edit<Model>>, never>>()
  .$is("Falsified")

const ids = (model: Model) => Array.map(model.nodes, (n) => n.id)
/** The names a model's lines and boxes give of others that no part has. */
const lost = (model: Model) => {
  const groups = Array.map(model.groups ?? [], (g) => g.id)
  return [
    ...Array.filter(Array.flatMap(model.links ?? [], (l) => [l.from, l.to]), (id) => !ids(model).includes(id)),
    ...Array.filter(Array.flatMap(model.nodes, (n) => (n.in === undefined ? [] : [n.in])), (id) => !groups.includes(id))
  ]
}

describe("arbitrary", () => {
  const drawn = Arbitrary.sampleEffect(Testing.arbitrary(Boxes), { count: 60, seed: 7, size: 8 })

  it.effect("draws models that check, whose names of other parts all name one", () =>
    Effect.gen(function*() {
      const models = yield* drawn
      expect(models).toHaveLength(60)
      expect(Array.filter(models, (m) => Result.isFailure(Data.check(Boxes.schema, m)))).toEqual([])
      expect(Array.flatMap(models, lost)).toEqual([])
      // Some of them have what could have been lost.
      expect(Array.some(models, (m) => (m.links ?? []).length > 1)).toBe(true)
      expect(Array.some(models, (m) => Array.some(m.nodes, (n) => n.in !== undefined))).toBe(true)
    }))

  it.effect("draws no string with half a pair, which the Schema by itself does", () =>
    Effect.gen(function*() {
      const raw = yield* Arbitrary.sampleEffect(Arbitrary.schema(BoxesModel), { count: 200, seed: 7, size: 8 })
      expect(Array.every(Array.flatMap(raw, strings), wellFormed)).toBe(false)
      const models = yield* Arbitrary.sampleEffect(Testing.arbitrary(Boxes), { count: 200, seed: 7, size: 8 })
      expect(Array.filter(Array.flatMap(models, strings), (s) => !wellFormed(s))).toEqual([])
    }))
})

describe("edits", () => {
  const START: Model = {
    nodes: [{ id: "a", label: "A" }, { id: "b", in: "g" }, { id: "c", x: 9 }],
    links: [{ from: "a", to: "b" }, { from: "b", to: "c" }],
    groups: [{ id: "g" }]
  }
  const sorted = (model: Model) => Array.sort(ids(model), Order.String)

  /** What an edit did to the boxes or to the model's own fields; other parts' edits are told as such. */
  const kindOf = (a: Model, b: Model): string => {
    if (b.nodes.length > a.nodes.length) return "added"
    if (b.nodes.length < a.nodes.length) return "removed"
    if (!Patch.same(sorted(a), sorted(b))) return "renamed"
    if (!Patch.same(ids(a), ids(b))) return "moved"
    // A frame renamed or taken away changes what each box in it says it is in.
    if (!Patch.same(a.groups, b.groups)) return "another part"
    if (!Patch.same(a.nodes, b.nodes)) return "changed"
    return Patch.same(a.links, b.links) ? "a field set" : "another part"
  }
  /** Each edit of many runs, with the model it was made on. */
  const made = Effect.map(
    Arbitrary.sampleEffect(Testing.edits(Boxes, START), { count: 80, seed: 1, size: 8 }),
    Array.flatMap((run) => Array.map(run, (edit, i) => ({ edit, from: run[i - 1]?.model ?? START })))
  )

  it.effect("each apply to the model the ones before it left, and leave the model they say, which checks", () =>
    Effect.gen(function*() {
      const all = yield* made
      expect(all.length).toBeGreaterThan(100)
      for (const { edit, from } of all) {
        expect(edit.patch.length).toBeGreaterThan(0)
        expect(Result.getOrThrow(Patch.apply(Boxes)(from, edit.patch))).toEqual(edit.model)
        expect(Result.isSuccess(Data.check(Boxes.schema, edit.model))).toBe(true)
        expect(lost(edit.model)).toEqual([])
      }
    }))

  it.effect("are of every kind: a part added, removed, renamed, moved and changed, and a field set", () =>
    Effect.gen(function*() {
      const kinds = Array.dedupe(Array.map(yield* made, ({ edit, from }) => kindOf(from, edit.model)))
      expect(Array.sort(kinds, Order.String)).toEqual([
        "a field set",
        "added",
        "another part",
        "changed",
        "moved",
        "removed",
        "renamed"
      ])
    }))

  it.effect("rename a part after itself with a number, and add one under an id of its own", () =>
    Effect.gen(function*() {
      for (const { edit, from } of yield* made) {
        const fresh = Array.filter(ids(edit.model), (id) => !ids(from).includes(id))
        const gone = Array.filter(ids(from), (id) => !ids(edit.model).includes(id))
        const kind = kindOf(from, edit.model)
        if (kind === "added") {
          expect(fresh).toHaveLength(1)
          expect(gone).toEqual([])
        }
        if (kind === "renamed") expect(String.replace(`${fresh[0]}`, /_\d+$/, "")).toBe(gone[0])
      }
    }))

  it.effect("change a part of a collection into what a part of that collection may be, its id kept", () =>
    Effect.gen(function*() {
      const changed = Array.filter(yield* made, ({ edit, from }) => kindOf(from, edit.model) === "changed")
      expect(changed.length).toBeGreaterThan(3)
      for (const { edit, from } of changed) {
        const others = Array.filter(edit.model.nodes, (n, i) => !Patch.same(n, from.nodes[i]))
        expect(others).toHaveLength(1)
        expect(ids(edit.model)).toEqual(ids(from))
      }
    }))

  it.effect("are at most eight, or as many as `count` says", () =>
    Effect.gen(function*() {
      const most = (count: number | undefined) =>
        Effect.map(
          Arbitrary.sampleEffect(Testing.edits(Boxes, START, { count }), { count: 60, seed: 2, size: 30 }),
          Array.reduce(0, (longest, run) => Math.max(longest, run.length))
        )
      expect(yield* most(undefined)).toBe(8)
      expect(yield* most(3)).toBe(3)
      expect(yield* most(0)).toBe(0)
    }))

  it.effect("begin by adding a part or setting a field where a model has no part to remove, rename, move or change", () =>
    Effect.gen(function*() {
      const none: Model = { nodes: [] }
      const runs = yield* Arbitrary.sampleEffect(Testing.edits(Boxes, none), { count: 80, seed: 3, size: 8 })
      const firsts = Array.flatMap(runs, (run) => Array.take(run, 1))
      const kinds = Array.dedupe(Array.map(firsts, (edit) => kindOf(none, edit.model)))
      expect(kinds).toContain("added")
      // Of the other parts, too, there is none yet: one of them can only have been added.
      expect(Array.difference(kinds, ["added", "another part", "a field set"])).toEqual([])
    }))

  it.effect("shrink, where a run of them breaks a property, to the one edit that breaks it", () =>
    Effect.gen(function*() {
      const result = yield* Arbitrary.checkEffect(
        Testing.edits(Boxes, START),
        (run) => Array.every(run, (edit) => ids(edit.model).includes("a")),
        { seed: 3, runs: 200 }
      )
      const [only, ...more] = isFalsified(result) ? result.shrunkInput : []
      expect(more).toEqual([])
      // A change keeps a box's id and a move keeps them all, so this one takes `a` away or gives it another id.
      const model = only?.model ?? START
      expect(["removed", "renamed"]).toContain(kindOf(START, model))
      expect(ids(model)).not.toContain("a")
    }))
})
