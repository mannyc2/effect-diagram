/**
 * The soak's first run (`bun run soak`, seeds 624923 to 624932, 2026-12-16) failed 42 times, for four causes. Each is
 * here as the smallest model that shows it, its numbers worked by hand, so the gate holds them at seed 1:
 *
 * - `fitSound` (block, flowchart, swimlane): the soak told the laws nothing of the parts a type gives no mark by
 *   design, as the gate's tests do (`lawOptions`).
 * - `reducedCuts` (quadrantChart, xychart, eventmodeling, radar, sankey): the law looked for a pair's earlier look,
 *   `id~from`, under that id in the earlier scene, where the mark that stood there may go by another.
 * - `cameraText` (xychart): the law wanted `small-text` for a text the camera crops away whole, which `Motion.audit`
 *   leaves unchecked.
 * - `layoutHonest` (pie): the law took a nudged slice that stands where it was for an ignored nudge, when the pie
 *   had moved away from under it.
 *
 * The fixed text metrics (`Testing.fixedText`) make every glyph half its font's size wide.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import type * as Layout from "effect-diagram/Layout"
import * as Motion from "effect-diagram/Motion"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import * as Transition from "effect-diagram/Transition"
import { AgentFlow } from "effect-diagram/types/agentflow"
import { ArchitectureDiagram } from "effect-diagram/types/architecture"
import { BlockDiagram } from "effect-diagram/types/block"
import { C4Diagram } from "effect-diagram/types/c4"
import { ClassDiagram } from "effect-diagram/types/class"
import { Cynefin } from "effect-diagram/types/cynefin"
import { Flowchart } from "effect-diagram/types/flowchart"
import { Journey } from "effect-diagram/types/journey"
import { Pie } from "effect-diagram/types/pie"
import type { Model_ as PieModel } from "effect-diagram/types/pie"
import { QuadrantChart } from "effect-diagram/types/quadrant"
import { RequirementDiagram } from "effect-diagram/types/requirement"
import type { Model_ as RequirementModel } from "effect-diagram/types/requirement"
import { Swimlane } from "effect-diagram/types/swimlane"
import { Venn } from "effect-diagram/types/venn"
import { Wardley } from "effect-diagram/types/wardley"
import { XyChart } from "effect-diagram/types/xychart"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as String from "effect/String"
import { lawOptions } from "./law-options.ts"

/** Where a scene draws each mark of an id: its box through its own map, its groups' and the camera's. */
const drawnAt = (scene: Scene.Scene, id: string): ReadonlyArray<Scene.Box> =>
  Array.map(
    Array.filter(scene.marks, (m) => m.id === id),
    (m) => Scene.bounds([{ ...m, transform: Scene.worldTransform(scene, m), pose: undefined, group: undefined }])
  )

