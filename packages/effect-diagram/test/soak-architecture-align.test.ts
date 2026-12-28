/**
 * The fresh soak's (seeds 910001 to 910020, 2026-12-17) failures in the architecture diagram and an unbounded loop
 * the audit after it found, each as the smallest case that shows it, so the gate holds them at seed 1:
 *
 * - `layoutHonest` (architecture, seed 910009): a junction's room is an icon's, 48 px, and it is drawn as the 10 px
 *   dot in its middle. The engines line up rooms, so an `Align` on starts or ends met on the rooms left the dot 19 px
 *   in from a service's, unreported. The drawing now measures what it drew and says such a rule `unmet`.
 * - `Scene.outline(mark, segments)`: each cut scans every segment, so a huge finite count (1e9) never finished. The
 *   count is held to 4096.
 *
 * The fixed text metrics (`Testing.fixedText`) make every glyph half its font's size wide.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import type * as Layout from "effect-diagram/Layout"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import { ArchitectureDiagram } from "effect-diagram/types/architecture"
import type { Model_ as ArchitectureModel } from "effect-diagram/types/architecture"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"

/** The drawn box of a part's own marks, lines aside. */
const boxOf = (scene: Scene.Scene, part: string): Scene.Box =>
  Scene.bounds(Array.filter(scene.marks, (m) => m.part === part && m.role !== "edge"))

describe("the fresh soak's architecture failures, each at its cause", () => {
  describe("layoutHonest: a junction is a dot in the middle of an icon's room", () => {
    // Seed 910009, shrunk: every part's right end aligned, one service and one junction.
    const ends: ArchitectureModel = {
      layout: { rules: [{ _tag: "Align", targets: {}, axis: "x", at: "end" }] },
      services: [{ id: "." }],
      junctions: [{ id: ".-2" }],
      edges: []
    }

    it.effect("the rooms' ends line up, the drawn ends 19 px apart, and the rule is said unmet", () =>
      Effect.gen(function*() {
        const { problems, scene } = yield* Diagram.drawTotal(ArchitectureDiagram, ends)
        const service = boxOf(scene, "services/.")
        const dot = boxOf(scene, "junctions/.-2")
        // The service's icon is 48 px wide and the dot 10 (to the path's rounding), both centred on x = 40.
        expect(service.x + service.width / 2).toBeCloseTo(dot.x + dot.width / 2, 6)
        expect(service.width).toBe(48)
        expect(dot.width).toBeCloseTo(10, 1)
        expect(service.x + service.width - (dot.x + dot.width)).toBeCloseTo(19, 1)
        expect(problems).toContainEqual(expect.objectContaining({ code: "unmet", at: "/layout/rules/0" }))
        yield* Testing.layoutHonest(ArchitectureDiagram, { models: [ends] })
      }).pipe(Effect.provide(Testing.fixedText())))

    it.effect("Mermaid's `align row` (tops) over a service and a junction is said unmet on every engine", () =>
      Effect.gen(function*() {
        for (const engine of ["grid", "layered", "stress"] as const) {
          const row: ArchitectureModel = {
            layout: { engine, rules: [{ _tag: "Align", targets: ["a", "j"], axis: "y", at: "start" }] },
            services: [{ id: "a", label: "Alpha" }],
            junctions: [{ id: "j" }],
            edges: []
          }
          const { problems } = yield* Diagram.drawTotal(ArchitectureDiagram, row)
          expect(Array.filter(problems, (p) => p.at === "/layout/rules/0")).toEqual([
            expect.objectContaining({ code: "unmet" })
          ])
          yield* Testing.layoutHonest(ArchitectureDiagram, { models: [row] })
        }
      }).pipe(Effect.provide(Testing.fixedText())))

    it.effect("a name that is no part here hides neither the rule said unmet nor, from the law, one left unsaid", () =>
      Effect.gen(function*() {
        const row: ArchitectureModel = {
          layout: { rules: [{ _tag: "Align", targets: ["a", "j", "nowhere"], axis: "y", at: "start" }] },
          services: [{ id: "a", label: "Alpha" }],
          junctions: [{ id: "j" }],
          edges: []
        }
        const { problems } = yield* Diagram.drawTotal(ArchitectureDiagram, row)
        expect(Array.filter(problems, (p) => p.at === "/layout/rules/0")).toEqual([
          expect.objectContaining({ code: "dangling-ref", message: "the Align rule names nowhere: no part here" }),
          expect.objectContaining({ code: "unmet" })
        ])
        yield* Testing.layoutHonest(ArchitectureDiagram, { models: [row] })
        // A mutant that says only the wrong name: the dot is still 19 px off the service's top, and nothing says so.
        const Silent = Diagram.make(ArchitectureDiagram.schema, {
          name: "architecture-silent",
          drawing: (m, ctx) =>
            Effect.map(
              ArchitectureDiagram.drawing(m, ctx),
              (drawn) =>
                Scene.isScene(drawn)
                  ? { ...drawn, layout: Array.filter(drawn.layout, (p) => p.code !== "unmet") }
                  : drawn
            ),
          forms: ArchitectureDiagram.forms,
          engines: ArchitectureDiagram.engines,
          guide: ArchitectureDiagram.guide
        })
        const broke = yield* Effect.flip(Testing.layoutHonest(Silent, { models: [row] }))
        expect(broke.message).toContain("rule 0, Align on y, is 19.")
      }).pipe(Effect.provide(Testing.fixedText())))

    it.effect("centres, and ends among junctions alone, are met as drawn: nothing is said", () =>
      Effect.gen(function*() {
        for (
          const rule of [
            { _tag: "Align", targets: ["a", "j"], axis: "x" },
            { _tag: "Align", targets: ["j", "k"], axis: "x", at: "end" }
          ] satisfies ReadonlyArray<Layout.Rule>
        ) {
          const { problems } = yield* Diagram.drawTotal(ArchitectureDiagram, {
            layout: { rules: [rule] },
            services: [{ id: "a" }],
            junctions: [{ id: "j" }, { id: "k" }],
            edges: []
          })
          expect(Array.filter(problems, (p) => p.at === "/layout/rules/0")).toEqual([])
        }
      }).pipe(Effect.provide(Testing.fixedText())))

    it.effect("seed 910009 holds", () =>
      Testing.layoutHonest(ArchitectureDiagram, { seed: 910009, runs: 50 }).pipe(Effect.provide(Testing.fixedText())))
  })
})

describe("an outline's segments are bounded", () => {
  const rect: Scene.Mark = { _tag: "Rect", id: "r", role: "node", x: 0, y: 0, width: 100, height: 50, paint: {} }
  const segments = (o: Scene.Outline) => Array.map(o.contours, (c) => (c.points.length - 2) / 6)

  it("a huge finite count is held to 4096 segments, and returns", () => {
    expect(segments(Scene.outline(rect, 1e9))).toEqual([4096])
    expect(segments(Scene.outline(rect, Number.MAX_VALUE))).toEqual([4096])
  })

  it("a count under the bound is met as before, and one that is not finite cuts nothing", () => {
    expect(segments(Scene.outline(rect, 100))).toEqual([100])
    expect(segments(Scene.outline(rect, Infinity))).toEqual(segments(Scene.outline(rect)))
    expect(segments(Scene.outline(rect, Number.NaN))).toEqual(segments(Scene.outline(rect)))
  })
})
