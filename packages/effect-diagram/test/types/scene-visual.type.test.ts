/**
 * The Visual rows of the Bad-Usage Matrix (specs/curation/01 §4: V1–V5, V8) and of the golden programs' type matrix
 * (specs/08 §3: T1, T3, T8). Each bad use is a `@ts-expect-error` in a function no test calls: the type checker runs
 * them, and a line that stops failing to type-check fails the types stage.
 */
import { describe, expectTypeOf, it } from "@effect/vitest"
import type * as Scene from "effect-diagram/Scene"
import type * as Solver from "effect-diagram/Solver"
import * as Text from "effect-diagram/Text"
import * as Visual from "effect-diagram/Visual"
import * as Effect from "effect/Effect"
import type * as Result from "effect/Result"

const measure = Text.measureBuiltin
const sync = Visual.rect({ width: 10, height: 10 })
const asyncLayout = Visual.customLayout({
  key: "k",
  version: 1,
  mode: "async",
  children: [],
  solve: () => Effect.succeed({ size: { width: 0, height: 0 }, positions: new Map<string, Scene.Point>() })
})
const a = Visual.ref("a")
const b = Visual.ref("b")

/** Bad uses: each line under `@ts-expect-error` must not type-check. */
const rejected = [
  // V1 / T1: compileSync takes no Visual<"async">.
  () =>
    // @ts-expect-error TS2345 a Visual<"async"> needs prepare or compile
    Visual.compileSync(asyncLayout, { measure }),
  // V2: "async" climbs through row, column and withOverlay.
  () =>
    // @ts-expect-error TS2345 a row holding an async child is async
    Visual.compileSync(Visual.row([sync, asyncLayout]), { measure }),
  () =>
    // @ts-expect-error TS2345 a column holding an async child is async
    Visual.compileSync(Visual.column([asyncLayout]), { measure }),
  () =>
    // @ts-expect-error TS2345 an async overlay makes the host async
    Visual.compileSync(sync.pipe(Visual.withOverlay([asyncLayout])), { measure }),
  // V3 / T3: compile needs Text.TextMetrics, so it is no Effect that needs nothing (the Effect language service
  // reports the same missing service, which the expected error stands for here).
  // @effect-diagnostics missingEffectContext:off
  (): Effect.Effect<Scene.Scene, Solver.LayoutError> =>
    // @ts-expect-error TS2375 Text.TextMetrics is required
    Visual.compile(Visual.text("hi")),
  // @effect-diagnostics missingEffectContext:error
  // V4: children first, options after.
  () =>
    // @ts-expect-error TS2353 options before children
    Visual.row({ gap: 8 }, [Visual.empty]),
  // V5: named dimension bags.
  () =>
    // @ts-expect-error TS2554 a rect takes { width, height }
    Visual.rect(120, 60),
  () =>
    // @ts-expect-error TS2345 a circle takes { radius }
    Visual.circle(24),
  // V8: a connector is no relation.
  () =>
    // @ts-expect-error TS2739 connectors attach with withOverlay
    sync.pipe(Visual.withRelations([Visual.connect(a.right, b.left)]))
]

describe("Visual types", () => {
  it("rejects the bad uses", () => {
    expectTypeOf(rejected).toBeArray()
  })

  it("carries the mode in the type (T1, V2)", () => {
    expectTypeOf(asyncLayout).toEqualTypeOf<Visual.Visual<"async">>()
    expectTypeOf(Visual.row([sync, sync])).toEqualTypeOf<Visual.Visual<"sync">>()
    expectTypeOf(Visual.row([sync, asyncLayout])).toEqualTypeOf<Visual.Visual<"async">>()
    expectTypeOf(sync.pipe(Visual.withOverlay([asyncLayout]))).toEqualTypeOf<Visual.Visual<"async">>()
    expectTypeOf(Visual.compileSync(sync, { measure })).toEqualTypeOf<Result.Result<Scene.Scene, Solver.LayoutError>>()
  })

  it("needs TextMetrics to compile (T3)", () => {
    expectTypeOf(Visual.compile(sync)).toEqualTypeOf<
      Effect.Effect<Scene.Scene, Solver.LayoutError, Text.TextMetrics>
    >()
    expectTypeOf(Visual.prepare(asyncLayout)).toEqualTypeOf<
      Effect.Effect<Visual.PreparedVisual, Solver.LayoutError, Text.TextMetrics>
    >()
  })

  it("infers one type data-first and data-last (T8)", () => {
    const at = { x: 1, y: 2 }
    expectTypeOf(Visual.bind(sync, a)).toEqualTypeOf(sync.pipe(Visual.bind(a)))
    expectTypeOf(Visual.qualify(asyncLayout, "p")).toEqualTypeOf(asyncLayout.pipe(Visual.qualify("p")))
    expectTypeOf(Visual.pad(sync, 4)).toEqualTypeOf(sync.pipe(Visual.pad(4)))
    expectTypeOf(Visual.place(sync, at)).toEqualTypeOf(sync.pipe(Visual.place(at)))
    expectTypeOf(Visual.withId(asyncLayout, "x")).toEqualTypeOf(asyncLayout.pipe(Visual.withId("x")))
    expectTypeOf(Visual.withOpacity(sync, 0.5)).toEqualTypeOf(sync.pipe(Visual.withOpacity(0.5)))
    expectTypeOf(Visual.withPose(sync, { rotate: 5 })).toEqualTypeOf(sync.pipe(Visual.withPose({ rotate: 5 })))
    expectTypeOf(Visual.withBackdrop(sync, sync)).toEqualTypeOf(sync.pipe(Visual.withBackdrop(sync)))
    expectTypeOf(Visual.withOverlay(sync, [asyncLayout])).toEqualTypeOf(sync.pipe(Visual.withOverlay([asyncLayout])))
    expectTypeOf(Visual.withRelations(sync, [Visual.align("left", [a, b])])).toEqualTypeOf(
      sync.pipe(Visual.withRelations([Visual.align("left", [a, b])]))
    )
    expectTypeOf(Visual.beside(sync, asyncLayout, { direction: at })).toEqualTypeOf(
      sync.pipe(Visual.beside(asyncLayout, { direction: at }))
    )
    expectTypeOf(Visual.prepare(sync)).toEqualTypeOf(sync.pipe(Visual.prepare()))
    expectTypeOf(Visual.compile(sync)).toEqualTypeOf(sync.pipe(Visual.compile()))
    expectTypeOf(Visual.compileSync(sync, { measure })).toEqualTypeOf(sync.pipe(Visual.compileSync({ measure })))
    expectTypeOf((p: Visual.PreparedVisual) => Visual.evaluate(p)).toEqualTypeOf((p: Visual.PreparedVisual) =>
      Visual.evaluate()(p)
    )
    expectTypeOf((p: Visual.PreparedVisual) => Visual.envelope(p, at)).toEqualTypeOf((p: Visual.PreparedVisual) =>
      Visual.envelope(at)(p)
    )
  })
})