describe("the soak's first failures, each at its cause", () => {
  describe("fitSound: a part its type gives no mark by design", () => {
    it.effect("block: a space is empty cells, so the law is told to expect no mark for it", () =>
      Effect.gen(function*() {
        const space = { blocks: [{ kind: "space" }], edges: [] }
        // Told nothing, the law wants a mark for every part. The space has no id, so it is keyed by its place: #0.
        expect(yield* Testing.fitSound(BlockDiagram, { models: [space] })).toMatchObject({
          ok: false,
          message: "blocks/#0 is neither drawn nor reported omitted"
        })
        expect(yield* Testing.fitSound(BlockDiagram, { ...lawOptions(BlockDiagram), models: [space] })).toEqual({
          law: "fitSound",
          ok: true
        })
      }).pipe(Effect.provide(Testing.fixedText())))

    for (const type of [Flowchart, Swimlane]) {
      it.effect(`${type.name}: an invisible line only spaces its ends, so the law is told the same`, () =>
        Effect.gen(function*() {
          const loop = { nodes: [{ id: "." }], edges: [{ from: ".", to: ".", line: "invisible" }] }
          // A line with no id is keyed by its ends.
          expect(yield* Testing.fitSound(type, { models: [loop] })).toMatchObject({
            ok: false,
            message: "edges/.->. is neither drawn nor reported omitted"
          })
          expect(yield* Testing.fitSound(type, { ...lawOptions(type), models: [loop] })).toEqual({
            law: "fitSound",
            ok: true
          })
        }).pipe(Effect.provide(Testing.fixedText())))
    }

    it.effect("only those parts go without a mark: a line between the same ends that is drawn is still expected", () =>
      Effect.gen(function*() {
        const model = {
          nodes: [{ id: "a" }, { id: "b" }],
          edges: [
            { from: "a", to: "b" },
            { from: "a", to: "b", line: "invisible" },
            { id: "c", from: "b", to: "a", line: "invisible" }
          ]
        }
        const expected = (collection: string, id: string) => lawOptions(Flowchart).drawn?.({ collection, id }, model)
        // The lines' keys: a->b, its repeat a->b#2, and c by its id. Only the two invisible ones are let off.
        expect(Array.map(["a->b", "a->b#2", "c"], (id) => expected("edges", id))).toEqual([true, false, false])
        expect(Array.map(["a", "b"], (id) => expected("nodes", id))).toEqual([true, true])
        expect(yield* Testing.fitSound(Flowchart, { ...lawOptions(Flowchart), models: [model] })).toEqual({
          law: "fitSound",
          ok: true
        })
        // A type that marks every part is told nothing.
        expect(lawOptions(Pie)).toEqual({})
      }).pipe(Effect.provide(Testing.fixedText())))
  })

  describe("reducedCuts: a pair's earlier look goes by the later mark's id", () => {
    const draw = (
      points: ReadonlyArray<{ label: string; x: number; y: number; strokeColor?: string; strokeWidth?: number }>
    ) => Effect.map(Diagram.drawTotal(QuadrantChart, { points }), (d) => d.scene)
    /** Half way through the reduced form's fade (150 ms), as the law plays it. */
    const midFade = (from: Scene.Scene, to: Scene.Scene) =>
      Motion.reduced(Transition.between(from, to, { duration: 400 })).at(75)

    // The chart is 500 px square with a 32 px margin, so its plot is 436 px: a point at 0.5 is centred on
    // 32 + 218 = 250, and a dot's radius is 5.
    const MIDDLE = { x: 245, y: 245, width: 10, height: 10 }

    it.effect("a renamed dot that stands where the old one did: the earlier scene has no mark of its id", () =>
      Effect.gen(function*() {
        const a = [{ label: "a", x: 0.5, y: 0.5 }]
        const b = [{
          label: "b",
          x: 0.5,
          y: 0.5,
          strokeColor: "#ff0000",
          strokeWidth: 2
        }]
        const from = yield* draw(a)
        const to = yield* draw(b)
        // The two dots are one row of the data in one place, so they pair. An outline where there was none is a
        // change no blend makes (a colour alone blends in one mark since M6), so it fades through two copies: b's
        // earlier look is a's dot under b's id. A dot's box is its circle's, whatever its outline's width.
        const frame = midFade(from, to)
        expect(drawnAt(frame, "points/b~from")).toEqual([MIDDLE])
        expect(drawnAt(frame, "points/b")).toEqual([MIDDLE])
        expect(drawnAt(from, "points/b")).toEqual([])
        expect(drawnAt(from, "points/a")).toEqual([MIDDLE])
        expect(yield* Testing.reducedCuts(QuadrantChart, { models: [{ points: a }, { points: b }] })).toEqual({
          law: "reducedCuts",
          ok: true
        })
      }).pipe(Effect.provide(Testing.fixedText())))

    it.effect("a dot that takes another's place: its earlier look is not where its own id stood", () =>
      Effect.gen(function*() {
        const a = [{ label: "a", x: 0.25, y: 0.25 }, { label: "b", x: 0.75, y: 0.75 }]
        const b = [{ label: "b", x: 0.25, y: 0.25, strokeColor: "#ff0000", strokeWidth: 2 }]
        const from = yield* draw(a)
        const to = yield* draw(b)
        // A quarter of the plot is 109 px: 0.25 is centred on 32 + 109 = 141 across and 468 - 109 = 359 down, and
        // 0.75 on 359 across and 141 down.
        const low = { x: 136, y: 354, width: 10, height: 10 }
        const high = { x: 354, y: 136, width: 10, height: 10 }
        expect(drawnAt(from, "points/a")).toEqual([low])
        expect(drawnAt(from, "points/b")).toEqual([high])
        // Two marks go by b~from: the old b leaving from the top right, and the new b's earlier look, which is a's
        // dot, where a stood.
        expect(drawnAt(midFade(from, to), "points/b~from")).toEqual([high, low])
        expect(yield* Testing.reducedCuts(QuadrantChart, { models: [{ points: a }, { points: b }] })).toEqual({
          law: "reducedCuts",
          ok: true
        })
      }).pipe(Effect.provide(Testing.fixedText())))
  })
})

