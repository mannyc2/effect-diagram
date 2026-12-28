/**
 * The host presets (contract C3, curation sheet 04 "One-Line Layer Presets"): what each provides, what it needs and
 * how it fails to build, pinned; and a program that needs a service a preset leaves out does not run under it alone.
 * In M2 every preset gained the drag's solver (`Drag.VarySolver`), and `browser` the page's own frame clock, motion
 * preferences and announcer, so it builds only where there is a window (`../stage/browser.test.ts` builds it in
 * happy-dom). Each `@ts-expect-error` fails the pinned gate if the line it covers compiles, or fails with another code.
 */
import { describe, expect, expectTypeOf, it } from "@effect/vitest"
import type * as A11y from "effect-diagram/A11y"
import * as Drag from "effect-diagram/Drag"
import * as Elk from "effect-diagram/Elk"
import * as Layers from "effect-diagram/Layers"
import * as Png from "effect-diagram/Png"
import * as Preferences from "effect-diagram/Preferences"
import * as Scene from "effect-diagram/Scene"
import * as Solver from "effect-diagram/Solver"
import * as Text from "effect-diagram/Text"
import * as Video from "effect-diagram/Video"
import * as Effect from "effect/Effect"
import type * as FileSystem from "effect/FileSystem"
import type * as Layer from "effect/Layer"
import type * as Path from "effect/Path"
import type * as AtomRegistry from "effect/reactivity/AtomRegistry"
import * as SubscriptionRef from "effect/SubscriptionRef"

/** What `headless` and `test` provide, `render` beside its rasterizer, and `browser` beside its announcer. */
type Pure = Text.TextMetrics | Text.Fonts | Solver.Solver | Drag.VarySolver | Preferences.Preferences

/** Stands for running a program: it takes only one that needs nothing. */
const ran = (_: Effect.Effect<unknown, unknown, never>): boolean => true

/** A program that asks for each of the pure services. */
const usesAll = Effect.all(
  [Text.TextMetrics, Text.Fonts, Solver.Solver, Drag.VarySolver, Preferences.Preferences],
  { concurrency: 1 }
)

/** Programs that ask for a service only a host gives: a rasterizer, a worker for ELK, a video encoder. */
const rasterizes = Effect.flatMap(Png.Rasterizer, (r) => r.rasterize("<svg/>", { scale: 2 }))
const connects = Effect.flatMap(Elk.ElkWorker, (w) => Effect.scoped(w.connect))
const encodes = Effect.map(Video.Encoder, (e) => e.encode)

describe("Layers", () => {
  it("headless provides text, fonts, the solvers and motion preferences, needs nothing and cannot fail", () => {
    expectTypeOf(Layers.headless).toEqualTypeOf<Layer.Layer<Pure>>()
    expectTypeOf(usesAll.pipe(Effect.provide(Layers.headless))).toEqualTypeOf<
      Effect.Effect<
        [
          Text.TextMetrics["Service"],
          Text.Fonts["Service"],
          Solver.Solver["Service"],
          Drag.VarySolver["Service"],
          Preferences.Preferences["Service"]
        ]
      >
    >()
    // @ts-expect-error TS2379 headless has no rasterizer: `render`, or a `Png.Rasterizer` of the program's own
    // @effect-diagnostics-next-line missingEffectContext:off -- the error this line is here to show
    expect(ran(rasterizes.pipe(Effect.provide(Layers.headless)))).toBe(true)
  })

  it("render adds the rasterizer, fails to build with a PngError, and needs the host's FileSystem and Path", () => {
    expectTypeOf(Layers.render).toEqualTypeOf<
      Layer.Layer<Pure | Png.Rasterizer, Png.PngError, FileSystem.FileSystem | Path.Path>
    >()
    const png = Png.write(Scene.empty(16, 16)).pipe(Effect.provide(Layers.render))
    expectTypeOf(png).toEqualTypeOf<
      Effect.Effect<Uint8Array, Png.PngError | Text.FontError, FileSystem.FileSystem | Path.Path>
    >()
    // @ts-expect-error TS2379 the library reads no platform: the host provides `FileSystem` and `Path`
    // @effect-diagnostics-next-line missingEffectContext:off -- the error this line is here to show
    expect(ran(png)).toBe(true)
  })

  it("browser provides what headless does, an announcer and a registry, its frame clock and preferences the page's own", () => {
    expectTypeOf(Layers.browser).toEqualTypeOf<Layer.Layer<Pure | A11y.Announcer | AtomRegistry.AtomRegistry>>()
    // @ts-expect-error TS2379 a worker is the host's to make and hand over (`Elk.ElkWorker`); no preset makes one
    // @effect-diagnostics-next-line missingEffectContext:off -- the error this line is here to show
    expect(ran(connects.pipe(Effect.provide(Layers.browser)))).toBe(true)
  })

  it("test provides what headless does: a measure alike on every machine, the frame clock left to TestClock", () => {
    expectTypeOf(Layers.test).toEqualTypeOf<Layer.Layer<Pure>>()
    // @ts-expect-error TS2379 a video encoder is the host's (ffmpeg, a fake that keeps frames); no preset provides one
    // @effect-diagnostics-next-line missingEffectContext:off -- the error this line is here to show
    expect(ran(encodes.pipe(Effect.provide(Layers.test)))).toBe(true)
  })

  it.effect("headless and test build with nothing from the host: the bundled face, Levenberg-Marquardt, full motion", () =>
    Effect.gen(function*() {
      const levenbergMarquardt = yield* Effect.provide(Drag.VarySolver, Drag.layerLevenbergMarquardt)
      for (const preset of [Layers.headless, Layers.test]) {
        const [metrics, fonts, solver, vary, preferences] = yield* usesAll.pipe(Effect.provide(preset))
        expect(metrics).toBe(Text.metricsBuiltin)
        expect(fonts).toBe(Text.fontsBuiltin)
        expect(solver.capabilities).toBeDefined()
        expect(vary).toBe(levenbergMarquardt)
        expect(yield* SubscriptionRef.get(preferences.reducedMotion)).toBe(false)
      }
    }))

  it.effect("browser is a page's: built with no window (here, Node), it dies saying so", () =>
    Effect.gen(function*() {
      const built = yield* Effect.provide(Effect.succeed("built"), Layers.browser).pipe(
        Effect.catchDefect((defect) => Effect.succeed(defect))
      )
      expect(built).toBe("Layers.browser is a page's preset: it needs a window")
    }))

  it("a PNG under headless alone does not compile: writing one takes a rasterizer, as filming frames does", () => {
    const png = Png.write(Scene.empty(16, 16)).pipe(Effect.provide(Layers.headless))
    expectTypeOf(png).toEqualTypeOf<Effect.Effect<Uint8Array, Png.PngError | Text.FontError, Png.Rasterizer>>()
    // @ts-expect-error TS2379 headless has no rasterizer: `render`, or a `Png.Rasterizer` of the program's own
    // @effect-diagnostics-next-line missingEffectContext:off -- the error this line is here to show
    expect(ran(png)).toBe(true)
  })
})
