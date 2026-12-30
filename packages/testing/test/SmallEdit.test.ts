/**
 * The small-edit law and the edits it makes: which part it takes and what is left, and how far the others move, over
 * the diagonal of a drawing 300 by 400, which is 500 px.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Part from "@effect-diagram/doc/Part"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Testing from "@effect-diagram/testing/testing"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { Boxes, boxesOf, type Fault, faulty, measured, type Model } from "./boxes.ts"

const { DiagramLaws } = Testing

const THREE: Model = {
  nodes: [{ id: "a", label: "A" }, { id: "b" }, { id: "c", label: "C", x: 260, y: 380 }],
  links: [{ from: "a", to: "b" }, { from: "b", to: "c" }, { from: "c", to: "a" }]
}

describe("the edits of a model", () => {
  it("add a copy of the last part under the key given, its label marked", () => {
    expect(Option.getOrThrow(DiagramLaws.addPart(Boxes, THREE, "new"))).toEqual({
      name: "added",
      part: "nodes/new",
      collection: "nodes",
      model: { ...THREE, nodes: [...THREE.nodes, { id: "new", label: "C+", x: 260, y: 380 }] }
    })
    const plain: Model = { nodes: [{ id: "a" }] }
    expect(Option.getOrThrow(DiagramLaws.addPart(Boxes, plain, "b")).model).toEqual({
      nodes: [{ id: "a" }, { id: "b" }]
    })
  })

  it("take the last part away with each line that ends on it, then add one", () => {
    const [removed, added] = DiagramLaws.nodeEdits(Boxes, THREE)
    expect(removed).toEqual({
      name: "removed",
      part: "nodes/c",
      collection: "nodes",
      model: { nodes: Array.take(THREE.nodes, 2), links: [{ from: "a", to: "b" }] }
    })
    expect(added).toEqual(Option.getOrThrow(DiagramLaws.addPart(Boxes, THREE, "c-added")))
  })

  it("only add to a model of one part, and are none for a model of none", () => {
    expect(Array.map(DiagramLaws.nodeEdits(Boxes, { nodes: [{ id: "a" }] }), (e) => e.part)).toEqual(["nodes/a-added"])
    expect(DiagramLaws.nodeEdits(Boxes, { nodes: [] })).toEqual([])
    expect(DiagramLaws.addPart(Boxes, { nodes: [] }, "x")).toEqual(Option.none())
  })

  // A type with two collections of nodes, two of items and one of groups, and the number of each a model has.
  const list = (role: Part.Role) => Part.collection(Schema.Struct({ id: Part.Id }), { role })
  const Many = Diagram.make(
    Schema.Struct({
      frames: list("group"),
      early: list("item"),
      late: list("item"),
      first: list("node"),
      second: list("node")
    }),
    {
      name: "many",
      drawing: () => Effect.succeed(Scene.empty(1, 1)),
      guide: { use: "Lists.", avoid: "Else.", example: { frames: [], early: [], late: [], first: [], second: [] } }
    }
  )
  // `Array.makeBy` makes one at the least.
  const some = (key: string, n: number) => (n === 0 ? [] : Array.makeBy(n, (i) => ({ id: `${key}${i}` })))
  const picks: ReadonlyArray<
    readonly [string, readonly [number, number, number, number, number], ReadonlyArray<string>]
  > = [
    ["the first nodes there are two of", [3, 3, 3, 1, 2], ["second/second1", "second/second1-added"]],
    ["the first nodes of all, where both have two", [0, 0, 0, 2, 3], ["first/first1", "first/first1-added"]],
    ["the first nodes there is one of, before any items", [3, 3, 3, 0, 1], ["second/second0-added"]],
    ["the last items there are two of", [3, 2, 1, 0, 0], ["early/early1", "early/early1-added"]],
    ["the last items of all, where both have two", [0, 2, 3, 0, 0], ["late/late2", "late/late2-added"]],
    ["the last items there is one of", [2, 1, 1, 0, 0], ["late/late0-added"]],
    ["groups, where there is nothing else", [2, 0, 0, 0, 0], ["frames/frames1", "frames/frames1-added"]]
  ]
  for (const [name, [frames, early, late, first, second], parts] of picks) {
    it(`edit ${name}`, () => {
      const model = {
        frames: some("frames", frames),
        early: some("early", early),
        late: some("late", late),
        first: some("first", first),
        second: some("second", second)
      }
      expect(Array.map(DiagramLaws.nodeEdits(Many, model), (e) => e.part)).toEqual(parts)
    })
  }

  it("name a part with no id by its place, and by the field its collection is keyed by", () => {
    const named = (id: string | undefined, item: Schema.Codec<{ readonly id?: string; readonly label: string }>) =>
      Diagram.make(Schema.Struct({ rows: Part.collection(item, { role: "item", id }) }), {
        name: "rows",
        drawing: () => Effect.succeed(Scene.empty(1, 1)),
        guide: { use: "Rows.", avoid: "Else.", example: { rows: [] } }
      })
    const Row = Schema.Struct({ id: Schema.optionalKey(Part.Id), label: Schema.String })
    const rows = { rows: [{ label: "x" }, { label: "y" }] }
    expect(Array.map(DiagramLaws.nodeEdits(named(undefined, Row), rows), (e) => e.part)).toEqual([
      "rows/#1",
      "rows/n1-added"
    ])
    const [removed, added] = DiagramLaws.nodeEdits(named("label", Row), rows)
    expect(removed?.part).toBe("rows/y")
    // Its key is its label, so the copy is marked by it alone.
    expect(added?.model).toEqual({ rows: [{ label: "x" }, { label: "y" }, { label: "y-added" }] })
  })
})

describe("smallEditSmallMoveLaw", () => {
  /** A drawing of a model without its last box that has the first 30 px right and 40 px down: 50 px from where it was. */
  const shifts: Fault = (scene, model) =>
    model.nodes.length < 3 ? boxesOf(scene, "nodes/a", (b) => ({ x: b.x + 30, y: b.y + 40 })) : scene
  const PLAIN: Model = { nodes: [{ id: "a" }, { id: "b" }, { id: "c", x: 260, y: 380 }] }
  const [removal] = DiagramLaws.nodeEdits(Boxes, PLAIN)
  const edits = removal === undefined ? [] : [removal]

  it.effect("measures the mean move of the parts left alone, over the diagonal", () =>
    measured(Effect.gen(function*() {
      if (removal === undefined) throw new Error("no edit")
      // Of the two left, one moves 50 px and one stays: 25 of 500.
      expect(yield* DiagramLaws.displacement(faulty(shifts), PLAIN, removal)).toBeCloseTo(0.05, 12)
      expect(yield* DiagramLaws.displacement(Boxes, PLAIN, removal)).toBe(0)
    })))

  it.effect("holds up to the bound it is given, and says past it which edit moved them and how far", () =>
    measured(Effect.gen(function*() {
      yield* DiagramLaws.smallEditSmallMoveLaw(faulty(shifts), PLAIN, 0.0501, { edits })
      const broke = yield* Effect.flip(DiagramLaws.smallEditSmallMoveLaw(faulty(shifts), PLAIN, 0.0499, { edits }))
      expect(broke.law).toBe("smallEditSmallMove")
      expect(broke.message).toBe(
        "does not hold: with nodes/c removed, the other parts move by k = 0.0499 at most (they moved 0.050)"
      )
    })))

  it.effect("makes its own edits unless it is given some", () =>
    measured(Effect.gen(function*() {
      yield* DiagramLaws.smallEditSmallMoveLaw(Boxes, THREE, 0)
      const broke = yield* Effect.flip(DiagramLaws.smallEditSmallMoveLaw(faulty(shifts), PLAIN, 0))
      expect(broke.message).toMatch(/^does not hold: with nodes\/c removed, /)
      const grows: Fault = (scene, model) =>
        model.nodes.length > 3 ? boxesOf(scene, "nodes/b", (b) => ({ y: b.y + 9 })) : scene
      const added = yield* Effect.flip(DiagramLaws.smallEditSmallMoveLaw(faulty(grows), PLAIN, 0))
      // One of three moves 9 px: 3 of 500.
      expect(added.message).toBe(
        "does not hold: with nodes/c-added added, the other parts move by k = 0 at most (they moved 0.006)"
      )
    })))

  const checksNothing: ReadonlyArray<
    readonly [string, Model, ReadonlyArray<Testing.DiagramLaws.SmallEdit> | undefined, string]
  > = [
    [
      "a model with no part to edit",
      { nodes: [] },
      undefined,
      "does not hold: the model has a part to add or remove (a law that edits nothing checks nothing)"
    ],
    [
      "an edit that leaves no part to measure",
      { nodes: [{ id: "a" }] },
      [{ name: "removed", part: "nodes/a", collection: "nodes", model: { nodes: [] } }],
      "does not hold: with nodes/a removed, a part left alone is measured"
    ]
  ]
  for (const [name, model, given, message] of checksNothing) {
    it.effect(`fails on ${name}`, () =>
      measured(Effect.gen(function*() {
        const broke = yield* Effect.flip(DiagramLaws.smallEditSmallMoveLaw(Boxes, model, 1, { edits: given }))
        expect(broke.message).toBe(message)
      })))
  }

  it.effect("fails where the model drawn again from its own drawing is another", () =>
    measured(Effect.gen(function*() {
      const drifts: Fault = (scene, _, attempt) =>
        attempt.previous === undefined ? scene : { ...scene, width: scene.width + 1 }
      const broke = yield* Effect.flip(DiagramLaws.smallEditSmallMoveLaw(faulty(drifts), PLAIN, 1))
      expect(broke.message).toBe("does not hold: the model drawn again from its own drawing is the same drawing")
    })))

  it.effect("draws every drawing by the layout it is given", () =>
    measured(Effect.gen(function*() {
      const seen = new Set<unknown>()
      const spying: Fault = (scene, _, attempt) => {
        seen.add(attempt.settings.engine)
        return scene
      }
      yield* DiagramLaws.smallEditSmallMoveLaw(faulty(spying), PLAIN, 0, { layout: { engine: "rows" } })
      expect([...seen]).toEqual(["rows"])
    })))
})
