/**
 * A swimlane diagram's lanes: which band each step is drawn in, how the bands stand against each other whichever way the
 * flow reads, and which lanes a line's end may be moved to.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as DragTarget from "@effect-diagram/core/DragTarget"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Testing from "@effect-diagram/testing/testing/text"
import { Swimlane } from "@effect-diagram/types/types/swimlane"
import { mermaid } from "@effect-diagram/types/types/swimlane/mermaid"
import { describe, expect, it, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { isPath, isText } from "./tags.ts"
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(Swimlane, mermaid)
const draw = (model: Swimlane, direction: "LR" | "TB" | "RL" | "BT") =>
  td.drawing().succeedEffect({ ...model, layout: { direction } }, { width: 1440 })
const { box, lines } = TestDiagram.Asserts

/** Where a part's box starts and ends across the lanes and along the flow. */
const spanOf = (scene: Scene.Scene, id: string, down: boolean) => {
  const { height, width, x, y } = box(scene, id)
  const across = [x, x + width] as const
  const along = [y, y + height] as const
  return down ? { across, along } : { across: along, along: across }
}
const inside = ([a, b]: readonly [number, number], [from, to]: readonly [number, number]) => a >= from && b <= to

const shop: Swimlane = {
  nodes: [
    { id: "ask", group: "buyer" },
    { id: "check", group: "shop" },
    { id: "pack", group: "shop" },
    { id: "send", group: "store" },
    { id: "get", group: "buyer" }
  ],
  groups: [{ id: "buyer", label: "Buyer" }, { id: "shop", label: "Shop" }, { id: "store", label: "Store" }],
  edges: [
    { from: "ask", to: "check" },
    { from: "check", to: "pack" },
    { from: "pack", to: "send" },
    { from: "send", to: "get" }
  ]
}

