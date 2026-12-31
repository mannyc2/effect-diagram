/**
 * A model drawn, in steps every way of drawing shares: `measured` takes what the host gives (the look, a measure for its
 * faces, the engines it offers), `ready` settles what the drawing reads, `laid` lays it out in the form that fits
 * (`Fit.run`) within the budget, and `painted` paints it in the look and gathers every problem found. In a module of
 * its own so that the streaming forms (`./streams.ts`), which `Diagram` re-exports, draw without importing `Diagram`.
 */
import * as Kernel from "@effect-diagram/doc/Kernel"
import type * as Observe from "@effect-diagram/doc/Observe"
import type * as Part from "@effect-diagram/doc/Part"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Layout from "@effect-diagram/layout/Layout"
import * as Solver from "@effect-diagram/layout/Solver"
import * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Visual from "@effect-diagram/scene/Visual"
import * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import { dual, identity, memoize } from "effect/Function"
import * as JsonPointer from "effect/JsonPointer"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Fit from "../../Fit.ts"
import { spaced } from "../kits/density.ts"
import type { Drawable, DrawAttempt, Drawn, DrawOptions, Picture } from "./diagramTypes.ts"
import { drawnOf, preparedOf } from "./drawn.ts"
import { engineIn } from "./engines.ts"
import * as Meter from "./meter.ts"
import * as Parts from "./parts.ts"
import { inRange } from "./range.ts"
import { observing, snapshot, type Tally } from "./told.ts"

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
 * (`LayoutFailed`), or the model was not one the type draws (`InvalidModel`). A drawing that throws is no `DrawError`:
 * it is a defect, and `drawTotal` turns it into a scene.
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

type Failure = DrawError | Solver.LayoutError

/** A draw's failures, told apart by tag; the guard is taken from the proxy once, here. */
const { $is: isFailure } = /*#__PURE__*/ Data.taggedEnum<Failure>()
const isDrawError = /*#__PURE__*/ isFailure("DrawError")

/** A model's `layout` field: its type's Schema has checked it, so an object there is settings. */
const isSettings = (u: unknown): u is Layout.Settings => Predicate.isObject(u)
/** A model's `look` field, checked by its type's Schema as an override. */
const isOverride = (u: unknown): u is Look.Override => Predicate.isObject(u)

/** A model's lists as `Part.collection` keys them by default, by `id`, else by `from` and `to`: for a page with no catalog. */
export const listsOf = (model: unknown): ReadonlyArray<Part.Keying> =>
  Predicate.isObject(model)
    ? Array.flatMap(Record.keys(model), (
      key
    ) => (Array.isArray(model[key]) ? [{ key, id: "id", ends: ["from", "to"] as const }] : []))
    : []

/** The look a model is drawn in, the model's own merged over the draw's and refined for its type, and its own. */
export const lookOf = (name: string, model: unknown, given: Look.Look) => {
  const theirs = Predicate.isObject(model) ? model["look"] : undefined
  const mine = isOverride(theirs) ? theirs : undefined
  return { look: Look.forType(Look.merge(given, mine), name), mine }
}

/** The model's own look rules, by where a fix removes them. */
const rulesOf = (name: string, mine: Look.Override | undefined) => {
  if (mine === undefined) return []
  const type = `/look/types/${JsonPointer.escapeToken(name)}`
  return [
    ...Array.map(mine.rules ?? [], (r, i) => [r, `/look/rules/${i}`] as const),
    ...Array.map(mine.types?.[name]?.rules ?? [], (r, i) => [r, `${type}/rules/${i}`] as const)
  ]
}

/** What the host gives a draw: its look, a measure for the faces drawn with, and the engines it offers by name. */
type Host = Pick<DrawAttempt, "look" | "measure" | "engines">

/** The mono faces a text service could not load: each would be asked for, and fail, again at every draw. */
const unloadedBy = /*#__PURE__*/ memoize((_metrics: typeof Text.TextMetrics.Service) => new Set<string>())

