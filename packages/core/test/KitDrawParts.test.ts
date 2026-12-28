/**
 * What `kit/Draw` has for a type's parts: `partsOf`, one way of taking a drawing apart into a visual of them, each leaf
 * sized as asked (the rest of the drawing from its corner, or as far as its marks reach), which compiles back to the
 * drawing; and for their drags `valueDrag`, a part turned along a scale, and `endMoved`, which end of a line a choice
 * moves, and onto what.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as DragTarget from "@effect-diagram/core/DragTarget"
import * as Draw from "@effect-diagram/core/kit/Draw"
import * as Sheet from "@effect-diagram/core/kit/Sheet"
import * as Part from "@effect-diagram/doc/Part"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Visual from "@effect-diagram/scene/Visual"
import * as Text from "@effect-diagram/text/Text"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { measured } from "./fixtures.ts"

const drawing: Scene.Scene = {
  ...Scene.empty(100, 100),
  marks: [
    { _tag: "Rect", id: "a", part: "nodes/a", role: "node", x: 10.5, y: 20, width: 30, height: 10 },
    { _tag: "Rect", id: "t", role: "title", x: 0, y: 0, width: 50, height: 8 }
  ]
}

const prepared = (v: Visual.Visual) => Visual.prepare(v, { measure: Text.measureBuiltin })

describe("kit/Draw partsOf", () => {
  it.effect("sizes a part's leaf as the rest of the drawing from its corner, or as far as its marks reach", () =>
    Effect.gen(function*() {
      const box = (sizing: Draw.Sizing) =>
        Effect.map(prepared(Draw.partsOf(drawing, undefined, sizing)), (p) => Option.getOrThrow(p.boxOf("nodes/a")))
      expect(yield* box("rest")).toEqual({ x: 10, y: 20, width: 90, height: 80 })
      expect(yield* box("reach")).toEqual({ x: 10, y: 20, width: 31, height: 10 })
    }))

  it.effect("compiles back to the drawing's marks, sized either way", () =>
    Effect.gen(function*() {
      for (const sizing of ["rest", "reach"] as const) {
        expect((yield* prepared(Draw.partsOf(drawing, undefined, sizing))).scene.marks).toEqual(drawing.marks)
      }
    }))
})

/** Dials, each turned to a number, and lamps in a row, which may be put in another order. */
const Panel = Schema.Struct({
  dials: Part.collection(Schema.Struct({ id: Part.Id, turn: Schema.Finite }), { role: "item" }),
  lamps: Part.collection(Schema.Struct({ id: Part.Id }), { role: "item", order: true })
})
type Panel = typeof Panel.Type

const options: Diagram.Options<Panel> = {
  name: "panel",
  // Every part a box of 30, the lamps in a row under the dials.
  drawing: ({ dials, lamps }, attempt) => {
    const s = Sheet.sheet("panel", {}, attempt, { collections: [{ key: "dials" }, { key: "lamps" }] })
    Array.forEach(dials, ({ id }, i) => s.rect(`dials/${id}`, id, [i * 50, 0, 30, 30], { fill: "surface" }))
    Array.forEach(lamps, ({ id }, i) => s.rect(`lamps/${id}`, id, [i * 50, 80, 30, 30], { fill: "surface" }))
    return s.done()
  },
  guide: { use: "Dials and lamps.", avoid: "Anything else.", example: { dials: [], lamps: [] } }
}

describe("valueDrag", () => {
  const Plain = Diagram.make(Panel, options)
  /** The panel whose dials turn by two, to ten at most. */
  const Turning = Diagram.make(Panel, {
    ...options,
    drag: Draw.valueDrag((model, { collection, id }) =>
      Option.map(
        collection === "dials" ? Array.findFirst(model.dials, (d) => d.id === id) : Option.none(),
        ({ turn }) =>
          [
            [{ path: `/dials/${id}/turn`, value: turn, min: 0, max: 10, step: 2 }],
            ([to = turn]: ReadonlyArray<number>) => `Turn ${id} to ${to}`
          ] as const
      )
    )
  })
  const model: Panel = { dials: [{ id: "a", turn: 3 }, { id: "b", turn: 5 }], lamps: [{ id: "x" }, { id: "y" }] }
  const movesOf = (type: typeof Plain, part: Part.Ref) =>
    Effect.map(
      Effect.provide(Diagram.drawTotal(type, model), measured),
      ({ scene }) => Array.map(DragTarget.moves(type, model, scene, part), (c) => c.label)
    )

  it.effect("turns a part whose numbers the type gives, from where it is by the type's step", () =>
    Effect.gen(function*() {
      const labels = yield* movesOf(Turning, { collection: "dials", id: "b" })
      expect(Array.sort(labels, String.Order)).toEqual(["Turn b to 3", "Turn b to 7"])
      expect(yield* movesOf(Plain, { collection: "dials", id: "b" })).toEqual([])
    }))

  it.effect("leaves every other part the moves it has", () =>
    Effect.gen(function*() {
      const lamp = { collection: "lamps", id: "x" }
      expect(yield* movesOf(Turning, lamp)).toEqual(["Put x after y"])
      expect(yield* movesOf(Plain, lamp)).toEqual(["Put x after y"])
    }))
})

describe("endMoved", () => {
  const line = { collection: "lines", id: "a->b" }
  const choice = (key: string): DragTarget.Choice => ({ key, gesture: "end", label: "", patch: [], layout: [] })
  const cases: ReadonlyArray<readonly [string, Part.Ref, key: string, readonly [end: string, id: string] | undefined]> =
    [
      ["reads the end moved and the part it lands on", line, "end:to:rooms/hall", ["to", "hall"]],
      ["reads the other end the same way", line, "end:from:rooms/hall", ["from", "hall"]],
      ["keeps the colons of an id", line, "end:to:rooms/hall:2:b", ["to", "hall:2:b"]],
      ["keeps the slashes of an id", line, "end:to:rooms/hall/2", ["to", "hall/2"]],
      ["is none for an end onto another collection", line, "end:to:chairs/hall", undefined],
      ["is none for a collection that only starts alike", line, "end:to:roomsets/hall", undefined],
      ["is none for a part of another collection", { collection: "rooms", id: "a" }, "end:to:rooms/hall", undefined],
      ["is none for another gesture", line, "into:to:rooms/hall", undefined],
      ["is none where no end is named", line, "end::rooms/hall", undefined],
      ["is none where nothing is landed on", line, "end:to", undefined]
    ]
  for (const [name, part, key, expected] of cases) {
    it(name, () => {
      expect(Draw.endMoved(part, choice(key), "lines", "rooms")).toEqual(
        Option.map(Option.fromUndefinedOr(expected), ([end, id]) => ({ end, id }))
      )
    })
  }
})
