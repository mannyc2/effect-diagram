/**
 * `Diagram.draw`, in a module of its own so that the streaming forms (`./streams.ts`), which `Diagram` re-exports, draw
 * without importing `Diagram`.
 */
import * as Kernel from "@effect-diagram/doc/Kernel"
import * as Observe from "@effect-diagram/doc/Observe"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Layout from "@effect-diagram/layout/Layout"
import * as Look from "@effect-diagram/scene/Look"
import * as Solver from "@effect-diagram/scene/Solver"
import * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import { dual } from "effect/Function"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import type { Drawable, DrawAttempt, Drawn, DrawOptions } from "./diagramTypes.ts"
import * as Meter from "./meter.ts"
import * as Pipeline from "./pipeline.ts"

/** Spans without a captured stack: each would cost an Error a draw, and point only into this library. */
const SPAN = { captureStackTrace: false } as const

/** What each reason a draw failed for says, after its type's name. */
const WHY: Readonly<Record<DrawError["reason"], string>> = {
  LayoutFailed: "its layout failed",
  BudgetExceeded: "its layout ran past the units of work it was allowed",
  InvalidModel: "the model is not one it draws"
}

/**
 * Why a draw failed where it could: its layout ran past `Kernel.Budget`'s `maxUnits` (`BudgetExceeded`, its `detail`
 * the units it was allowed, its `cause` the `Problem.DiagramError` that says `TooLarge`), an engine could not place it
 * (`LayoutFailed`), or the model was not one the type draws (`InvalidModel`). A drawing that throws is no `DrawError`: it is a defect, and `drawTotal` turns it into a scene.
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
{
  override get message(): string {
    return `${this.diagram}: ${WHY[this.reason]}${this.detail === undefined ? "" : `: ${this.detail}`}`
  }
}

/** A draw's failures, told apart by tag; the guard is taken from the proxy once, here. */
const { $is: isFailure } = /*#__PURE__*/ Data.taggedEnum<DrawError | Solver.LayoutError>()
const isDrawError = /*#__PURE__*/ isFailure("DrawError")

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

/** Layout past its budget as a draw's failure. */
const overBudget = (diagram: string) => ({ max, over }: Kernel.BudgetExceeded): DrawError =>
  new DrawError({
    reason: "BudgetExceeded",
    diagram,
    detail: `${max}`,
    cause: new Problem.DiagramError({ reason: new Problem.TooLarge({ limit: "units", max, actual: over }) })
  })

/**
 * What a draw that is observed tallies as it goes, for its wide event: made only when the sink in effect takes `WIDE`.
 */
interface Tally {
  /** The room the drawing was fitted to. */
  width: number | undefined
  /** 1 once its fitting is done, else 0. */
  passes: number
  /** The meter its layouts' units of work are counted on, once it lays out. */
  meter: { readonly units: number } | undefined
  /** The graphs engines not of `Layout`'s names placed (a custom one, ELK), and those the solver in context placed. */
  waited: number
  solved: number
  /** The names of the engines that placed the attempts the drawing drew, in the order first drawn (`Pipeline.prepare`). */
  readonly engines: Set<string>
  /** Why it failed, when `drawTotal` made its failure a scene. */
  failed: string | undefined
}

/** How a draw's drawing meets its engines (`Pipeline.engineIn`): the solver in context, and the graphs tallied. */
const meeting = (tally: Tally | undefined) =>
  Effect.map(solverIn, (solver) =>
    Pipeline.engineIn(Option.getOrUndefined(solver), (by) => {
      if (tally !== undefined) tally[by === "solver" ? "solved" : "waited"] += 1
    }))

/** A scene's marks' boxes as a snapshot of the draw's one pass, when the sink takes `PASS`. */
const snapshot = (
  sink: Observe.Sink | undefined,
  stage: "draw/pass" | "draw/paint",
  drawn: Drawn<unknown>["scene"]
) => {
  if (sink !== undefined && (sink.mask & Observe.PASS) !== 0) {
    sink.emit({ _tag: "PassSnapshot", stage, pass: 1, boxes: Pipeline.boxesOf(drawn) })
  }
}

