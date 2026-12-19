/**
 * The draw pipeline's seams: `Fit.runWith` carries what each attempt drew its scene from beside the scene (a visual
 * type's preparation, which `finish` prepares the drawing over); a drawing still asking an engine that waits for
 * graphs after every pass fails with `LayoutFailed` rather than painting them placed at nothing (B11); and a stream's
 * provisional scenes are painted in the look its drawing is, the type's own refinements too (B12).
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Fit from "effect-diagram/Fit"
import * as Kernel from "effect-diagram/Kernel"
import * as Layout from "effect-diagram/Layout"
import * as Look from "effect-diagram/Look"
import * as Scene from "effect-diagram/Scene"
import * as Solver from "effect-diagram/Solver"
import * as Testing from "effect-diagram/testing"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import { Model as ToyModel, options } from "./toy.ts"

describe("Fit.runWith", () => {
  /** A scene `width` wide with a line of 14 px text: scaled below 12/14, it moves on to the next form. */
  const sized = (width: number): Scene.Scene =>
    Scene.overlay(Scene.empty(width, 100), [{
      _tag: "Text",
      id: "t",
      role: "label",
      x: 0,
      y: 20,
      lines: ["a"],
      widths: [8],
      font: { family: "Geist", size: 14 },
      anchor: "start"
    }])
  const forms: ReadonlyArray<Fit.Form<unknown>> = [
    { name: "wide", settings: () => ({ direction: "LR" }) },
    { name: "tall", settings: () => ({ direction: "TB" }) }
  ]
  const draw = (_: unknown, s: { readonly direction?: string | undefined }) =>
    Effect.succeed({ scene: sized(s.direction === "TB" ? 300 : 900), from: s.direction })

  it.effect("gives the fitted scene with what its attempt drew it from, as run gives the scene", () =>
    Effect.gen(function*() {
      const at = (width: number) => Fit.runWith(draw, forms, {}, {}, { width })
      const wide = yield* at(1000)
      expect([wide.scene.fit.form, wide.from]).toEqual(["wide", "LR"])
      const shot = yield* at(400)
      expect([shot.scene.fit.form, shot.from]).toEqual(["tall", "TB"])
      const scenes = (_: unknown, s: { readonly direction?: string | undefined }) =>
        Effect.map(draw(_, s), (d) => d.scene)
      expect(yield* Fit.run(scenes, forms, {}, {}, { width: 400 })).toEqual(shot.scene)
    }))
})

describe("Diagram.draw: an engine that waits", () => {
  /** A drawing that asks the engine `waits` for a graph of a new id each time it is drawn. */
  let asked = 0
  const Asking = Diagram.make(ToyModel, {
    ...options,
    name: "askingToy",
    forms: [],
    drawing: (_, env) => {
      const engine = Option.getOrThrow(Array.findFirst(env.engines, (e) => e.name === "waits"))
      const graph: Layout.Graph = {
        direction: "TB",
        nodes: [{ id: `n${asked++}`, width: 10, height: 10 }],
        edges: [],
        groups: [],
        rules: []
      }
      return Effect.map(
        engine.run(graph, { node: 10, rank: 10, edge: 10 }),
        (placed) => Scene.empty(placed.width, 10)
      )
    }
  })
  const waits = (ran: Array<string>) =>
    Layout.engine({
      name: "waits",
      honors: [],
      run: (graph, spacing) =>
        Effect.andThen(Effect.yieldNow, () => {
          ran.push(...Array.map(graph.nodes, (n) => n.id))
          return Layout.layered.run(graph, spacing)
        })
    })

  it.effect("is waited for where the drawing asks it, so each graph asked for is placed once", () =>
    Effect.gen(function*() {
      const ran: Array<string> = []
      const drawn = yield* Diagram.draw(Asking, { nodes: [], edges: [] }).pipe(
        Effect.provide(Layout.register([waits(ran)]))
      )
      expect(drawn.scene.width).toBe(10)
      expect(ran).toEqual(["n0"])
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("fails the draw with its own LayoutError, which drawTotal says is omitted", () =>
    Effect.gen(function*() {
      const error = new Solver.LayoutError({ reason: "SolverFailed", node: "waits", dimensions: [], owners: [] })
      const fails = Layout.engine({ name: "waits", honors: [], run: () => Effect.fail(error) })
      const drawing = Effect.provide(Layout.register([fails]))
      expect(yield* Effect.flip(drawing(Diagram.draw(Asking, { nodes: [], edges: [] })))).toBe(error)
      const total = yield* drawing(Diagram.drawTotal(Asking, { nodes: [], edges: [] }))
      expect(Array.map(total.problems, (p) => [p.code, p.severity])).toEqual([["omitted", "error"]])
    }).pipe(Effect.provide(Testing.fixedText())))
})

describe("Diagram.scenes: provisional scenes", () => {
  /** A toy whose drawing peeks its scene, a mark painted the accent, before it gives it. */
  const scene: Scene.Scene = {
    ...Scene.empty(40, 40),
    marks: [{ _tag: "Rect", id: "r", role: "node", x: 0, y: 0, width: 40, height: 40, paint: { fill: "accent" } }]
  }
  const Peeking = Diagram.make(ToyModel, {
    ...options,
    name: "peekingToy",
    forms: [],
    drawing: () =>
      Kernel.cooperative<{ i: number }, Scene.Scene>({
        init: () => ({ i: 0 }),
        step: (state, budget) => {
          const k = Math.min(budget, 2_000_000 - state.i)
          state.i += k
          return { units: k, done: state.i >= 2_000_000 ? scene : undefined }
        },
        peek: () => scene
      })
  })

  it.effect("paints them in the look the drawing is painted in, its type's refinements too", () =>
    Effect.gen(function*() {
      const look = Look.merge(Look.standard, { types: { peekingToy: { light: { accent: "#123456" } } } })
      const drawn = yield* Stream.runCollect(Diagram.scenes(Peeking)(Stream.make({ nodes: [], edges: [] }), { look }))
      const accents = Array.map(drawn, (d) => [d.scene.provisional, d.scene.palette["accent"]?.light])
      expect(accents.length).toBeGreaterThan(1)
      expect(Array.dedupe(Array.map(accents, ([, accent]) => accent))).toEqual(["#123456"])
    }).pipe(Effect.provide(Testing.fixedText())))
})
