/**
 * An engine a host offers by name (`Layout.register`) reaches a group of a drawing: a type's drawing is handed it beside
 * the type's own, and the group whose `Group` rule names it is placed by it.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Layout from "@effect-diagram/layout/Layout"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Text from "@effect-diagram/text/Text"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { Toy } from "./toy.ts"

const node = (id: string, group?: string) => ({ id, width: 60, height: 30, ...(group === undefined ? {} : { group }) })

/** Two parts in a group, and one after it. */
const grouped: Layout.Graph = {
  direction: "TB",
  nodes: [node("x", "g"), node("y", "g"), node("t")],
  edges: [{ id: "xy", from: "x", to: "y" }, { id: "yt", from: "y", to: "t" }],
  groups: [{ id: "g", padding: 16 }],
  rules: []
}

describe("an engine a host offers", () => {
  it.effect("places the group whose rule names it, in a draw", () =>
    Effect.gen(function*() {
      let placed = 0
      const offered = Layout.engine({
        name: "offered",
        honors: [],
        run: (graph, spacing) => {
          placed++
          return Layout.grid.run(graph, spacing)
        }
      })
      const drawn = yield* Diagram.draw(
        {
          ...Toy,
          drawing: (_, ctx) => {
            const picked = Layout.pick(ctx.engines, ctx.settings, Layout.layered)
            const graph = { ...grouped, rules: ctx.settings.rules ?? [] }
            return Effect.map(
              picked.engine.run(graph, { node: 24, rank: 48, edge: 12 }, { engines: ctx.engines }),
              (p) => ({ ...Scene.empty(p.width, p.height), layout: [...picked.problems, ...(p.problems ?? [])] })
            )
          }
        },
        { nodes: [], edges: [] },
        { width: 900, layout: { rules: [{ _tag: "Group", group: "g", engine: "offered" }] } }
      ).pipe(Effect.provide(Layer.merge(Text.layerBuiltin, Layout.register([offered]))))
      expect(placed).toBeGreaterThan(0)
      expect(Array.some(drawn.problems, (p) => p.code === "unknown-engine")).toBe(false)
    }))
})
