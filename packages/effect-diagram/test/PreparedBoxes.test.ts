/**
 * The box a drawing's prepared visual gives of a name: a mark's, a part's, or a group's, whether the scene lists the
 * group or only a mark names it; none for a name nothing has. Held to the rule written out: scan everything that could
 * have the name, then bound it. A drawing that is a plain scene is the one asked: a type that draws a visual hands on
 * that visual's own preparation.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Kernel from "effect-diagram/Kernel"
import * as Scene from "effect-diagram/Scene"
import * as Text from "effect-diagram/Text"
import { Flowchart } from "effect-diagram/types/flowchart"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"

/** The rule, plainly. */
const scanned = (scene: Scene.Scene, id: string): Option.Option<Scene.Box> => {
  const has =
    Array.some(scene.marks, (m) => m.id === id || m.part === id || (m.parts ?? []).includes(id) || m.group === id) ||
    Array.some(scene.groups ?? [], (g) => g.id === id)
  return has ? Option.some(Scene.boundsOf(scene, [id], 0)) : Option.none()
}

const rect = (id: string, x: number, extra: Partial<Scene.Rect> = {}): Scene.Mark => ({
  _tag: "Rect",
  id,
  role: "node",
  x,
  y: 0,
  width: 10,
  height: 10,
  ...extra
})

/** What a type whose drawing is this scene draws. */
const drawnAs = (scene: Scene.Scene) =>
  Diagram.draw({ ...Flowchart, drawing: () => Kernel.done(scene) }, { nodes: [], edges: [] })

describe("a drawing's prepared visual", () => {
  it.effect("gives the box of each mark, part and group of a drawing, and none of a name it has not", () =>
    Effect.gen(function*() {
      const chart = yield* Diagram.draw(Flowchart, {
        nodes: [{ id: "a", label: "One", group: "g" }, { id: "b", label: "Two", group: "g" }, { id: "c" }],
        edges: [{ from: "a", to: "b" }, { from: "b", to: "c" }],
        groups: [{ id: "g", label: "Both" }]
      }, { width: 600 })
      const { prepared, scene } = yield* drawnAs(chart.scene)
      const names = Array.dedupe([
        ...Array.flatMap(scene.marks, (m) => [m.id, ...Array.fromNullishOr(m.part), ...m.parts ?? []]),
        ...Array.flatMap(scene.marks, (m) => Array.fromNullishOr(m.group)),
        ...Array.map(scene.groups ?? [], (g) => g.id),
        "nope",
        ""
      ])
      expect(names.length).toBeGreaterThan(8)
      // Twice: what the first asks for is kept, and answers the same.
      for (const id of [...names, ...names]) expect([id, prepared.boxOf(id)]).toEqual([id, scanned(scene, id)])
    }).pipe(Effect.provide(Text.layerBuiltin)))

  it.effect("gives a group's box whether the scene lists it or a mark alone names it, as boundsOf does", () =>
    Effect.gen(function*() {
      const drawn: Scene.Scene = {
        ...Scene.empty(200, 20),
        groups: [{ id: "held", transform: [1, 0, 0, 1, 5, 0] }, { id: "bare" }],
        marks: [rect("a", 0, { group: "held" }), rect("b", 30, { group: "unlisted" }), rect("c", 60, { parts: ["p"] })]
      }
      const { prepared, scene } = yield* drawnAs(drawn)
      const boxes = Array.map(["held", "bare", "unlisted", "p", "nope"], (id) => [id, prepared.boxOf(id)] as const)
      for (const [id, box] of boxes) expect([id, box]).toEqual([id, scanned(scene, id)])
      expect(Array.map(boxes, ([, box]) => Option.isSome(box))).toEqual([true, true, true, true, false])
    }).pipe(Effect.provide(Text.layerBuiltin)))
})
