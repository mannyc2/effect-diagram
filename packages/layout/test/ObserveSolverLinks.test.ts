/**
 * A solve handed off its asker's path says who asked (observability ADR §3.8): the solver cache's miss and each solve
 * of a batch run in a span linked to the span the request was asked in. A cache hit runs no solve and so has no span,
 * nor has a solve asked outside any span.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Layout from "@effect-diagram/layout/Layout"
import * as Solver from "@effect-diagram/layout/Solver"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Tracer from "effect/Tracer"
import { fan, grouped, SPACING } from "./fixtures.ts"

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
})
