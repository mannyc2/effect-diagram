/** Groups of a draft that are in each other are drawn, the first of them round the other, in every type whose groups nest. */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import type * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing/text"
import { AgentFlow } from "effect-diagram/types/agentflow"
import { ArchitectureDiagram } from "effect-diagram/types/architecture"
import { C4Diagram } from "effect-diagram/types/c4"
import { ClassDiagram } from "effect-diagram/types/class"
import { ErDiagram } from "effect-diagram/types/er"
import { Flowchart } from "effect-diagram/types/flowchart"
import { StateDiagram } from "effect-diagram/types/state"
import { Swimlane } from "effect-diagram/types/swimlane"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { isRect } from "./tags.ts"

const rectOf = (scene: Scene.Scene, id: string) => {
  const m = Option.getOrUndefined(Array.findFirst(scene.marks, (m) => m.id === id))
  if (m === undefined || !isRect(m)) throw new Error(`${id} is no box`)
  return m
}

/** Whether a box is inside another, their edges at most touching. */
const isIn = (b: Scene.Box, o: Scene.Box) =>
  b.x >= o.x && b.y >= o.y && b.x + b.width <= o.x + o.width && b.y + b.height <= o.y + o.height

/** What a model draws, its checks not asked. */
const drawOf = <M>(type: Diagram.Drawable<M>, model: NoInfer<M>) =>
  Effect.map(Diagram.draw(type, model), ({ problems, scene }) => ({ problems, scene })).pipe(
    Effect.provide(Testing.fixedText())
  )

describe("kit/Graph: groups in each other", () => {
  it.effect("draw as the first of them round the other, in every type whose groups nest", () =>
    Effect.gen(function*() {
      // `out` says that it is in `in`, which is in `out`: the Schemas refuse it, and a draft may have it.
      const ring = [{ id: "out", parent: "in" }, { id: "in", parent: "out" }]
      const boundaries = [{ id: "out", boundary: "in" }, { id: "in", boundary: "out" }]
      const types = [
        ["flows", "steps/a", drawOf(AgentFlow, { flows: ring, steps: [{ id: "a", flow: "in" }], lines: [] })],
        [
          "groups",
          "services/a",
          drawOf(ArchitectureDiagram, {
            groups: ring,
            services: [{ id: "a", group: "in" }],
            edges: []
          })
        ],
        [
          "boundaries",
          "elements/a",
          drawOf(C4Diagram, {
            boundaries,
            elements: [{ id: "a", kind: "system", boundary: "in" }],
            relations: []
          })
        ],
        [
          "namespaces",
          "classes/a",
          drawOf(ClassDiagram, {
            namespaces: ring,
            classes: [{ id: "a", namespace: "in" }],
            relations: []
          })
        ],
        [
          "frames",
          "entities/a",
          drawOf(ErDiagram, {
            frames: ring,
            entities: [{ id: "a", frame: "in" }],
            relationships: []
          })
        ],
        ["groups", "nodes/a", drawOf(Flowchart, { groups: ring, nodes: [{ id: "a", group: "in" }], edges: [] })],
        ["groups", "nodes/a", drawOf(Swimlane, { groups: ring, nodes: [{ id: "a", group: "in" }], edges: [] })],
        ["states", "states/a", drawOf(StateDiagram, { states: [...ring, { id: "a", parent: "in" }], transitions: [] })]
      ] as const
      for (const [groups, node, draws] of types) {
        const { problems, scene } = yield* draws
        const inner = rectOf(scene, `${groups}/in`)
        const outer = rectOf(scene, `${groups}/out`)
        const a = scene.points[node] ?? { x: NaN, y: NaN }
        expect(problems, node).toEqual([])
        expect([isIn(inner, outer), isIn({ ...a, width: 0, height: 0 }, inner)], node).toEqual([true, true])
      }
    }))
})