/**
 * The text measure for a look: the host's `TextMetrics` prepared for its two faces, for its label face alone where the
 * other cannot be loaded (from then on that service is asked for the label face alone), else the built-in widths.
 */
export const measureFor = (look: Look.Look): Effect.Effect<Text.Measure, never, Text.TextMetrics> =>
  Effect.flatMap(Text.TextMetrics, (m) => {
    const { font, mono } = look.metrics
    const unloaded = unloadedBy(m)
    const face = mono.src ?? mono.family
    // Kept only once the label face loads without it: where neither loads, the next draw asks for both again.
    const prepared = unloaded.has(face)
      ? m.prepare([font])
      : Effect.catch(
        m.prepare([font, mono]),
        () => Effect.tap(m.prepare([font]), () => Effect.sync(() => unloaded.add(face)))
      )
    return Effect.orElseSucceed(prepared, () => Text.measureBuiltin)
  })

/**
 * What the host gives a draw, its measure as a span, for the faces of the look the model is drawn in: its own may name
 * others than the host's. A text service that dies dies here, before the drawing runs, so no caller takes it for the
 * drawing's defect; a model's look that cannot be merged is the drawing's to say, so here the host's stands for it.
 */
export const measured = (
  name: string,
  model: unknown,
  options: DrawOptions | undefined
): Effect.Effect<Host, never, Text.TextMetrics> =>
  Effect.gen(function*() {
    const look = options?.look ?? (yield* Look.Current)
    const own = Result.getOrElse(Result.try(() => lookOf(name, model, look).look), () => look)
    const measure = yield* Effect.withSpan(measureFor(own), "effect-diagram/measure", SPAN)
    return { look, measure, engines: Record.values((yield* Layout.Engines).engines) }
  })

/** What a draw reads, settled before anything is laid out. */
export type Ready = ReturnType<typeof ready>

/**
 * What a draw reads: the look and its rules for the model, the engines (the type's own first, so a name it uses is its
 * own engine), the settings layered (the model's, then the draw's), the room (the look's reading width when none is
 * given), the type's cap on it, the text floor and the last drawing.
 */
export const ready = <M>(self: Drawable<M>, model: M, options: DrawOptions | undefined, host: Host) => {
  const { look: own, mine } = lookOf(self.name, model, host.look)
  // Drawn with its `space` at its density; painted alike, since no paint reads the space.
  const look = spaced(own)
  const colls = Array.map(self.collections ?? listsOf(model), (c) => ({ ...c, id: c.id ?? "id" }))
  const settings = Predicate.isObject(model) ? model["layout"] : undefined
  const { maxWidth, minText, readingWidth } = look.metrics
  const last = options?.previous
  return {
    attempt: {
      look,
      style: Look.stylesOf(look, self.name, colls, self.derive?.(model) ?? model, self.styles?.(model)),
      measure: host.measure,
      engines: [...self.engines, ...host.engines]
    },
    ownRules: rulesOf(self.name, mine),
    scoped: host.look.types?.[self.name]?.rules,
    authored: Layout.ReducerSettings.combine(isSettings(settings) ? settings : {}, options?.layout ?? {}),
    width: options?.width ?? readingWidth,
    cap: maxWidth[self.name] ?? Infinity,
    minText: options?.minText ?? minText,
    previous: last === undefined || Visual.isPreparedVisual(last) ? last : preparedOf(last)
  }
}

/**
 * What a scene was drawn from, for a type whose drawing gives a visual: the visual, and what `painted` prepares it over
 * (its attempt's preparation, else the last drawing the attempt was drawn over).
 */
interface Drew {
  readonly visual: Visual.Visual
  readonly over: Visual.PreparedVisual | undefined
}

/** A fitted scene and what it was drawn from. */
export interface Fitted {
  readonly scene: Scene.Scene
  readonly from: Drew | undefined
}

