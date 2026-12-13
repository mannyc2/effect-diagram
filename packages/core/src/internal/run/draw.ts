/**
 * `Diagram.draw`, in a module of its own so that the streaming forms (`./streams.ts`), which `Diagram` re-exports, draw
 * without importing `Diagram`.
 */
import * as Kernel from "@effect-diagram/doc/Kernel"
import * as Layout from "@effect-diagram/layout/Layout"
import * as Look from "@effect-diagram/scene/Look"
import * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import { dual } from "effect/Function"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import type { Drawable, Drawn, DrawOptions } from "./diagramTypes.ts"
import * as Pipeline from "./pipeline.ts"

/** Spans without a captured stack: each would cost an Error a draw, and point only into this library. */
const SPAN = { captureStackTrace: false } as const

/** The text measure for a look: the host's `TextMetrics` prepared for its font, else the built-in widths. */
export const measureFor = (look: Look.Look): Effect.Effect<Text.Measure, never, Text.TextMetrics> =>
  Effect.flatMap(
    Text.TextMetrics,
    (m) => Effect.orElseSucceed(m.prepare([look.metrics.font]), () => Text.measureBuiltin)
  )

/**
 * Draws in the Effect pipeline: stages as spans, layout in slices within `Kernel.Budget`, measuring with
 * `TextMetrics`, in `options.look` or else the look around it (`Look.Current`, `Look.standard` unless provided). Engines beyond the type's own, for settings that name one (a custom engine, ELK), are offered with
 * `Layout.register`. An engine that waits is run on each graph the drawing asks it to place, and the drawing drawn
 * again with the placements, until it asks for none it lacks. The budget's `maxParts` is the cap the doors that take
 * unknown input check (`check`, `salvage`, `drawUnknown`), not this one: a model handed here is drawn whatever its
 * parts, its layout within `maxUnits`, past which it draws nothing and says `too-large`. A drawing that throws is a
 * defect, not a scene: `drawTotal` turns one into a scene that says `omitted`.
 */
export const drawWith = <M>(
  self: Drawable<M>,
  model: M,
  options?: DrawOptions
): Effect.Effect<Drawn, never, Text.TextMetrics> =>
  Effect.gen(function*() {
    const look = options?.look ?? (yield* Look.Current)
    const measure = yield* Effect.withSpan(measureFor(look), "effect-diagram/measure", SPAN)
    const engines = Record.values((yield* Layout.Engines).engines)
    const budget = yield* Kernel.Budget
    const clock = yield* Clock.Clock
    const known: Array<Pipeline.Wanted> = []
    for (let round = 0;; round++) {
      const began = clock.monotonicTimeNanosUnsafe()
      const p = Pipeline.prepare(self, model, { ...options, look, engines, measure }, Pipeline.waiting(known))
      const fitted = yield* Effect.withSpan(
        Kernel.sliced(Pipeline.fit(self, model, p), budget),
        "effect-diagram/layout",
        SPAN
      )
      const unplaced = Array.filter(known, (w) => w.placed === undefined)
      if (unplaced.length === 0 || round === 31) {
        // Painting is a slice of its own after a layout that ran past half a slice, by the fiber's `Clock` (as the
        // slices are timed): its monotonic time, as fine as `performance.now`.
        const finish = Effect.sync(() => Pipeline.finish(self, model, p, fitted))
        const paint = Number(clock.monotonicTimeNanosUnsafe() - began) / 1_000_000 > budget.sliceMs / 2
          ? Effect.andThen(Effect.yieldNow, finish)
          : finish
        return yield* Effect.withSpan(paint, "effect-diagram/paint", SPAN)
      }
      for (const w of unplaced) {
        w.placed = yield* Effect.withSpan(w.engine.effect(w.graph, w.spacing), "effect-diagram/engine", SPAN)
      }
    }
  }).pipe(
    Effect.catch((e) => Effect.succeed(Pipeline.failed(self.name, options?.width, "too-large", e.max))),
    Effect.withSpan("effect-diagram/draw", { ...SPAN, attributes: { type: self.name } })
  )

/**
 * `drawWith` for input one does not trust: a drawing that throws gives a scene with nothing drawn that says `omitted`
 * (an error), where `drawWith` would die. What a host that must always show something draws with.
 */
export const totalWith = <M>(
  self: Drawable<M>,
  model: M,
  options?: DrawOptions
): Effect.Effect<Drawn, never, Text.TextMetrics> =>
  Effect.catchDefect(
    drawWith(self, model, options),
    (e) => Effect.succeed(Pipeline.failed(self.name, options?.width, "omitted", e))
  )

/**
 * Whether a value is something to draw: a name, a drawing and its forms. Total: any value may be asked; a model is
 * data and never holds a drawing.
 */
export const isDrawable = (u: unknown): u is Drawable<unknown> =>
  Predicate.hasProperty(u, "name") && Predicate.isString(u.name) && Predicate.hasProperty(u, "drawing") &&
  Predicate.isFunction(u.drawing) && Predicate.hasProperty(u, "forms") && Array.isArray(u.forms)

/**
 * Draws a model (`drawWith`), the diagram first or last: `Diagram.draw(Flowchart, model)` or
 * `Flowchart.pipe(Diagram.draw(model))`. A drawing that throws is a defect; `drawTotal` draws untrusted input.
 */
export const draw: {
  <M>(model: M, options?: DrawOptions): (self: Drawable<M>) => Effect.Effect<Drawn, never, Text.TextMetrics>
  <M>(self: Drawable<M>, model: M, options?: DrawOptions): Effect.Effect<Drawn, never, Text.TextMetrics>
} = /*#__PURE__*/ dual((args) => isDrawable(args[0]), drawWith)

/**
 * Draws a model whatever its drawing does (`totalWith`): one that throws gives a scene that says `omitted`, never a
 * defect. The diagram first or last, as `draw`.
 */
export const drawTotal: {
  <M>(model: M, options?: DrawOptions): (self: Drawable<M>) => Effect.Effect<Drawn, never, Text.TextMetrics>
  <M>(self: Drawable<M>, model: M, options?: DrawOptions): Effect.Effect<Drawn, never, Text.TextMetrics>
} = /*#__PURE__*/ dual((args) => isDrawable(args[0]), totalWith)