layer(Testing.TestTextMetrics.layer())("a swimlane diagram's lanes", (it) => {
  const ways = [["LR", false, 1], ["RL", false, -1], ["TB", true, 1], ["BT", true, -1]] as const
  for (const [direction, down, way] of ways) {
    it.effect(`hold their own steps, in the groups' order, as long as each other, when the flow reads ${direction}`, () =>
      Effect.gen(function*() {
        const { problems, scene } = yield* draw(shop, direction)
        expect(problems).toEqual([])
        const at = (id: string) => spanOf(scene, id, down)
        const bands = Array.map(["buyer", "shop", "store"], (id) => at(`groups/${id}`))
        Array.forEach(Array.zip(bands, Array.drop(bands, 1)), ([one, next]) => {
          expect(next.across[0]).toBeGreaterThan(one.across[1])
          expect(next.along).toEqual([expect.closeTo(one.along[0], 6), expect.closeTo(one.along[1], 6)])
        })
        for (const { group = "", id } of shop.nodes) {
          const step = at(`nodes/${id}`)
          const band = at(`groups/${group}`)
          expect([inside(step.across, band.across), inside(step.along, band.along)], id).toEqual([true, true])
        }
        // The flow runs one way: each step is past the one before it.
        for (const { from, to } of shop.edges) {
          const one = at(`nodes/${from}`).along[0]
          const next = at(`nodes/${to}`).along[0]
          expect((next - one) * way, `${from} to ${to}`).toBeGreaterThan(0)
        }
      }))
  }

  for (const down of [true, false]) {
    const direction = down ? "TB" : "LR"
    it.effect(`steps in no lane stand past the last one, in none, when the flow reads ${direction}`, () =>
      Effect.gen(function*() {
        const { scene } = yield* draw({ ...shop, nodes: [...shop.nodes, { id: "loose" }] }, direction)
        const last = spanOf(scene, "groups/store", down)
        expect(spanOf(scene, "nodes/loose", down).across[0]).toBeGreaterThan(last.across[1])
      }))

    it.effect(`a group in a lane stays in it with its steps, when the flow reads ${direction}`, () =>
      Effect.gen(function*() {
        const model: Swimlane = {
          nodes: [{ id: "a", group: "one" }, { id: "b", group: "in" }, { id: "c", group: "in" }, {
            id: "d",
            group: "two"
          }],
          groups: [{ id: "one", label: "One" }, { id: "two", label: "Two" }, { id: "in", label: "In", parent: "two" }],
          edges: [{ from: "a", to: "b" }, { from: "b", to: "c" }, { from: "c", to: "d" }]
        }
        const { scene } = yield* draw(model, direction)
        const at = (id: string) => spanOf(scene, id, down)
        const two = at("groups/two")
        const within = at("groups/in")
        expect([inside(within.across, two.across), inside(within.along, two.along)]).toEqual([true, true])
        for (const id of ["b", "c"]) {
          const step = at(`nodes/${id}`)
          expect([inside(step.across, within.across), inside(step.along, within.along)], id).toEqual([true, true])
        }
        expect(inside(at("nodes/d").across, two.across)).toBe(true)
        expect(inside(at("nodes/d").along, within.along)).toBe(false)
      }))
  }

  it.effect("a lane with no step has a band all the same, as wide as its name", () =>
    Effect.gen(function*() {
      const model: Swimlane = {
        nodes: [{ id: "a", group: "one" }],
        groups: [{ id: "one", label: "One" }, { id: "none", label: "Nobody at all is here" }],
        edges: []
      }
      const { scene } = yield* draw(model, "TB")
      const band = spanOf(scene, "groups/none", true)
      const names = Array.filter(scene.marks, (m) => isText(m) && m.part === "groups/none")
      const within = Array.map(names, (name) => {
        const words = spanOf(scene, name.id, true)
        return [inside(words.across, band.across), inside(words.along, band.along)]
      })
      expect(within).toEqual([[true, true]])
      expect(band.across[0]).toBeGreaterThan(spanOf(scene, "groups/one", true).across[1])
    }))

  it.effect("a line to a lane ends at its first step", () =>
    Effect.gen(function*() {
      const model: Swimlane = {
        nodes: [{ id: "a", group: "one" }, { id: "b", group: "two" }, { id: "c", group: "two" }],
        groups: [{ id: "one", label: "One" }, { id: "two", label: "Two" }],
        edges: [{ from: "b", to: "c" }, { from: "a", to: "two", id: "to", head: "none" }]
      }
      const { scene } = yield* draw(model, "LR")
      const points = Array.flatMap(scene.marks, (m) =>
        m.id === "edges/to" && isPath(m) ? (m.outline.contours[0]?.points ?? []) : [])
      const x = points.at(-2) ?? 0
      const y = points.at(-1) ?? 0
      const { across, along } = spanOf(scene, "nodes/b", false)
      expect([x >= along[0] - 1, x <= along[1] + 1, y >= across[0] - 1, y <= across[1] + 1]).toEqual([
        true,
        true,
        true,
        true
      ])
    }))

  it.effect("a line's end can be moved to a lane or a group that holds a step, at any depth, and to no empty one", () =>
    Effect.gen(function*() {
      const model: Swimlane = {
        nodes: [{ id: "a", group: "one" }, { id: "b", group: "one" }, { id: "c", group: "deep" }],
        groups: [
          { id: "one", label: "One" },
          { id: "two", label: "Two" },
          { id: "deep", label: "Deep", parent: "two" },
          { id: "none", label: "None" },
          { id: "hollow", label: "Hollow", parent: "one" }
        ],
        edges: [{ from: "a", to: "b", id: "e" }]
      }
      const { scene } = yield* draw(model, "LR")
      const moves = DragTarget.moves(Swimlane, model, scene, { collection: "edges", id: "e" })
      const ends = Array.dedupe(
        Array.flatMap(
          moves,
          ({ patch }) => Array.flatMap(patch, (op) => ("value" in op && /\/(from|to)$/.test(op.path) ? [op.value] : []))
        )
      )
      for (const id of ["c", "one", "two", "deep"]) expect(ends, id).toContain(id)
      for (const id of ["none", "hollow"]) expect(ends, id).not.toContain(id)
    }))
})

describe("a swimlane diagram's words", () => {
  it("its alt text counts lanes, not the groups in them", () => {
    const groups = [...(shop.groups ?? []), { id: "in", label: "In", parent: "shop" }]
    expect(Diagram.describe(Swimlane, { ...shop, title: "Order", groups })).toBe(
      "Order: a swimlane diagram of 5 steps and 4 lines in 3 lanes: Buyer; Shop; Store."
    )
  })

  it("is read under its own header, with or without a direction, and written under it", () => {
    for (const [header, direction] of [["swimlane-beta", undefined], ["swimlane-beta TB", "TB"]] as const) {
      const { model, problems } = td.reading().all(`${header}\nsubgraph one\na --> b\nend`)
      expect(problems).toEqual([])
      expect([model?.groups, model?.edges, model?.layout?.direction]).toEqual([
        [{ id: "one" }],
        [{ from: "a", to: "b" }],
        direction
      ])
      expect(model && lines(td.writing().succeed(model).text)[0]).toBe(header)
    }
    expect(td.reading().all("flowchart LR\na --> b").model).toBe(undefined)
  })
})