/** Layout past its budget as a draw's failure. */
const overBudget = (diagram: string) => ({ max, over }: Kernel.BudgetExceeded) =>
  Effect.fail(
    new DrawError({
      reason: "BudgetExceeded",
      diagram,
      detail: `${max}`,
      cause: new Problem.DiagramError({ reason: new Problem.TooLarge({ limit: "units", max, actual: over }) })
    })
  )

/**
 * The drawing laid out at `width`, within the type's cap, in the first of its forms that fits (`Fit.run`): its runs on
 * one meter of the budget, an attempt drawn costing a unit a mark and one more beside its layout's. It waits where it
 * must, on an engine or the solver in context (`engineIn`), and counts on `tally` what a wide event says.
 */
export const laid = <M>(
  self: Drawable<M>,
  model: M,
  { attempt, authored, cap, minText, previous }: Ready,
  width: number,
  tally?: Tally
): Effect.Effect<Fitted, Failure> =>
  Effect.gen(function*() {
    const solver = Option.filter(yield* Effect.serviceOption(Solver.Solver), (s) => !Layout.isBuiltins(s))
    const meet = engineIn(Option.getOrUndefined(solver), (by) => {
      if (tally !== undefined) tally[by === "solver" ? "solved" : "waited"] += 1
    })
    const engines = Array.map(attempt.engines, meet)
    const { look, measure } = attempt
    // What each attempt's scene was drawn from, by its marks, which fitting keeps as they are.
    const drew = new Map<Scene.Scene["marks"], Drew>()
    // What an attempt's drawing gave, as its scene: a visual laid out, unless the scene it compiles to is known.
    const sceneOf = (out: Picture, previous: Visual.PreparedVisual | undefined) => {
      if (!Visual.isVisual(out)) return Effect.succeed(out)
      const known = Parts.compiled(out)
      const from = (scene: Scene.Scene, over: Visual.PreparedVisual | undefined) => {
        drew.set(scene.marks, { visual: out, over })
        return scene
      }
      return known !== undefined
        ? Effect.succeed(from(known, previous))
        : Effect.map(Visual.prepare(out, { look, measure, previous }), (made) => from(made.scene, made))
    }
    const context = (
      settings: Layout.Settings,
      width: number | undefined,
      previous?: Visual.PreparedVisual,
      prepared?: unknown
    ): DrawAttempt => ({ ...attempt, engines, settings, width, previous, prepared })
    const draw = (
      m: M,
      settings: Layout.Settings,
      width: number | undefined,
      previous?: Visual.PreparedVisual,
      prepared?: unknown
    ) =>
      self.drawing(m, context(settings, width, previous, prepared)).pipe(
        Effect.flatMap((out) => sceneOf(out, previous)),
        Effect.flatMap((scene) => {
          // A graph's drawing says the engine that placed it; one that runs none names its own way of drawing.
          if (tally !== undefined && Array.some(engines, (e) => e.name === scene.engine)) {
            tally.engines.add(scene.engine)
          }
          return Meter.charged(scene, scene.marks.length + 1)
        })
      )
    const room = Math.min(width, cap)
    const meter = yield* Effect.withFiberSucceed(Meter.meterIn)
    if (tally !== undefined) Object.assign(tally, { width: room, meter })
    const fitting = Fit.run(draw, self.forms, model, authored, { width: room, minText, context, previous })
    const scene = yield* Effect.catchTag(Meter.metered(fitting, meter), "BudgetExceeded", overBudget(self.name))
    if (tally !== undefined) tally.passes = 1
    return { scene, from: drew.get(scene.marks) }
  })

/** A drawing painted, and for a type whose drawing gave a visual, the visual it is prepared from. */
interface Painted<M> {
  readonly drawn: Drawn<M>
  readonly visual: Visual.Visual | undefined
}

/** A model's own words in a field every built-in model has, a blank being none (`Part` would bring a page its Schema). */
const ownText = (model: unknown, field: "title" | "description"): string | undefined =>
  Predicate.hasProperty(model, field) && typeof model[field] === "string" && /\S/.test(model[field])
    ? model[field]
    : undefined

