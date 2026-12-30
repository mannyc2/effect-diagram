/**
 * A draw whose parts a solver places says which layout asked it (observability ADR §3.8): the placement runs in a span
 * linked to its layout, so `Observe.toPerfetto` draws a flow arrow from the draw to the solver. The links of a solver's
 * cache and of a batch are held in `packages/layout/test/ObserveSolverLinks.test.ts`.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Elk from "effect-diagram/Elk"
import * as Layout from "effect-diagram/Layout"
import * as Observe from "effect-diagram/Observe"
import * as Solver from "effect-diagram/Solver"
import * as Testing from "effect-diagram/testing/text"
import { Flowchart } from "effect-diagram/types/flowchart"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"

const SOLVE = "effect-diagram/Layout/solve"

/** A solver that is not the built-ins, so a draw asks it: it answers as the layered engine does. */
const foreign = Layer.effect(
  Solver.Solver,
  Effect.map(Effect.service(Solver.Solver), (s) => Solver.Solver.of({ ...s, solve: (r) => s.solve(r) }))
).pipe(Layer.provide(Layout.layerBuiltins))

describe("a draw linked to the solver that placed it", () => {
  const arrowsOf = (name: string, solver: Layer.Layer<Solver.Solver, Solver.LayoutError>) =>
    it.effect(`a draw placed by ${name}: flow arrows from its layout to the solver`, () =>
      Effect.gen(function*() {
        const capture = yield* Observe.Captures
        yield* Diagram.draw(Flowchart, Flowchart.guide.example)
        const traced = capture.bundle()
        const nameOf = (id: string | undefined) =>
          Option.getOrUndefined(Option.map(Array.findFirst(traced.spans, (s) => s.id === id), (s) => s.name))
        const engines = Array.filter(traced.spans, (s) => s.name === "effect-diagram/engine")
        expect(engines.length).toBeGreaterThan(0)
        for (const engine of engines) {
          expect(Array.map(engine.links ?? [], (l) => l.span)).toEqual([engine.parent])
          expect(nameOf(engine.parent)).toBeDefined()
        }
        const linked = Array.filter(traced.spans, (s) => (s.links ?? []).length > 0)
        const arrows = Array.filter(Observe.toPerfetto(traced).traceEvents, (e) => e.cat === "layout.solver")
        // One arrow a linked span, each a start and an end.
        expect(Array.countBy(arrows, (e) => e.ph === "s")).toBe(linked.length)
        expect(Array.countBy(arrows, (e) => e.ph === "f")).toBe(linked.length)
        // A solve the cache ran was asked by the draw's placement.
        for (const s of Array.filter(linked, (s) => s.name === SOLVE)) {
          expect(nameOf(s.links?.[0]?.span)).toBe("effect-diagram/engine")
        }
      }).pipe(
        Effect.provide(Layer.mergeAll(solver, Testing.fixedText(), Observe.layerCapture({ service: "test" })))
      ))

  arrowsOf("a solver of one's own", foreign)
  arrowsOf("ELK behind a cache", Layout.singlePass(Elk.layerElk))
})
