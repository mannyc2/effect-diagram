/**
 * `Diagram.draw`, in a module of its own so that the streaming forms (`./streams.ts`), which `Diagram` re-exports, draw
 * without importing `Diagram`.
 */
import * as Kernel from "@effect-diagram/doc/Kernel"
import * as Layout from "@effect-diagram/layout/Layout"
import * as Look from "@effect-diagram/scene/Look"
import * as Solver from "@effect-diagram/scene/Solver"
import * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import type * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import { dual } from "effect/Function"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import type { Drawable, Drawn, DrawOptions } from "./diagramTypes.ts"
import * as Pipeline from "./pipeline.ts"

/** Spans without a captured stack: each would cost an Error a draw, and point only into this library. */
const SPAN = { captureStackTrace: false } as const

/**
 * Why a draw failed where it could: its layout ran past `Kernel.Budget`'s `maxUnits` (`BudgetExceeded`, its `detail`
 * the units it was allowed), an engine could not place it (`LayoutFailed`), or the model was not one the type draws
 * (`InvalidModel`). A drawing that throws is no `DrawError`: it is a defect, and `drawTotal` turns it into a scene.
 */
export class DrawError
  extends /*#__PURE__*/ Schema.TaggedError<DrawError, { readonly "~effect-diagram/core/DrawError": unique symbol }>()(
    "DrawError",
    {
      reason: /*#__PURE__*/ Schema.Literals(["LayoutFailed", "BudgetExceeded", "InvalidModel"]),
      /** The type's name. */
      diagram: Schema.String,
      detail: /*#__PURE__*/ Schema.optionalKey(Schema.String),
      cause: /*#__PURE__*/ Schema.optionalKey(/*#__PURE__*/ Schema.Defect())
    }
  )
{}

/** The text measure for a look: the host's `TextMetrics` prepared for its font, else the built-in widths. */
export const measureFor = (look: Look.Look): Effect.Effect<Text.Measure, never, Text.TextMetrics> =>
  Effect.flatMap(
    Text.TextMetrics,
    (m) => Effect.orElseSucceed(m.prepare([look.metrics.font]), () => Text.measureBuiltin)
  )

/** What a draw measures in: its look, and the host's text service prepared for the look's font. */
interface Measured {
  readonly look: Look.Look
  readonly measure: Text.Measure
}

/**
 * The look a draw is in (`options.look`, else `Look.Current`) and its measure, as a span: the host's part of a draw.
 * A text service that dies dies here, before the drawing runs, so no caller takes it for the drawing's defect.
 */
const measured = (options: DrawOptions | undefined): Effect.Effect<Measured, never, Text.TextMetrics> =>
  Effect.gen(function*() {
    const look = options?.look ?? (yield* Look.Current)
    const measure = yield* Effect.withSpan(measureFor(look), "effect-diagram/measure", SPAN)
    return { look, measure }
  })

/**
 * A draw's own span: its type and the width it was asked for, and once drawn, how many marks its scene holds, so a
 * trace says what each draw cost for how much of a drawing.
 */
const spanned = <M>(name: string, options: DrawOptions | undefined) => <E, R>(drawn: Effect.Effect<Drawn<M>, E, R>) =>
  Effect.withSpan(
    Effect.tap(drawn, (d) => Effect.annotateCurrentSpan("marks", d.scene.marks.length)),
    "effect-diagram/draw",
    { ...SPAN, attributes: options?.width === undefined ? { type: name } : { type: name, width: options.width } }
  )

/** The solver in context that places a draw's graphs: none when it is the built-in engines, which draw runs itself. */
const solverIn = /*#__PURE__*/ Effect.map(
  /*#__PURE__*/ Effect.serviceOption(Solver.Solver),
  /*#__PURE__*/ Option.filter((s) => !Layout.isBuiltins(s))
)

/** Engines that wait run at once on a pass's graphs: a pass asks for few (one a form, one a nested graph). */
const AT_ONCE = 8

/** A graph an engine that waits is to place. */
type Waited = Pipeline.Wanted & { readonly engine: Layout.EffectEngine }
/** A graph the solver in context is to place, in place of a plain engine. */
type Solved = Pipeline.Wanted & { readonly engine: Layout.Engine }
const isWaited = (w: Pipeline.Wanted): w is Waited => Layout.isEffectEngine(w.engine)
const isSolved = (w: Pipeline.Wanted): w is Solved => !Layout.isEffectEngine(w.engine)

