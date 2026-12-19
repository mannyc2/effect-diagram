/**
 * A look's `metrics.density`, read: `compact` draws the look's space (grid, paddings, margins) and a graph's default
 * node, rank and edge spacing at 0.75×, `regular` as given, `airy` at 1.3×, each rounded to whole px. `regular` is the
 * look itself, so it draws byte for byte as before. A layout's own spacing is drawn as given.
 *
 * Worked by hand for the flowchart below (TB, two one-letter nodes, fixed text 20 px a line): a node is 20 px of text
 * and twice its block padding tall, so 36 px compact (8 px padding, 10 × 0.75 rounded) and 40 px regular (10 px); the
 * authored rank spacing, 70 px, is the gap between the two in both.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Look from "effect-diagram/Look"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import { Flowchart } from "effect-diagram/types/flowchart"
import { Kanban } from "effect-diagram/types/kanban"
import { Mindmap } from "effect-diagram/types/mindmap"
import { Sequence } from "effect-diagram/types/sequence"
import { XyChart } from "effect-diagram/types/xychart"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { spaced } from "../../core/src/internal/kits/density.ts"
import { isRect } from "./tags.ts"

const DENSITIES = ["compact", "regular", "airy"] as const
type Density = (typeof DENSITIES)[number]

const inDensity = (density: Density) => Look.merge(Look.standard, { metrics: { density } })

/** A type's drawing at its natural size (no room to fit), and its lint errors. */
const natural = (type: Diagram.Any, model: unknown, look: Look.Look) =>
  Effect.map(
    Diagram.draw(type, model, { look, width: Infinity }).pipe(Effect.provide(Testing.fixedText())),
    ({ scene }) => ({ scene, errors: Array.filter(Scene.lint(scene), (p) => p.severity === "error") })
  )

/** Strictly smaller in area, and no wider or taller. */
const tighter = (a: Scene.Scene, b: Scene.Scene) => {
  expect(a.width * a.height).toBeLessThan(b.width * b.height)
  expect(a.width).toBeLessThanOrEqual(b.width)
  expect(a.height).toBeLessThanOrEqual(b.height)
}

describe("Look.metrics.density", () => {
  it("takes layout work when only the density changes", () => {
    expect(Look.affects(Look.standard, inDensity("compact"))).toBe("layout")
    expect(Look.affects(inDensity("airy"), Look.standard)).toBe("layout")
    expect(Look.affects(Look.standard, inDensity("regular"))).toBe("none")
  })

  it("spaces a regular look as itself, and scales the others' space in whole px", () => {
    expect(spaced(Look.standard)).toBe(Look.standard)
    expect(spaced(inDensity("compact")).metrics.space).toEqual({
      grid: 3,
      nodePadding: [8, 11],
      groupPadding: 15,
      margin: { wide: 24, narrow: 12 }
    })
    expect(spaced(inDensity("airy")).metrics.space).toEqual({
      grid: 5,
      nodePadding: [13, 18],
      groupPadding: 26,
      margin: { wide: 42, narrow: 21 }
    })
  })

  it.effect("draws a regular look byte for byte as the look with no density said", () =>
    Effect.gen(function*() {
      for (const type of [Flowchart, Kanban, Sequence, XyChart, Mindmap] as ReadonlyArray<Diagram.Any>) {
        const said = yield* natural(type, type.guide.example, inDensity("regular"))
        const unsaid = yield* natural(type, type.guide.example, Look.standard)
        expect(said.scene, type.name).toStrictEqual(unsaid.scene)
      }
    }))

  it.effect("draws compact tighter than regular, and regular tighter than airy, sound at every width", () =>
    Effect.gen(function*() {
      for (const type of [Flowchart, Kanban, Sequence, XyChart, Mindmap] as ReadonlyArray<Diagram.Any>) {
        const drawn = []
        for (const density of DENSITIES) {
          const look = inDensity(density)
          const { errors, scene } = yield* natural(type, type.guide.example, look)
          expect(errors, `${type.name} ${density}`).toEqual([])
          const law = yield* Testing.fitSound(type, { look, models: [type.guide.example] }).pipe(
            Effect.provide(Testing.fixedText())
          )
          expect(law, `${type.name} ${density}`).toEqual({ law: "fitSound", ok: true })
          drawn.push(scene)
        }
        const [compact, regular, airy] = drawn
        tighter(compact!, regular!)
        tighter(regular!, airy!)
      }
    }))

  it.effect("draws a derived look in its brand's density", () =>
    Effect.gen(function*() {
      const compact = yield* natural(
        Flowchart,
        Flowchart.guide.example,
        Look.derive({ accent: "#2563eb", density: "compact" })
      )
      const regular = yield* natural(
        Flowchart,
        Flowchart.guide.example,
        Look.derive({ accent: "#2563eb", density: "regular" })
      )
      tighter(compact.scene, regular.scene)
    }))

  it.effect("keeps the spacing a layout sets", () =>
    Effect.gen(function*() {
      const model = {
        nodes: [{ id: "a", label: "A" }, { id: "b", label: "B" }],
        edges: [{ id: "e", from: "a", to: "b" }],
        layout: { direction: "TB", spacing: { node: 30, rank: 70 } }
      }
      const boxes = (scene: Scene.Scene) =>
        Array.flatMap(scene.marks, (m) => (isRect(m) && m.role === "node" ? [[m.y, m.height] as const] : []))
      for (const [density, height] of [["compact", 36], ["regular", 40]] as const) {
        const { scene } = yield* natural(Flowchart, model, inDensity(density))
        const [[ay, ah], [by, bh]] = boxes(scene) as [readonly [number, number], readonly [number, number]]
        expect([ah, bh, by - (ay + ah)], density).toEqual([height, height, 70])
      }
    }))
})