describe("the soak's first failures, each at its cause", () => {
  describe("cameraText: text the camera crops away whole", () => {
    it.effect("xychart: a value's text past the frame's right edge is not read, by the audit or the law", () =>
      Effect.gen(function*() {
        // One bar series and a row of two values: the second is not drawn, but stretches the axis, whose one label
        // is 1770 px of digits, wider than the 816 px frame.
        const model = { series: [{ kind: "bar" as const }], rows: [{ label: "a", values: [0, -1e220] }] }
        const { scene } = yield* Diagram.drawTotal(XyChart, model)
        // The law's camera, at the zoom it holds a given model at: one half.
        const timeline = Motion.timeline([
          { _tag: "Show", scene },
          { _tag: "Camera", frame: "all", duration: 300, minZoom: 0.5, maxZoom: 0.5 }
        ])
        const end = timeline.at(timeline.duration)
        const value = Array.filter(end.marks, (m) => m.id === "rows/a.#0.value")
        // The value is one glyph of the 14 px body text, 7 px wide, set against the right margin: 816 - 32 - 7.
        expect(Array.map(value, (m) => Scene.bounds([m]).x)).toEqual([777])
        // At a zoom of one half it is drawn at 7 px, under the 12 px floor, and wholly past the frame's right edge.
        const [box] = drawnAt(end, "rows/a.#0.value")
        expect(end.width).toBe(816)
        expect(box?.width).toBe(3.5)
        expect(box?.x).toBeGreaterThanOrEqual(816)
        // The audit says the row's label, which is in the frame, is small at the end, and not its value. (A message
        // goes on with the size the text had when it first went under the floor.)
        const small = Array.flatMap(
          Motion.audit(timeline, { minText: 12 }),
          (f) => f.problem.code === "small-text" && f.end >= timeline.durationMs ? [f.problem.message] : []
        )
        expect(Array.map(Array.filter(small, String.startsWith("rows/a.")), String.replace(/ is .*$/, ""))).toEqual([
          "rows/a.label"
        ])
        expect(yield* Testing.cameraText(XyChart, { models: [model] })).toEqual({ law: "cameraText", ok: true })
      }).pipe(Effect.provide(Testing.fixedText())))
  })

  describe("layoutHonest: a nudge that moves the rest from under its part", () => {
    it.effect("pie: a thin first slice pulled straight up stands still while its pie goes down", () =>
      Effect.gen(function*() {
        // The figures are too wide for a legend beside the pie, so it goes below and the pie stays centred across.
        const model = { showData: true, slices: [{ label: "a", value: 1e100 }, { label: "b", value: 2e102 }] }
        const nudge: Layout.Rule = { _tag: "Nudge", targets: ["slices/a"], dx: 2, dy: 1 }
        const plain = (yield* Diagram.drawTotal(Pie, model)).scene
        const ruled: PieModel = { ...model, layout: { rules: [nudge] } }
        const nudged = (yield* Diagram.drawTotal(Pie, ruled)).scene
        const at = (scene: Scene.Scene, id: string) => Scene.bounds(Array.filter(scene.marks, (m) => m.id === id))
        const moved = (id: string) => [at(nudged, id).x - at(plain, id).x, at(nudged, id).y - at(plain, id).y] as const
        // A nudge of (2, 1) em of the 14 px body text pulls the slice out by 14 × √5 = 31.305 px along its bisector,
        // and the pie's frame grows as much on every side, so its centre goes 31.305 px down.
        const pull = 14 * Math.sqrt(5)
        // Slice a is 1 part in 201, so its bisector is π / 201 from straight up: it goes pull × sin across (0.489 px)
        // and pull × cos up, as its centre goes pull down (0.004 px in all). Under a px either way.
        const [ax, ay] = moved("slices/a")
        expect(ax).toBeCloseTo(pull * Math.sin(Math.PI / 201), 6)
        expect(ax).toBeCloseTo(0.489, 3)
        expect(ay).toBeCloseTo(pull * (1 - Math.cos(Math.PI / 201)), 6)
        expect(ay).toBeCloseTo(0.004, 3)
        // The rest of the pie, slice b, went down with the centre.
        const [bx, by] = moved("slices/b")
        expect(bx).toBeCloseTo(0, 6)
        expect(by).toBeCloseTo(31.305, 3)
        expect(yield* Testing.layoutHonest(Pie, { models: [model] })).toEqual({ law: "layoutHonest", ok: true })
      }).pipe(Effect.provide(Testing.fixedText())))
  })

  describe("reducedCuts: a part whose own id ends as a copy's does (seed 624937)", () => {
    it.effect("venn: a set named `~0` is drawn as sets/~0, a mark of both scenes and no copy of `sets/`", () =>
      Effect.gen(function*() {
        // A transition names a mark's n-th copy `id~n`. A set whose id is "~0" draws the mark sets/~0 itself, so the
        // law reads an id by what the scenes draw before it reads its ending.
        const model = { sets: [{ id: "~0" }] }
        const { scene } = yield* Diagram.drawTotal(Venn, model)
        expect(Array.map(scene.marks, (m) => m.id)).toEqual(["sets/~0", "sets/~0.outline", "sets/~0.label"])
        expect(yield* Testing.reducedCuts(Venn, { models: [model] })).toEqual({ law: "reducedCuts", ok: true })
      }).pipe(Effect.provide(Testing.fixedText())))
  })

  describe("layoutHonest: an Align along the flow by its parts' ends (seed 624939)", () => {
    it.effect("requirement: two cards of one rank share the side the rule names, not only their middles", () =>
      Effect.gen(function*() {
        // Right to left, two requirements with no relation share a rank, one over the other: an Align on x runs along
        // the flow. The plain card is 119 px wide, the one with a verification row 154, and the wider one starts at
        // the 16 px margin, so it ends at 16 + 154 = 170. The rank's band is the wider card's.
        const xs = (at: "start" | "center" | "end") =>
          Effect.gen(function*() {
            const model: RequirementModel = {
              layout: {
                direction: "RL",
                rules: [{ _tag: "Align", targets: {}, axis: "x", at }]
              },
              requirements: [{ id: "." }, { id: ".-2", verification: "test" }],
              relations: []
            }
            const { problems, scene } = yield* Diagram.drawTotal(RequirementDiagram, model)
            expect(problems).toEqual([])
            expect(yield* Testing.layoutHonest(RequirementDiagram, { models: [model] })).toEqual({
              law: "layoutHonest",
              ok: true
            })
            return Array.map(["requirements/.", "requirements/.-2"], (id) => {
              const [box] = drawnAt(scene, id)
              return [box?.x, box?.width]
            })
          })
        // Their ends at 170: the narrow card starts at 170 - 119 = 51. It was drawn at 33.5, its middle on the wide
        // card's, 17.5 px short, and nothing said so.
        expect(yield* xs("end")).toEqual([[51, 119], [16, 154]])
        // Their starts at the margin.
        expect(yield* xs("start")).toEqual([[16, 119], [16, 154]])
        // Their middles at 16 + 154 / 2 = 93: the narrow card starts at 93 - 119 / 2 = 33.5.
        expect(yield* xs("center")).toEqual([[33.5, 119], [16, 154]])
      }).pipe(Effect.provide(Testing.fixedText())))
  })

  describe("cameraText: a colour named as a plain object's method (seed 624935)", () => {
    it.effect("architecture: `toString` is no palette token, so the lint reads it as a colour that does not read", () =>
      Effect.gen(function*() {
        // A look rule gives every text the colour "toString". The palette holds the four tokens the marks use and no
        // "toString" of its own; what a plain object inherits by that name is a function, not a swatch.
        const model = {
          look: { rules: [{ when: {}, set: { color: "toString" } }] },
          services: [{ id: "a", label: "A" }],
          edges: []
        }
        const { scene } = yield* Diagram.drawTotal(ArchitectureDiagram, model)
        expect(Array.map(scene.marks, (m) => [m.id, m.paint?.fill])).toEqual([
          ["services/a", "surface"],
          ["services/a#label", "toString"]
        ])
        expect(Record.keys(scene.palette)).toEqual(["canvas", "text", "surface", "border"])
        // The lint threw here ("undefined is not an object (evaluating 'self.trim')"). A colour that does not read
        // has no contrast to report, and the one 14 px label is over the 11 px floor: nothing is said.
        expect(Scene.lint(scene)).toEqual([])
        expect(yield* Testing.cameraText(ArchitectureDiagram, { models: [model] })).toEqual({
          law: "cameraText",
          ok: true
        })
      }).pipe(Effect.provide(Testing.fixedText())))
  })

  describe("layoutHonest: nudging a class anchored by self-loops shifts uncoupled classes rigidly (seed 320498)", () => {
    it.effect("class: self-loops and incident edges do not fail restMoved, while an ignored nudge still fails", () =>
      Effect.gen(function*() {
        const model = {
          classes: [{ id: "." }, { id: ".-2" }],
          relations: [
            { from: ".", to: ".", fromLabel: "\u0000", toLabel: "" },
            { from: ".", to: ".-2", tail: "diamond" as const, label: "", fromLabel: "*CuX(F" },
            { from: ".", to: ".", head: "diamond" as const, toLabel: "|" },
            { from: ".", to: ".", tail: "diamond" as const, fromLabel: "", toLabel: "|Z%x" },
            { from: ".", to: ".", tail: "diamond" as const },
            { from: ".", to: ".", line: "dashed" as const },
            { from: ".", to: ".-2", line: "solid" as const, label: "nPz^1", toLabel: "" }
          ]
        }
        expect(yield* Testing.layoutHonest(ClassDiagram, { models: [model] })).toEqual({
          law: "layoutHonest",
          ok: true
        })
        // A mutant that silently drops Nudge rules must still fail layoutHonest on the exact same model.
        const IgnoresNudge = Diagram.make(ClassDiagram.schema, {
          name: "class-ignores-nudge",
          drawing: (m, ctx) =>
            ClassDiagram.drawing(m, {
              ...ctx,
              settings: { ...ctx.settings, rules: Array.filter(ctx.settings.rules ?? [], (r) => r._tag !== "Nudge") }
            }),
          forms: ClassDiagram.forms,
          engines: ClassDiagram.engines,
          guide: ClassDiagram.guide
        })
        const mutant = yield* Testing.layoutHonest(IgnoresNudge, { models: [model] })
        expect(mutant.ok).toBe(false)
      }).pipe(Effect.provide(Testing.fixedText())))
  })

  describe("layoutHonest: nudging a Wardley edge node refits the plot so every other node moves away (seed 440253)", () => {
    it.effect("wardley: plot refit on Nudge passes layoutHonest while an ignored nudge still fails", () =>
      Effect.gen(function*() {
        const model = {
          nodes: [
            { id: ".--", visibility: 0, evolution: 96.57, labelOffset: { x: -0.2, y: -2000 } },
            { id: "6Cm", kind: "component" as const, visibility: 100, evolution: 0, sourcing: "build" as const },
            { id: "AFG", visibility: 0, evolution: 0 },
            { id: "uC1--5", visibility: 0, evolution: 0, pipeline: "7", evolve: 0 },
            { id: "7", visibility: 0, evolution: 0, pipeline: "ww" },
            { id: "ww", visibility: 0, evolution: 0, inertia: true }
          ],
          links: []
        }
        expect(yield* Testing.layoutHonest(Wardley, { models: [model] })).toEqual({
          law: "layoutHonest",
          ok: true
        })
        const IgnoresNudge = Diagram.make(Wardley.schema, {
          name: "wardley-ignores-nudge",
          drawing: (m, ctx) =>
            Wardley.drawing(m, {
              ...ctx,
              settings: { ...ctx.settings, rules: Array.filter(ctx.settings.rules ?? [], (r) => r._tag !== "Nudge") }
            }),
          forms: Wardley.forms,
          engines: Wardley.engines,
          guide: Wardley.guide
        })
        const mutant = yield* Testing.layoutHonest(IgnoresNudge, { models: [model] })
        expect(mutant.ok).toBe(false)
      }).pipe(Effect.provide(Testing.fixedText())))
  })

  describe("paintOnly: fill defs matching authored fill never leak 'ink' or alter translucent washes (seeds 593849, 320499)", () => {
    it.effect("journey and cynefin pass paintOnly with authored empty fill and matching defs.fills", () =>
      Effect.gen(function*() {
        const journeyModel = {
          look: { rules: [{ when: {}, set: { fill: "" } }] },
          tasks: [{ name: "\u0000", score: 0 }]
        }
        const cynefinModel = {
          look: { rules: [{ when: {}, set: { fill: "" } }] },
          domains: [{ id: ".", name: "complex" as const }],
          items: [],
          moves: []
        }
        expect(
          yield* Testing.paintOnly(Journey, { ...lawOptions(Journey), models: [journeyModel], seed: 593849, runs: 5 })
        )
          .toEqual({ law: "paintOnly", ok: true })
        expect(
          yield* Testing.paintOnly(Cynefin, { ...lawOptions(Cynefin), models: [cynefinModel], seed: 320499, runs: 5 })
        )
          .toEqual({ law: "paintOnly", ok: true })
      }).pipe(Effect.provide(Testing.fixedText())))
  })
})