/** The fitted scene finished, as the draw's paint span. */
const finishing = <M>(
  self: Drawable<M>,
  model: M,
  p: Pipeline.Prepared<M>,
  fitted: Pipeline.Fitted,
  sink: Observe.Sink | undefined
) =>
  Effect.withSpan(
    // Suspended, so the span times the painting.
    Effect.suspend(() => Pipeline.finish(self, model, p, fitted, sink)),
    "effect-diagram/paint",
    SPAN
  )

/**
 * The drawing's part of a draw, once measured: layout within the budget, its runs sharing one meter, then painting.
 * The drawing waits where it must, on an engine or the solver in context. Observed (`sink`), the fitted scene and the
 * painted one are each a `PassSnapshot` of every mark's box (`draw/pass`, `draw/paint`), and `tally` keeps what the
 * wide event says.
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
    const { sliceMs } = Kernel.limits(yield* Kernel.Budget)
    const meet = yield* meeting(tally)
    const p = Pipeline.prepare(self, model, { ...options, look, engines, measure, meet, ran: tally?.engines })
    const meter = yield* Effect.withFiberSucceed(Meter.meterIn)
    if (tally !== undefined) {
      tally.width = p.width
      tally.meter = meter
    }
    const began = meter.since
    const fitted = yield* Effect.withSpan(
      Meter.metered(Effect.suspend(() => Pipeline.fit(self, model, p)), meter),
      "effect-diagram/layout",
      SPAN
    ).pipe(Effect.catchTag("BudgetExceeded", (e) => Effect.fail(overBudget(self.name)(e))))
    if (tally !== undefined) tally.passes = 1
    snapshot(sink, "draw/pass", fitted.scene)
    // Painting is a slice of its own after a layout that ran past half a slice, by the fiber's `Clock`. The yield comes
    // before the paint span, so the span times the painting alone.
    if (meter.now() - began > sliceMs / 2) yield* Effect.yieldNow
    const { drawn } = yield* finishing(self, model, p, fitted, sink)
    snapshot(sink, "draw/paint", drawn.scene)
    return drawn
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
 * A draw's wide event (`unit` "draw"): its time, whether it drew, and its fields: the type, the room, the passes (1
 * once fitted) and the units of work fitting took, the engines the drawing ran and the graphs engines not of
 * `Layout`'s names (`placedByEffectEngines`) and the solver placed; drawn,
 * the marks, the form, the problems and their codes (distinct, comma-joined); else why it failed.
 */
