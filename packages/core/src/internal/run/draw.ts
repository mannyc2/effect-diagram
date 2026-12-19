/**
 * `Diagram.draw`, in a module of its own so that the streaming forms (`./streams.ts`), which `Diagram` re-exports, draw
 * without importing `Diagram`.
 */
import * as Kernel from "@effect-diagram/doc/Kernel"
import * as Observe from "@effect-diagram/doc/Observe"
import * as Layout from "@effect-diagram/layout/Layout"
import * as Look from "@effect-diagram/scene/Look"
import * as Solver from "@effect-diagram/scene/Solver"
import * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Clock from "effect/Clock"
import type * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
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
const isWaited = (w: Pipeline.Wanted): boolean => Pipeline.waits(w.engine)
/** A graph the solver in context is to place, in place of an engine the drawing could run itself. */
const isSolved = (w: Pipeline.Wanted): boolean => !Pipeline.waits(w.engine)

/** The solver's placements of graphs, together (`Layout.solveAll`): each distinct graph once, all concurrently. */
const solveAll = (solved: ReadonlyArray<Pipeline.Wanted>, solver: Context.Service.Shape<typeof Solver.Solver>) => {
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
 * What a draw that is observed tallies as it goes, for its wide event: made only when the sink in effect takes `WIDE`.
 */
interface Tally {
  /** The room the drawing was fitted to. */
  width: number | undefined
  /** The passes it ran, the units of work the finished ones' fitting took, and the fitting running now. */
  passes: number
  units: number
  running: Kernel.Run<unknown> | undefined
  /** The graphs engines that wait placed, and those the solver in context placed. */
  waited: number
  solved: number
  /** The names of the engines that placed the attempts the drawing drew, in the order first drawn (`Pipeline.prepare`). */
  readonly engines: Set<string>
  /** Why it failed, when `drawTotal` made its failure a scene. */
  failed: string | undefined
}

/**
 * Places every graph the last pass asked for and lacks, all at once: each engine that waits runs on its graphs side
 * by side with the others, and the solver places the rest together.
 */
const placeAll = (
  unplaced: ReadonlyArray<Pipeline.Wanted>,
  solver: Option.Option<Context.Service.Shape<typeof Solver.Solver>>,
  tally: Tally | undefined
): Effect.Effect<void, Solver.LayoutError | Kernel.BudgetExceeded> => {
  const waited = Array.filter(unplaced, isWaited)
  const own = Effect.forEach(
    waited,
    (w) => Effect.map(w.engine.run(w.graph, w.spacing, w.options), (placed) => (w.placed = placed)),
    { concurrency: AT_ONCE, discard: true }
  )
  const solved = Array.filter(unplaced, isSolved)
  const asked = Option.match(solver, { onNone: () => Effect.void, onSome: (s) => solveAll(solved, s) })
  if (tally !== undefined) {
    tally.waited += waited.length
    tally.solved += solved.length
  }
  return Effect.withSpan(
    Effect.all([own, asked], { concurrency: 2, discard: true }),
    "effect-diagram/engine",
    SPAN
  )
}

/**
 * A pass's fitting run in slices within the budget, kept in `tally` as the one running: its units are the last pass's
 * once the next starts, or once the wide event is made, however the draw ends.
 */
const slicedPass = (
  run: Kernel.Run<Pipeline.Fitted>,
  budget: Kernel.Limits,
  tally: Tally | undefined
): Effect.Effect<Pipeline.Fitted, Kernel.Over> => {
  if (tally !== undefined) {
    tally.units += tally.running?.units ?? 0
    tally.running = run
  }
  return Kernel.sliced(run, budget)
}

/** The most passes a draw runs: past them, graphs still unplaced fail it (`LayoutFailed`). */
const PASSES = 32

/**
 * The drawing's part of a draw, once measured: layout in slices within the budget, then painting. The graphs a pass
 * asks an engine that waits, or the solver in context, to place are placed together, and the drawing drawn again with
 * them, until it asks for none it lacks; a drawing still asking after `PASSES` fails with `LayoutFailed`, rather than
 * painting what it asked for placed at nothing. Observed (`sink`), each pass's scene and the painted one are each a
 * `PassSnapshot` of every mark's box (`draw/pass`, `draw/paint`), and `tally` keeps what the wide event says.
 */
const drawMeasured = <M>(
  self: Drawable<M>,
  model: M,
  options: DrawOptions | undefined,
  { look, measure }: Measured,
  sink: Observe.Sink | undefined,
  tally: Tally | undefined
): Effect.Effect<Drawn<M>, DrawError | Solver.LayoutError> =>
  Effect.gen(function*() {
    const engines = Record.values((yield* Layout.Engines).engines)
    const budget = yield* Kernel.Budget
    const clock = yield* Clock.Clock
    const solver = yield* solverIn
    const known: Array<Pipeline.Wanted> = []
    const meet = Pipeline.waiting(known, Option.getOrUndefined(solver))
    // The look, styles and settings are each pass's alike: only what the engines placed between passes changes.
    const p = Pipeline.prepare(self, model, { ...options, look, engines, measure, sink, ran: tally?.engines }, meet)
    if (tally !== undefined) tally.width = p.width
    for (let round = 1;; round++) {
      const began = clock.monotonicTimeNanosUnsafe()
      // Suspended, so the span holds the whole pass: a fitting run does its first work as it is made.
      const fitted = yield* Effect.withSpan(
        Effect.suspend(() => slicedPass(Pipeline.fit(self, model, p), budget, tally)),
        "effect-diagram/layout",
        SPAN
      ).pipe(
        Effect.mapError((e) => new DrawError({ reason: "BudgetExceeded", diagram: self.name, detail: `${e.max}` }))
      )
      if (tally !== undefined) tally.passes = round
      if (sink !== undefined && (sink.mask & Observe.PASS) !== 0) {
        sink.emit({ _tag: "PassSnapshot", stage: "draw/pass", pass: round, boxes: Pipeline.boxesOf(fitted.scene) })
      }
      const unplaced = Array.filter(known, (w) => w.placed === undefined)
      if (unplaced.length > 0 && round === PASSES) {
        const detail = `${unplaced.length} graphs still unplaced after ${PASSES} passes`
        return yield* new DrawError({ reason: "LayoutFailed", diagram: self.name, detail })
      }
      if (unplaced.length === 0) {
        // Painting is a slice of its own after a layout that ran past half a slice, by the fiber's `Clock` (as the
        // slices are timed): its monotonic time, as fine as `performance.now`. The yield comes before the paint span,
        // so the span times the painting alone.
        if (Number(clock.monotonicTimeNanosUnsafe() - began) / 1_000_000 > budget.sliceMs / 2) yield* Effect.yieldNow
        const drawn = yield* Effect.withSpan(
          Effect.sync(() => Pipeline.finish(self, model, p, fitted)),
          "effect-diagram/paint",
          SPAN
        )
        if (sink !== undefined && (sink.mask & Observe.PASS) !== 0) {
          sink.emit({ _tag: "PassSnapshot", stage: "draw/paint", pass: round, boxes: Pipeline.boxesOf(drawn.scene) })
        }
        return drawn
      }
      yield* Effect.catchTag(
        placeAll(unplaced, solver, tally),
        "BudgetExceeded",
        (e) => Effect.fail(new DrawError({ reason: "BudgetExceeded", diagram: self.name, detail: `${e.max}` }))
      )
    }
  })

/** Why a draw failed: its error's reason (a `DrawError`'s, a `LayoutError`'s), else `defect` or `interrupted`. */
const whyFailed = (cause: Cause.Cause<unknown>): string =>
  Option.match(Cause.findErrorOption(cause), {
    onNone: () => (Cause.hasInterrupts(cause) ? "interrupted" : "defect"),
    onSome: (e) => (Predicate.hasProperty(e, "reason") && Predicate.isString(e.reason) ? e.reason : "failed")
  })

/** The engines a drawing ran, comma-joined in the order first run: one pass over the set, no list made. */
const enginesOf = (engines: ReadonlySet<string>): string => {
  let out = ""
  for (const name of engines) out = out === "" ? name : `${out},${name}`
  return out
}

/**
 * A drawing's problems' codes, each once, comma-joined in the order first found: no list made of them, and with none
 * or one, nothing made at all.
 */
const codesOf = (problems: Drawn["problems"]): string => {
  if (problems.length <= 1) return problems[0]?.code ?? ""
  const seen = new Set<string>()
  let out = ""
  for (const { code } of problems) {
    if (seen.has(code)) continue
    seen.add(code)
    out = out === "" ? code : `${out},${code}`
  }
  return out
}

/**
 * A draw's wide event (`unit` "draw"): its time, whether it drew, and its fields: the type, the room, the passes and
 * the units of work their fitting took, the engines the drawing ran and the graphs engines that wait and the solver
 * placed; drawn, the marks, the form, the problems and their codes (distinct, comma-joined); else why it failed.
 */
const wideOf = <M>(name: string, tally: Tally, exit: Exit.Exit<Drawn<M>, unknown>, ms: number): Observe.Event => {
  const fields: Record<string, string | number | boolean> = {
    type: name,
    passes: tally.passes,
    units: tally.units + (tally.running?.units ?? 0),
    engines: enginesOf(tally.engines),
    placedByEffectEngines: tally.waited,
    placedBySolver: tally.solved
  }
  if (tally.width !== undefined && Number.isFinite(tally.width)) fields["width"] = tally.width
  if (Exit.isSuccess(exit)) {
    const drawn = exit.value
    fields["marks"] = drawn.scene.marks.length
    fields["form"] = drawn.form
    fields["problems"] = drawn.problems.length
    fields["problemCodes"] = codesOf(drawn.problems)
  }
  const failed = Exit.isSuccess(exit) ? tally.failed : whyFailed(exit.cause)
  if (failed !== undefined) fields["reason"] = failed
  return { _tag: "WideEvent", unit: "draw", ms, ok: failed === undefined, fields }
}

/**
 * A draw observed: the sink in effect read once, inside the draw's span, and handed to `draw` bound to the span
 * (`Observe.boundIn`, in the one step the fiber is read in); when it takes `WIDE`, the draw's wide event once it ends,
 * however it ends (drawn, failed, died or interrupted), timed by the sink's clock. With no sink, `draw` is all there
 * is: one read of the fiber's context.
 */
const observing = <M, E, R>(
  name: string,
  draw: (sink: Observe.Sink | undefined, tally: Tally | undefined) => Effect.Effect<Drawn<M>, E, R>
): Effect.Effect<Drawn<M>, E, R> =>
  Effect.withFiber((fiber) => {
    const sink = Observe.boundIn(fiber)
    if (sink === undefined || (sink.mask & Observe.WIDE) === 0) return draw(sink, undefined)
    const tally: Tally = {
      width: undefined,
      passes: 0,
      units: 0,
      running: undefined,
      waited: 0,
      solved: 0,
      engines: new Set(),
      failed: undefined
    }
    const now = Observe.clockOf(sink)
    const began = now()
    // Told as the draw ends, in the one step `onExit` takes: an interrupted draw is told too, not ok.
    return Effect.onExitPrimitive(draw(sink, tally), (exit) => {
      sink.emit(wideOf(name, tally, exit, now() - began))
      return undefined
    })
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
  observing(
    self.name,
    (sink, tally) => Effect.flatMap(measured(options), (m) => drawMeasured(self, model, options, m, sink, tally))
  ).pipe(spanned(self.name, options))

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
  observing(
    self.name,
    (sink, tally) =>
      Effect.flatMap(measured(options), (m) =>
        drawMeasured(self, model, options, m, sink, tally).pipe(
          Effect.catch((e) => {
            if (tally !== undefined) tally.failed = e.reason
            return Effect.succeed(
              e._tag === "DrawError" && e.reason === "BudgetExceeded"
                ? Pipeline.failed(self.name, model, options?.width, "too-large", e.detail)
                : Pipeline.failed(self.name, model, options?.width, "omitted", e)
            )
          }),
          Effect.catchDefect((e) => {
            if (tally !== undefined) tally.failed = "defect"
            return Effect.succeed(Pipeline.failed(self.name, model, options?.width, "omitted", e))
          })
        ))
  ).pipe(spanned(self.name, options))

/**
 * A fitting done already (`Diagram.responsive`'s bisection fits each width it tries): the room it fitted to, what it
 * fitted, the units of work it took and the engines that placed its attempts (kept only when the sink takes `WIDE`).
 */
export interface Fitting {
  readonly width: number
  readonly shot: Pipeline.Fitted
  readonly units: number
  readonly engines: ReadonlyArray<string>
}

/**
 * A drawing finished from a fitting done already, observed as the draw it stands for (`totalWith` at its room) is:
 * in a draw span of its own, under which its painting and checks are told; a snapshot of its one pass and of the
 * painted scene (`draw/pass`, `draw/paint`) when the sink takes `PASS`; one wide event (`unit` "draw", one pass, the
 * fitting's units and engines) when it takes `WIDE`. A drawing that throws is a scene that says so (`omitted`).
 */
export const finishedWith = <M>(
  self: Drawable<M>,
  model: M,
  p: Pipeline.Prepared<M>,
  fitting: Fitting
): Effect.Effect<Drawn<M>> =>
  observing(self.name, (sink, tally) => {
    if (tally !== undefined) {
      tally.width = fitting.width
      tally.passes = 1
      tally.units = fitting.units
      for (const name of fitting.engines) tally.engines.add(name)
    }
    if (sink !== undefined && (sink.mask & Observe.PASS) !== 0) {
      sink.emit({ _tag: "PassSnapshot", stage: "draw/pass", pass: 1, boxes: Pipeline.boxesOf(fitting.shot.scene) })
    }
    // Its painting told under its own span, as a draw's is.
    const painting = sink === p.sink ? p : { ...p, sink }
    const painted = Effect.sync(() => {
      const drawn = Pipeline.finish(self, model, painting, fitting.shot)
      if (sink !== undefined && (sink.mask & Observe.PASS) !== 0) {
        sink.emit({ _tag: "PassSnapshot", stage: "draw/paint", pass: 1, boxes: Pipeline.boxesOf(drawn.scene) })
      }
      return drawn
    })
    return Effect.catchDefect(Effect.withSpan(painted, "effect-diagram/paint", SPAN), (e) => {
      if (tally !== undefined) tally.failed = "defect"
      return Effect.succeed(Pipeline.failed(self.name, model, fitting.width, "omitted", e))
    })
  }).pipe(spanned(self.name, { width: fitting.width }))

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
