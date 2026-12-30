/**
 * The laws of a look: it reads (`contrast`), and a look that changes only colours or defs moves nothing a type draws,
 * its defs painted by a repaint as a draw would paint them (`paintOnly`). A fault is shown by a drawing that reads the
 * colours or the defs it is drawn in, and does more with them than paint.
 */
import * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Testing from "@effect-diagram/testing/testing"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { Boxes, boxesOf, eachMark, type Fault, faulty, measured, type Model } from "./boxes.ts"

describe("contrast", () => {
  it("holds of the standard look", () => {
    expect(Testing.contrast(Look.standard)).toEqual({ law: "contrast", ok: true })
  })

  it("fails on a look its audit finds a fault in, saying each", () => {
    // White on white, in light alone: neither its text nor its lines read.
    const look = { ...Look.standard, light: { ...Look.standard.light, text: "#ffffff", edge: "#ffffff" } }
    const found = Look.audit(look)
    expect(found.length).toBeGreaterThan(1)
    expect(Testing.contrast(look)).toEqual({
      law: "contrast",
      ok: false,
      counterexample: found,
      message: Array.join(Array.map(found, (p) => p.message), "; ")
    })
  })
})

const ONE: Model = { nodes: [{ id: "a" }] }

/** Whether a drawing is in other colours than the standard look's, or with other defs. */
const recoloured = (look: Look.Look) => look.light.accent !== Look.standard.light.accent
const redefined = (look: Look.Look) => look.defs !== Look.standard.defs

/** The type with a fault in the looks `when` names, checked on one box with the override the law begins with. */
const shy = (when: (look: Look.Look) => boolean, change: (scene: Scene.Scene) => Scene.Scene, model = ONE) => {
  const fault: Fault = (scene, _, attempt) => (when(attempt.look) ? change(scene) : scene)
  return Testing.paintOnly(faulty(fault), { models: [model] })
}
const move = (scene: Scene.Scene) => boxesOf(scene, "nodes/a", (b) => ({ x: b.x + 1 }))
const none = (scene: Scene.Scene) => ({ ...scene, marks: [] })
const painted = (scene: Scene.Scene) =>
  eachMark(scene, (m) => ({ ...m, paint: { ...m.paint, fill: "accent", strokeWidth: 7 } }))

describe("paintOnly", () => {
  it.effect("holds of a type that draws alike in every colour", () => measured(Testing.paintOnly(Boxes, { runs: 5 })))

  it.effect("lets a drawing paint otherwise in other colours", () => measured(shy(recoloured, painted)))

  const drawn: ReadonlyArray<readonly [string, (scene: Scene.Scene) => Scene.Scene, string]> = [
    ["leaves a mark out", none, "0 marks, not 1"],
    ["moves a mark", move, "nodes/a changes its x"],
    [
      "changes a mark in two ways",
      (scene) => boxesOf(scene, "nodes/a", () => ({ y: 3, height: 11 })),
      "nodes/a changes its y, height"
    ],
    [
      "gives a mark what it has not",
      (scene) => eachMark(scene, (m) => ({ ...m, group: "g" })),
      "nodes/a changes its group"
    ],
    ["is wider", (scene) => ({ ...scene, width: 99 }), "the scene changes its width"],
    ["is lower", (scene) => ({ ...scene, height: 5 }), "the scene changes its height"],
    [
      "names a point",
      (scene) => ({ ...scene, points: { "nodes/a": { x: 1, y: 2 } } }),
      "the scene changes its points"
    ],
    ["turns its camera", (scene) => ({ ...scene, camera: [1, 0, 0, 1, 5, 0] }), "the scene changes its camera"],
    ["draws a group", (scene) => ({ ...scene, groups: [{ id: "g", opacity: 0.5 }] }), "the scene changes its groups"]
  ]
  for (const [name, change, message] of drawn) {
    it.effect(`fails where a drawing ${name} in other colours`, () =>
      measured(Effect.gen(function*() {
        const broke = yield* Effect.flip(shy(recoloured, change))
        expect(broke.law).toBe("paintOnly")
        expect(broke.message).toBe(message)
        expect(broke.counterexample).toMatchObject({ model: ONE, colours: { light: {}, dark: {} } })
      })))
  }

  const styled: ReadonlyArray<readonly [string, (scene: Scene.Scene) => Scene.Scene, string]> = [
    ["leaves a mark out", none, "1 marks, not 0"],
    ["moves a mark", move, "nodes/a keeps its x from before"],
    ["paints a mark otherwise", painted, "nodes/a keeps its paint from before"],
    ["is wider", (scene) => ({ ...scene, width: 99 }), "the scene's width differ"],
    [
      "names a point",
      (scene) => ({ ...scene, height: 5, points: { "nodes/a": { x: 1, y: 2 } } }),
      "the scene's height, points differ"
    ]
  ]
  for (const [name, change, message] of styled) {
    it.effect(`fails where a drawing ${name} with other defs, as no repaint does`, () =>
      measured(Effect.gen(function*() {
        const broke = yield* Effect.flip(shy(redefined, change))
        expect(broke.message).toBe(message)
        expect(broke.counterexample).toMatchObject({ model: ONE, defs: { effects: {} } })
      })))
  }

  it.effect("repaints in the model's own look too", () =>
    measured(
      shy(() => false, none, { ...ONE, look: { light: { surface: "#fff7e0" }, metrics: { stroke: { border: 3 } } } })
    ))

  it.effect("draws in the look it is given", () =>
    measured(Effect.gen(function*() {
      const look = { ...Look.standard, metrics: { ...Look.standard.metrics, minText: 15 } }
      const seen = new Set<number>()
      const spying: Fault = (scene, _, attempt) => {
        seen.add(attempt.look.metrics.minText)
        return scene
      }
      yield* Testing.paintOnly(faulty(spying), { models: [ONE], look })
      expect([...seen]).toEqual([15])
    })))
})