/** The solver's placements of graphs, together (`Layout.solveAll`): each distinct graph once, all concurrently. */
const solveAll = (solved: ReadonlyArray<Solved>, solver: Context.Service.Shape<typeof Solver.Solver>) => {
  const hybrid = Pipeline.isHybridSolver(solver)
  return Layout.solveAll(
    Array.map(solved, (w) => w.request ?? Layout.requestOf(w.engine.name, w.graph, w.spacing))
  ).pipe(
    Effect.map(Array.forEach((placed, i) => {
      const w = solved[i]
      if (w !== undefined) {
        const honours = hybrid ? w.engine.honors : Layout.honoursOf(w.engine, solver.capabilities)
        w.placed = Layout.placementOf(w.graph, placed, honours)
      }
    })),
    Effect.provideService(Solver.Solver, solver)
  )
}

/**
 * Places every graph the last pass asked for and lacks, all at once: each engine that waits runs on its graphs side
 * by side with the others, and the solver places the rest together.
 */
const placeAll = (
  unplaced: ReadonlyArray<Pipeline.Wanted>,
  solver: Option.Option<Context.Service.Shape<typeof Solver.Solver>>
): Effect.Effect<void, Solver.LayoutError> => {
  const own = Effect.forEach(
    Array.filter(unplaced, isWaited),
    (w) => Effect.map(w.engine.effect(w.graph, w.spacing), (placed) => (w.placed = placed)),
    { concurrency: AT_ONCE, discard: true }
  )
  const solved = Array.filter(unplaced, isSolved)
  const asked = Option.match(solver, { onNone: () => Effect.void, onSome: (s) => solveAll(solved, s) })
  return Effect.withSpan(
    Effect.all([own, asked], { concurrency: 2, discard: true }),
    "effect-diagram/engine",
    SPAN
  )
}

/** The most passes a draw runs: past them, graphs still unplaced fail it (`LayoutFailed`). */
const PASSES = 32

/**
 * The drawing's part of a draw, once measured: layout in slices within the budget, then painting. The graphs a pass
 * asks an engine that waits, or the solver in context, to place are placed together, and the drawing drawn again with
 * them, until it asks for none it lacks; a drawing still asking after `PASSES` fails with `LayoutFailed`, rather than
 * painting what it asked for placed at nothing.
 */
const drawMeasured = <M>(
  self: Drawable<M>,
  model: M,
  options: DrawOptions | undefined,
  { look, measure }: Measured
): Effect.Effect<Drawn<M>, DrawError | Solver.LayoutError> =>
  Effect.gen(function*() {
    const engines = Record.values((yield* Layout.Engines).engines)
    const budget = yield* Kernel.Budget
    const clock = yield* Clock.Clock
    const solver = yield* solverIn
    const known: Array<Pipeline.Wanted> = []
    const meet = Pipeline.waiting(known, Option.getOrUndefined(solver))
    // The look, styles and settings are each pass's alike: only what the engines placed between passes changes.
    const p = Pipeline.prepare(self, model, { ...options, look, engines, measure }, meet)
    for (let round = 1;; round++) {
      const began = clock.monotonicTimeNanosUnsafe()
      // Suspended, so the span holds the whole pass: a fitting run does its first work as it is made.
      const fitted = yield* Effect.withSpan(
        Effect.suspend(() => Kernel.sliced(Pipeline.fit(self, model, p), budget)),
        "effect-diagram/layout",
        SPAN
      ).pipe(
        Effect.mapError((e) => new DrawError({ reason: "BudgetExceeded", diagram: self.name, detail: String(e.max) }))
      )
      const unplaced = Array.filter(known, (w) => w.placed === undefined)
      if (unplaced.length > 0 && round === PASSES) {
        const detail = `${unplaced.length} graphs still unplaced after ${PASSES} passes`
        return yield* new DrawError({ reason: "LayoutFailed", diagram: self.name, detail })
      }
      if (unplaced.length === 0) {
        // Painting is a slice of its own after a layout that ran past half a slice, by the fiber's `Clock` (as the
        // slices are timed): its monotonic time, as fine as `performance.now`.
        const finish = Effect.sync(() => Pipeline.finish(self, model, p, fitted))
        const paint = Number(clock.monotonicTimeNanosUnsafe() - began) / 1_000_000 > budget.sliceMs / 2
          ? Effect.andThen(Effect.yieldNow, finish)
          : finish
        return yield* Effect.withSpan(paint, "effect-diagram/paint", SPAN)
      }
      yield* placeAll(unplaced, solver)
    }
  })