/**
 * What a drawing of a model says of itself in words: the model's own `description`, else its type's (`describe`). A
 * blank from either is none.
 */
export const wordsOf = <M>(self: Pick<Drawable<M>, "describe">, model: M): string => {
  const words = ownText(model, "description") ?? self.describe?.(model) ?? ""
  return /\S/.test(words) ? words : ""
}

/** What a throw said of itself. */
const reasonOf = (thrown: unknown): string => (thrown instanceof Error ? thrown.message : String(thrown))

/**
 * The scene with its type, its title and its words, each the drawing's own where it gave one: else the type's name, the
 * model's `title` and `wordsOf`. So a type says its words once, in `describe`, and every drawing of it carries them. A
 * `describe` that throws costs its drawing the words, with a problem that says so, and nothing else.
 */
export const named = <M>(
  self: Drawable<M>,
  model: M,
  scene: Scene.Scene
): readonly [Scene.Scene, ReadonlyArray<Problem.Problem>] => {
  const words = scene.description === "" ? Result.try(() => wordsOf(self, model)) : Result.succeed(scene.description)
  return [
    {
      ...scene,
      type: scene.type === "" || scene.type === "empty" ? self.name : scene.type,
      title: scene.title === "" ? ownText(model, "title") ?? "" : scene.title,
      description: Result.getOrElse(words, () => "")
    },
    Result.match(words, {
      onSuccess: () => [],
      onFailure: (e) => [Problem.make("omitted", "", `the ${self.name} \`describe\` threw: ${reasonOf(e)}`)]
    })
  ]
}

/**
 * The fitted scene named (`named`) and painted in the look, its text made to read on authors' colours (`legible`), what
 * SVG cannot draw left out (`inRange`), with every problem found on the way: the type's lint, the layout's, fitting's,
 * the look's, words that threw, each mark left out, each label overlap the drawing leaves, and each text that does not
 * read. The painting is told to `sink`.
 *
 * A type's visual is prepared again under the painted scene emptied of marks, over the attempt's preparation (whose kept
 * subtrees it reuses). The type painted its marks as the draw paints them, so it prepares to the painted scene; where the
 * painting changed a mark, it is not the drawing, and the painted scene stands as it.
 */
const painted = <M>(
  self: Drawable<M>,
  model: M,
  p: Ready,
  { from, scene: fitted }: Fitted,
  sink?: Observe.Sink
): Effect.Effect<Painted<M>, Solver.LayoutError> =>
  Effect.suspend(() => {
    const { look, measure, style } = p.attempt
    const draws = typeof self.draws === "function" ? self.draws(fitted) : self.draws ?? []
    const [whole, unsaid] = named(self, model, fitted)
    // The look's rules first: a width or dash they set can be past SVG's range too.
    const [held, lost] = inRange(Look.paint(whole, style, look, draws, sink))
    const [scene, legible] = Scene.legible(Scene.repaint(held, look), look, sink)
    const overlaps = Scene.overlaps(scene, sink)
    const problems = [
      ...Array.flatMap(self.lint ?? [], (rule) => rule(model)),
      ...scene.layout,
      ...scene.fit.problems,
      ...Look.unhonored(style, self.name, draws, p.ownRules, p.scoped, fitted.marks),
      ...unsaid,
      ...lost,
      ...overlaps
    ]
    // A drawing that says its own contrast (venn, radar, xychart) is not said twice.
    const said = new Set(Array.flatMap(problems, (q) => (q.code === "low-contrast" ? [q.at] : [])))
    const all = [...problems, ...Array.filter(legible, (q) => !said.has(q.at))]
    const kept = () =>
      scene.marks.length === fitted.marks.length && Array.every(scene.marks, (m, i) => m === fitted.marks[i])
    if (from === undefined || !kept()) {
      return Effect.succeed<Painted<M>>({ drawn: drawnOf(model, scene, all), visual: undefined })
    }
    const visual = Visual.withBackdrop(Visual.fromScene({ ...scene, marks: [] }), from.visual)
    return Effect.map(Visual.prepare(visual, { look, measure, previous: from.over }), (prepared): Painted<M> => ({
      drawn: { ...drawnOf(model, prepared.scene, all), prepared },
      visual
    }))
  })

