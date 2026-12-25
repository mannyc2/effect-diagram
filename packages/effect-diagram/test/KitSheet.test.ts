/**
 * `kit/Sheet`: what a drawing's pens put down is in the scene `done` gives, the groups and the gradients they make too,
 * and takes its room there as it is drawn. A type of no title at 400 px: a margin of 16 all round.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Geometry from "effect-diagram/Geometry"
import * as Sheet from "effect-diagram/kit/Sheet"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { Model as ToyModel, options } from "./toy.ts"

const fade: Scene.FillDef = {
  _tag: "LinearGradient",
  angle: 90,
  stops: [{ offset: 0, color: "#000000" }, { offset: 1, color: "#ffffff" }]
}

/** The scene of a type that draws so. */
const drawn = (draw: (s: Sheet.Sheet) => void) => {
  const Drawn = Diagram.make(ToyModel, {
    ...options,
    name: "sheetToy",
    forms: [],
    drawing: (model, attempt) => {
      const s = Sheet.sheet("sheetToy", model, attempt, { collections: [], honors: "it has no parts" })
      draw(s)
      return s.done("two boxes")
    }
  })
  return Effect.map(Diagram.draw(Drawn, { nodes: [], edges: [] }, { width: 400 }), (d) => d.scene).pipe(
    Effect.provide(Testing.fixedText())
  )
}

describe("the groups and gradients of a sheet's pens", () => {
  it.effect("are in its scene, and count for its room where they are drawn", () =>
    Effect.gen(function*() {
      const scene = yield* drawn((s) => {
        s.rect("plain", "", [0, 0, 40, 40], { fill: "surface" })
        const card = s.group({ id: "card", opacity: 0.5, transform: Geometry.translation(100, 0) })
        card.rect("held", "", [0, 0, 40, 40], { fill: s.fill(fade) })
      })
      // The held box stands 100 px to the right of the plain one: 140 by 40, and the margins.
      expect([scene.width, scene.height]).toEqual([172, 72])
      expect(Scene.boundsOf(scene, ["plain"])).toEqual({ x: 16, y: 16, width: 40, height: 40 })
      expect(Scene.boundsOf(scene, ["held"])).toEqual({ x: 116, y: 16, width: 40, height: 40 })
      expect(scene.groups).toEqual([{ id: "card", opacity: 0.5, transform: [1, 0, 0, 1, 116, 16] }])
      expect(scene.defs?.fills).toEqual({ "paint-0": fade })
      expect(Scene.lint(scene)).toEqual([])
    }))

  it.effect("have names of their own in each of its three layers", () =>
    Effect.gen(function*() {
      const scene = yield* drawn((s) => {
        for (const [part, pen] of [["top", s.over], ["middle", s], ["bottom", s.under]] as const) {
          pen.group().rect(part, "", [0, 0, 40, 40], { fill: pen.fill(fade) })
        }
      })
      expect(Array.map(scene.marks, (m) => [m.id, m.group, m.paint?.fill])).toEqual([
        ["bottom", "under-g0", "under-paint-0"],
        ["middle", "g0", "paint-0"],
        ["top", "over-g0", "over-paint-0"]
      ])
      expect(Array.map(scene.groups ?? [], (g) => g.id)).toEqual(["under-g0", "g0", "over-g0"])
      expect(scene.defs?.fills).toEqual({ "under-paint-0": fade, "paint-0": fade, "over-paint-0": fade })
    }))

  it.effect("are not said of a drawing that has none", () =>
    Effect.gen(function*() {
      const scene = yield* drawn((s) => s.rect("plain", "", [0, 0, 40, 40], { fill: "surface" }))
      expect([scene.groups, scene.defs]).toEqual([undefined, undefined])
    }))
})