/**
 * Draws in the Effect pipeline: stages as spans, layout in slices within `Kernel.Budget`, measuring with
 * `TextMetrics`, in `options.look` or else the look around it (`Look.Current`, `Look.standard` unless provided).
 * Engines beyond the type's own, for settings that name one (a custom engine, ELK), are offered with
 * `Layout.register`. An engine that waits is run on each graph the drawing asks it to place, and the drawing drawn
 * again with the placements, until it asks for none it lacks. The budget's `maxParts` is the cap the doors that take
 * unknown input check (`check`, `salvage`, `drawUnknown`), not this one: a model handed here is drawn whatever its
 * parts, its layout within `maxUnits`, past which it fails with `DrawError` (`BudgetExceeded`). A drawing that throws
 * is a defect, not a scene: `drawTotal` turns either into a scene that says so.
 */
export const drawWith = <M>(
  self: Drawable<M>,
  model: M,
  options?: DrawOptions
): Effect.Effect<Drawn<M>, DrawError | Solver.LayoutError, Text.TextMetrics> =>
  Effect.flatMap(measured(options), (m) => drawMeasured(self, model, options, m)).pipe(spanned(self.name, options))

/**
 * `drawWith` for input one does not trust: a draw that fails gives a scene with nothing drawn that says `too-large`
 * (past the budget) or `omitted` (anything else), and a drawing that throws one that says `omitted` (an error), where
 * `drawWith` would fail or die. What a host that must always show something draws with. The host's text service is
 * not the drawing: a service that dies is no fault of the model, so it stays a defect (spec 08 G6).
 */
export const totalWith = <M>(
  self: Drawable<M>,
  model: M,
  options?: DrawOptions
): Effect.Effect<Drawn<M>, never, Text.TextMetrics> =>
  Effect.flatMap(measured(options), (m) =>
    drawMeasured(self, model, options, m).pipe(
      Effect.catch((e) =>
        Effect.succeed(
          e._tag === "DrawError" && e.reason === "BudgetExceeded"
            ? Pipeline.failed(self.name, model, options?.width, "too-large", e.detail)
            : Pipeline.failed(self.name, model, options?.width, "omitted", e)
        )
      ),
      Effect.catchDefect((e) => Effect.succeed(Pipeline.failed(self.name, model, options?.width, "omitted", e)))
    )).pipe(spanned(self.name, options))

/**
 * Whether a value is something to draw: a name, a drawing and its forms. Total: any value may be asked; a model is
 * data and never holds a drawing.
 */
export const isDrawable = (u: unknown): u is Drawable<unknown> =>
  Predicate.hasProperty(u, "name") && Predicate.isString(u.name) && Predicate.hasProperty(u, "drawing") &&
  Predicate.isFunction(u.drawing) && Predicate.hasProperty(u, "forms") && Array.isArray(u.forms)

/**
 * Draws a model (`drawWith`), the diagram first or last: `Diagram.draw(Flowchart, model)` or
 * `Flowchart.pipe(Diagram.draw(model))`. Past the budget it fails with `DrawError`; a drawing that throws is a
 * defect. `drawTotal` draws untrusted input.
 */
export const draw: {
  <M>(
    model: M,
    options?: DrawOptions
  ): (self: Drawable<M>) => Effect.Effect<Drawn<M>, DrawError | Solver.LayoutError, Text.TextMetrics>
  <M>(
    self: Drawable<M>,
    model: M,
    options?: DrawOptions
  ): Effect.Effect<Drawn<M>, DrawError | Solver.LayoutError, Text.TextMetrics>
} = /*#__PURE__*/ dual((args) => isDrawable(args[0]), drawWith)

/**
 * Draws a model whatever happens to its drawing (`totalWith`): a draw that fails or a drawing that throws gives a
 * scene that says so, never a failure. Only the host's text service dying is a defect. The diagram first or last, as
 * `draw`.
 */
export const drawTotal: {
  <M>(model: M, options?: DrawOptions): (self: Drawable<M>) => Effect.Effect<Drawn<M>, never, Text.TextMetrics>
  <M>(self: Drawable<M>, model: M, options?: DrawOptions): Effect.Effect<Drawn<M>, never, Text.TextMetrics>
} = /*#__PURE__*/ dual((args) => isDrawable(args[0]), totalWith)