/** The fitted scene painted as the draw's paint span; the fitted and the painted scene each a snapshot (`draw/pass`, `draw/paint`). */
export const painting = <M>(
  self: Drawable<M>,
  model: M,
  p: Ready,
  fitted: Fitted,
  sink: Observe.Sink | undefined
): Effect.Effect<Drawn<M>, Solver.LayoutError> =>
  Effect.suspend(() => {
    snapshot(sink, "draw/pass", fitted.scene)
    return Effect.map(
      Effect.withSpan(painted(self, model, p, fitted, sink), "effect-diagram/paint", SPAN),
      ({ drawn }) => {
        snapshot(sink, "draw/paint", drawn.scene)
        return drawn
      }
    )
  })

/**
 * A draw's own span: its type and the width it was asked for, and once drawn, how many marks its scene holds, so a
 * trace says what each draw cost for how much of a drawing.
 */
export const spanned = (type: string, width: number | undefined) => <M, E, R>(drawn: Effect.Effect<Drawn<M>, E, R>) =>
  Effect.withSpan(
    Effect.tap(drawn, (d) => Effect.annotateCurrentSpan("marks", d.scene.marks.length)),
    "effect-diagram/draw",
    { ...SPAN, attributes: width === undefined ? { type } : { type, width } }
  )

/** A drawing that threw (`omitted`) or ran past its units (`too-large`): an empty scene and why, so no caller fails. */
const failed = <M>(name: string, model: M, width: number | undefined, code: Problem.Code, why: unknown): Drawn<M> => {
  const message = `the ${name} drawing ${code === "omitted" ? "threw" : "ran past its units of work"}: ${reasonOf(why)}`
  const scene = { ...Scene.empty(width ?? 0, 0), type: name }
  return drawnOf(model, scene, [Problem.make(code, "", message, { severity: "error" })])
}

/** A draw that cannot fail: one that did, or threw, gives a scene that says why; `tally` keeps the reason. */
export const total =
  <M>(self: Drawable<M>, model: M, width: number | undefined, tally: Tally | undefined) =>
  (drawn: Effect.Effect<Drawn<M>, Failure>): Effect.Effect<Drawn<M>> => {
    const none = (reason: string, code: Problem.Code, why: unknown) => {
      if (tally !== undefined) tally.failed = reason
      return Effect.succeed(failed(self.name, model, width, code, why))
    }
    return drawn.pipe(
      Effect.catch((e) =>
        isDrawError(e) && e.reason === "BudgetExceeded"
          ? none(e.reason, "too-large", e.detail)
          : none(e.reason, "omitted", e)
      ),
      Effect.catchDefect((e) => none("defect", "omitted", e))
    )
  }

/** One draw, observed in a span of its own, what it fails with left as `leave` leaves it. */
const drawing = <M, E>(
  self: Drawable<M>,
  model: M,
  options: DrawOptions | undefined,
  leave: (tally: Tally | undefined) => (drawn: Effect.Effect<Drawn<M>, Failure>) => Effect.Effect<Drawn<M>, E>
): Effect.Effect<Drawn<M>, E, Text.TextMetrics> =>
  observing(
    self.name,
    (sink, tally) =>
      Effect.flatMap(measured(self.name, model, options), (host) =>
        leave(tally)(Effect.gen(function*() {
          const { sliceMs } = Kernel.limits(yield* Kernel.Budget)
          const p = ready(self, model, options, host)
          const { now, since } = yield* Effect.withFiberSucceed(Meter.meterIn)
          const fitted = yield* Effect.withSpan(laid(self, model, p, p.width, tally), "effect-diagram/layout", SPAN)
          // Painting is a slice of its own after a layout that ran past half a slice, by the fiber's `Clock`. The yield
          // comes before the paint span, so the span times the painting alone.
          if (now() - since > sliceMs / 2) yield* Effect.yieldNow
          return yield* painting(self, model, p, fitted, sink)
        })))
  ).pipe(spanned(self.name, options?.width))

