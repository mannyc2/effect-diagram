/**
 * A solve handed off its asker's path says who asked (observability ADR §3.8): the solver cache's miss and each solve
 * of a batch run in a span linked to the span the request was asked in, and a draw's placement by a solver in one
 * linked to its layout, so `Observe.toPerfetto` draws a flow arrow from the draw to the solver. A cache hit runs no
 * solve and so has no span, nor has a solve asked outside any span.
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
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Tracer from "effect/Tracer"
import { fan, grouped, SPACING } from "./layout-graphs.ts"

const SOLVE = "effect-diagram/Layout/solve"
const LINK = { "ed.link": "layout.solver" }

/** What runs, and every span made while it ran, in the order they started. */
const spansOf = <A, E, R>(self: Effect.Effect<A, E, R>) =>
  Effect.gen(function*() {
    const spans: Array<Tracer.Span> = []
    const native = yield* Effect.tracer
    const tracer = Tracer.make({
      span: (options) => {
        const span = native.span(options)
        spans.push(span)
        return span
      }
    })
    yield* Effect.withTracer(self, tracer)
    return spans
  })

/** A span of this program's, not one carried in from outside. */
const isOwnSpan = /*#__PURE__*/ Data.taggedEnum<Tracer.AnySpan>().$is("Span")

const named = (spans: ReadonlyArray<Tracer.Span>, name: string) => Array.filter(spans, (s) => s.name === name)

/** Each link of a span, as what it says and the name of the span it leaves. */
const linksOf = (span: Tracer.Span | undefined) =>
  Array.map(span?.links ?? [], (l) => [l.attributes, isOwnSpan(l.span) ? l.span.name : "external"])

const request: Solver.Request = { ...fan, kind: "layered", spacing: SPACING }
const other: Solver.Request = { ...grouped, kind: "layered", spacing: SPACING }

const solve = (r: Solver.Request) => Effect.flatMap(Solver.Solver, (s) => s.solve(r))

/** A solver that is not the built-ins, so a draw asks it: it answers as the layered engine does. */
const foreign = Layer.effect(
  Solver.Solver,
  Effect.map(Effect.service(Solver.Solver), (s) => Solver.Solver.of({ ...s, solve: (r) => s.solve(r) }))
).pipe(Layer.provide(Layout.layerBuiltins))

describe("a solve linked to the span that asked for it", () => {
  it.effect("the cache's miss is linked to its asker; its hit runs no solve", () =>
    Effect.gen(function*() {
      const spans = yield* spansOf(Effect.gen(function*() {
        yield* Effect.withSpan(solve(request), "first")
        yield* Effect.withSpan(solve(request), "second")
        yield* Effect.withSpan(solve(other), "third")
      }))
      const solves = named(spans, SOLVE)
      expect(Array.map(solves, linksOf)).toEqual([[[LINK, "first"]], [[LINK, "third"]]])
      expect(solves[0]?.attributes.get("solver.by")).toBe("cache")
      expect(solves[0]?.attributes.get("solver.nodes")).toBe(4)
    }).pipe(Effect.provide(Layout.singlePass(Layout.layerBuiltins))))

  it.effect("each solve of a batch is linked to the call that asked, told to a sink or not", () =>
    Effect.gen(function*() {
      const all = Layout.solveAll([request, other, request], { batch: 2 })
      const sink = yield* Observe.make({ mask: Observe.WIDE, capacity: 100 })
      for (const run of [all, all.pipe(Observe.withSink(sink))]) {
        const spans = yield* spansOf(Effect.withSpan(run, "caller"))
        const solves = named(spans, SOLVE)
        // Two distinct requests, each solved once.
        expect(Array.map(solves, linksOf)).toEqual([
          [[LINK, "effect-diagram/Layout/solveAll"]],
          [[LINK, "effect-diagram/Layout/solveAll"]]
        ])
        expect(Array.map(solves, (s) => s.attributes.get("solver.by"))).toEqual(["batch", "batch"])
      }
    }).pipe(Effect.provide(Layout.layerBuiltins)))

  it.effect("asked outside a span, or with the tracer off, a solve makes none", () =>
    Effect.gen(function*() {
      expect(yield* spansOf(solve(request))).toEqual([])
      const off = yield* spansOf(Effect.withTracerEnabled(Effect.withSpan(solve(other), "caller"), false))
      expect(off).toEqual([])
    }).pipe(Effect.provide(Layout.singlePass(Layout.layerBuiltins))))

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