const wideOf = <M>(name: string, tally: Tally, exit: Exit.Exit<Drawn<M>, unknown>, ms: number): Observe.Event => {
  const fields: Record<string, string | number | boolean> = {
    type: name,
    passes: tally.passes,
    units: tally.meter?.units ?? 0,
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
      meter: undefined,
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
 * `Layout.register`; an engine or a solver that waits holds up its own draw alone. The budget's
 * `maxParts` is the cap the doors that take unknown input check (`check`, `salvage`, `drawUnknown`), not this one: a model handed here is drawn whatever its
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
              isDrawError(e) && e.reason === "BudgetExceeded"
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
 * A fitting done already (`Diagram.responsive`'s bisection fits each width it tries): what it fitted, its meter and the
 * engines that placed its attempts (kept only when observed).
 */
export interface Fitting {
  readonly shot: Pipeline.Fitted
  readonly meter: { readonly units: number }
  readonly engines: ReadonlyArray<string>
  readonly waited: number
  readonly solved: number
}

/**
 * How `Diagram.responsive` fits a model at each width it tries: as a draw there fits it, on a meter of its own, so what
 * it fitted is that draw's. `none` where it would fail or the drawing throws: a draw there says why.
 */
export const fittings = <M>(self: Drawable<M>, model: M, options: DrawOptions | undefined) =>
  Effect.gen(function*() {
    const { look, measure } = yield* measured(options)
    const engines = Record.values((yield* Layout.Engines).engines)
    const ran = new Set<string>()
    const count = { waited: 0, solved: 0 }
    const meet = Pipeline.engineIn(Option.getOrUndefined(yield* solverIn), (by) => {
      count[by === "solver" ? "solved" : "waited"] += 1
    })
    const p = Pipeline.prepare(self, model, { ...options, look, engines, measure, meet, ran })
    const cap = p.look.metrics.maxWidth[self.name] ?? Infinity
    const fitAt = (width: number): Effect.Effect<Option.Option<Fitting>> =>
      Effect.withFiber((fiber) => {
        ran.clear()
        count.waited = 0
        count.solved = 0
        const meter = Meter.meterIn(fiber)
        const fitted = Effect.suspend(() => Pipeline.fit(self, model, p, Math.min(width, cap)))
        return Meter.metered(fitted, meter).pipe(
          Effect.map((shot) => Option.some({ shot, meter, engines: Array.fromIterable(ran), ...count })),
          Effect.catch(() => Effect.succeedNone),
          Effect.catchDefect(() => Effect.succeedNone)
        )
      })
    return { p, fitAt }
  })

/**
 * A drawing finished from a fitting done already, observed as the draw it stands for (`totalWith` at `width`) is: in a
 * draw span of its own, under which its painting and checks are told; a snapshot of its one pass and of the painted
 * scene (`draw/pass`, `draw/paint`) when the sink takes `PASS`; one wide event (`unit` "draw", the fitting's units and
 * engines) when it takes `WIDE`. One that fails or throws is a scene that says so (`omitted`).
 */
export const finishedWith = <M>(
  self: Drawable<M>,
  model: M,
  p: Pipeline.Prepared<M>,
  { engines, meter, shot, solved, waited }: Fitting,
  width: number
): Effect.Effect<Drawn<M>> =>
  observing(self.name, (sink, tally) => {
    if (tally !== undefined) {
      Object.assign(tally, { width: shot.scene.fit.given, passes: 1, meter, solved, waited })
      for (const name of engines) tally.engines.add(name)
    }
    snapshot(sink, "draw/pass", shot.scene)
    const omitted = (reason: string) => (e: unknown) => {
      if (tally !== undefined) tally.failed = reason
      return Effect.succeed(Pipeline.failed(self.name, model, width, "omitted", e))
    }
    return finishing(self, model, p, shot, sink).pipe(
      Effect.map(({ drawn }) => {
        snapshot(sink, "draw/paint", drawn.scene)
        return drawn
      }),
      Effect.catch((e) => omitted(e.reason)(e)),
      Effect.catchDefect(omitted("defect"))
    )
  }).pipe(spanned(self.name, { width }))

/** A model's drawing as a visual, with what `Diagram.toVisual` is given in place of the services a draw reads. */
export const visualWith = <M>(
  self: Drawable<M>,
  model: M,
  { engines, look, measure, previous, width }:
    & Pick<DrawAttempt, "look" | "measure" | "engines">
    & Partial<Pick<DrawAttempt, "width" | "previous">>
): Effect.Effect<Pipeline.Finished<M>, Solver.LayoutError> =>
  Effect.gen(function*() {
    const meet = yield* meeting(undefined)
    const p = Pipeline.prepare(self, model, { look, measure, engines, width, previous, meet })
    const meter = yield* Effect.withFiberSucceed(Meter.meterIn)
    return yield* Meter.metered(Pipeline.fit(self, model, p), meter).pipe(
      Effect.flatMap((fitted) => Pipeline.finish(self, model, p, fitted)),
      Effect.catchTag("BudgetExceeded", (e) =>
        Effect.succeed({ drawn: Pipeline.failed(self.name, model, width, "too-large", e.max), visual: undefined }))
    )
  })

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