/**
 * Draws in the Effect pipeline: stages as spans, layout in slices within `Kernel.Budget`, measuring with
 * `TextMetrics`, in `options.look` or else the look around it (`Look.Current`, `Look.standard` unless provided).
 * Engines beyond the type's own, for settings that name one (a custom engine, ELK), are offered with
 * `Layout.register`; an engine or a solver that waits holds up its own draw alone. The budget's `maxParts` is the cap
 * the doors that take unknown input check (`check`, `salvage`, `drawUnknown`), not this one: a model handed here is
 * drawn whatever its parts, its layout within `maxUnits`, past which it fails with `DrawError` (`BudgetExceeded`). A
 * drawing that throws is a defect, not a scene: `drawTotal` turns either into a scene that says so.
 */
export const drawWith = <M>(
  self: Drawable<M>,
  model: M,
  options?: DrawOptions
): Effect.Effect<Drawn<M>, Failure, Text.TextMetrics> => drawing(self, model, options, () => identity)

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
  drawing(self, model, options, (tally) => total(self, model, options?.width, tally))

/** A model's drawing as a visual, with what `Diagram.toVisual` is given in place of the services a draw reads. */
export const visualWith = <M>(
  self: Drawable<M>,
  model: M,
  env: Host & Partial<Pick<DrawAttempt, "width" | "previous">>
): Effect.Effect<Painted<M>, Solver.LayoutError> =>
  Effect.suspend(() => {
    const p = ready(self, model, env, env)
    return laid(self, model, p, p.width).pipe(
      Effect.flatMap((fitted) => painted(self, model, p, fitted)),
      Effect.catchTag("DrawError", (e) =>
        Effect.succeed({ drawn: failed(self.name, model, env.width, "too-large", e.detail), visual: undefined }))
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
 * defect. `drawTotal` draws untrusted input. A model typed `any` fits every place of these calls, so their order tells
 * them apart: the diagram last takes one with options in a call of its own (`0 extends 1 & M` only when `M` is `any`),
 * and the diagram first comes before the rest.
 */
export const draw: {
  <M>(
    model: 0 extends 1 & M ? M : never,
    options: DrawOptions | undefined
  ): (self: Drawable<M>) => Effect.Effect<Drawn<M>, Failure, Text.TextMetrics>
  <M>(self: Drawable<M>, model: M, options?: DrawOptions): Effect.Effect<Drawn<M>, Failure, Text.TextMetrics>
  <M>(model: M, options?: DrawOptions): (self: Drawable<M>) => Effect.Effect<Drawn<M>, Failure, Text.TextMetrics>
} = /*#__PURE__*/ dual((args) => isDrawable(args[0]), drawWith)

/**
 * Draws a model whatever happens to its drawing (`totalWith`): a draw that fails or a drawing that throws gives a
 * scene that says so, never a failure. Only the host's text service dying is a defect. The diagram first or last, as
 * `draw`.
 */
export const drawTotal: {
  <M>(
    model: 0 extends 1 & M ? M : never,
    options: DrawOptions | undefined
  ): (self: Drawable<M>) => Effect.Effect<Drawn<M>, never, Text.TextMetrics>
  <M>(self: Drawable<M>, model: M, options?: DrawOptions): Effect.Effect<Drawn<M>, never, Text.TextMetrics>
  <M>(model: M, options?: DrawOptions): (self: Drawable<M>) => Effect.Effect<Drawn<M>, never, Text.TextMetrics>
} = /*#__PURE__*/ dual((args) => isDrawable(args[0]), totalWith)