/**
 * The audit's soak (seeds 710001 to 710020, 2026-12-17) hung twice, past SIGTERM: agentflow at seed 710020 in
 * `drawTotal`, c4 at seed 710017 in `paintOnly`. Each model holds a `Size` rule of a width near float64's top (7.8e185,
 * `Number.MAX_VALUE`), which the graph kit keeps, and two of the detour loops then never ended: `scanOut` stepping 4 px
 * along a side 0.35 of 7.8e185 px long, and a lane moved out past the lanes beside it by a step that rounds away at
 * that size. Shrunk on the loops as they were, each model below hung; now each draws in milliseconds. Since the
 * graph kit sizes its nodes as every layout does (`Layout.sizes`), a `Size` past 65,536 px is kept to 65,536, so the
 * parts are drawn that wide; the detour loops stay bounded at any size besides.
 */
describe("the audit soak's hangs: a size near float64's top ends every detour loop", () => {
  const huge = (width: number) => ({ rules: [{ _tag: "Size" as const, targets: {}, width }] })

  it.effect("agentflow 710020: a Size 7.8e185 px wide is kept to 65,536 px, and the drawing ends", () =>
    Effect.gen(function*() {
      const model = {
        layout: huge(7.781751070555807e185),
        steps: [{ id: "A" }, { id: ".", flow: "D" }],
        flows: [{ id: "D" }, { id: "MVFWh", parent: "D", collapsed: true }, { parent: "D" }],
        lines: [{ from: "A", to: "." }]
      }
      const { problems, scene } = yield* Diagram.drawUnknown(AgentFlow, model)
      expect(Array.some(problems, (p) => p.code === "omitted")).toBe(false)
      const width = (id: string) => Option.map(Scene.find(scene, id), (m) => (m._tag === "Rect" ? m.width : -1))
      expect([width("steps/A"), width("steps/."), width("flows/MVFWh")]).toEqual(
        Array.replicate(Option.some(65_536), 3)
      )
      expect(yield* Testing.drawTotal(AgentFlow, { ...lawOptions(AgentFlow), models: [model] })).toEqual({
        law: "drawTotal",
        ok: true
      })
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("c4 710017: one line round boxes Number.MAX_VALUE px wide, and two whose lanes would run side by side", () =>
    Effect.gen(function*() {
      const one = {
        layout: huge(Number.MAX_VALUE),
        elements: [{ id: "y_h" }, {}, { id: "IZYd" }],
        relations: [{ from: "y_h", to: "IZYd" }]
      }
      // With leg scans bounded, this one still hung: its second lane, moved out past the first by a step that adds
      // nothing to 1.8e308, stood where it was, beside it, for ever.
      const two = {
        layout: huge(Number.MAX_VALUE),
        elements: [{ id: "iJ1tDw" }, { id: "y_h" }, { id: "f-CjyN" }, { id: "IZYd" }],
        relations: [{ from: "iJ1tDw", to: "f-CjyN" }, { from: "y_h", to: "IZYd" }]
      }
      expect(yield* Testing.paintOnly(C4Diagram, { ...lawOptions(C4Diagram), models: [one, two] })).toEqual({
        law: "paintOnly",
        ok: true
      })
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect(
    "the seeds themselves: agentflow's drawTotal at 710020 and c4's paintOnly at 710017, 50 runs each",
    () =>
      Effect.gen(function*() {
        expect(yield* Testing.drawTotal(AgentFlow, { ...lawOptions(AgentFlow), seed: 710020, runs: 50 })).toEqual({
          law: "drawTotal",
          ok: true
        })
        expect(yield* Testing.paintOnly(C4Diagram, { ...lawOptions(C4Diagram), seed: 710017, runs: 50 })).toEqual({
          law: "paintOnly",
          ok: true
        })
        expect(yield* Testing.drawTotal(C4Diagram, { ...lawOptions(C4Diagram), seed: 910003, runs: 50 })).toEqual({
          law: "drawTotal",
          ok: true
        })
      }).pipe(Effect.provide(Testing.fixedText())),
    60_000
  )
})
