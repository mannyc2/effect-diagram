/**
 * A diagram type is its model Schema with members attached. `Diagram.make(Model, options)` returns the same
 * Schema plus the type's name, drawing, forms, engines, catalog and guide, the way `Schema.toTaggedUnion`
 * attaches `match` and `guards`. Every Schema API keeps working on a diagram type: decode, encode, `is`, `make`,
 * JSON Schema, Standard Schema, optics, nesting in another Schema.
 *
 * Drawing is total: a reference that resolves to nothing is skipped and reported, never thrown, so drafts,
 * salvaged input and streamed prefixes all draw (the `drawTotal` law holds every type to it). There is no branded
 * "checked" model type.
 *
 * One pipeline, run by Effect: `draw` runs the stages as spans (measure, layout, fit, paint), drives layout in slices,
 * measures with `TextMetrics` and runs engines that wait. It takes a `Drawable`, the Schema-free members a type's
 * `draw` module exports, so a page that draws typed models never loads Schema. The library is for programs that run
 * Effect (U-effect-only), so there is no door without a runtime; Effect is used where it adds something
 * (U-effect-value): the stages' inner loops stay plain, and so do the pure functions (`check`, `problems`,
 * `salvage`). Step 2 builds the type, its members, the checks of unknown input, `describe` and `network`; step 5
 * `draw`, `drawUnknown`, the streaming forms (`scenes`, `atWidths`, `prefixes`) and `responsive`; step 11
 * `toJsonSchema`, `Types` and `types`.
 *
 * @since 1.0.0
 */
import * as Effect from "effect/Effect"
import { dual } from "effect/Function"
import type * as JsonSchema from "effect/JsonSchema"
import * as Queue from "effect/Queue"
import type * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import type * as Drag from "./Drag.ts"
import * as Fit from "./Fit.ts"
import * as Check from "./internal/check.ts"
import * as Json from "./internal/json.ts"
import * as Keys from "./internal/keys.ts"
import * as Network from "./internal/network.ts"
import * as Pipeline from "./internal/pipeline.ts"
import * as Scenes from "./internal/scene.ts"
import { sliced } from "./internal/sliced.ts"
import * as Texts from "./internal/text.ts"
import * as Kernel from "./Kernel.ts"
import * as Layout from "./Layout.ts"
import * as Look from "./Look.ts"
import * as Part from "./Part.ts"
import type * as Patch from "./Patch.ts"
import type * as Problem from "./Problem.ts"
import type * as Scene from "./Scene.ts"
import * as Text from "./Text.ts"

// Types and types live in their own module: a page that never serves types loads no import of Context or Layer for
// them, as an external import Diagram itself made would stay in every bundle that draws.
export { Types, types } from "./internal/served.ts"

export const TypeId = "~effect-diagram/Diagram" as const
export type TypeId = typeof TypeId

/** What a drawing gets: everything explicit, nothing ambient. */
export interface Context {
  /** The look for this type, already merged with the model's `look` and refined per type. */
  readonly look: Look.Look
  /** The room in CSS px, or undefined for natural size. */
  readonly width: number | undefined
  readonly measure: Text.Measure
  /** Settings for this attempt: type defaults, then a form's (unset keys only), the model's, the draw's layer. */
  readonly settings: Layout.Settings
  /** Plain engines only: `draw` has already run any engine that waits and hands its placement on. */
  readonly engines: ReadonlyArray<Layout.Engine>
  /** The last scene of this diagram, so an edit moves only what it must. */
  readonly previous: Scene.Scene | undefined
}

/** A type's drawing: plain code returning a resumable run (`Kernel.done(scene)` when it is quick). */
export interface Drawing<in M> {
  (model: M, context: Context): Kernel.Run<Scene.Scene>
}

/** A lint rule: warnings that never fail a check (an unconnected node, a label too long for any form). */
export interface Lint<in M> {
  (model: M): ReadonlyArray<Problem.Problem>
}

/** What an agent reads before writing a model of this type (d4); `toJsonSchema` supplies the schema. */
export interface Guide {
  readonly use: string
  readonly avoid: string
  readonly example: unknown
}

/**
 * The Schema-free members a drawing needs: what `draw` takes. A type's `draw` module exports one (`drawable`), so a
 * page that draws typed models loads no Schema; its `lint` comes along, so the drawing reports the type's own
 * problems too.
 */
export interface Drawable<M> {
  readonly name: string
  readonly drawing: Drawing<M>
  readonly forms: ReadonlyArray<Fit.Form<M>>
  readonly engines: ReadonlyArray<Layout.Engine>
  readonly lint?: ReadonlyArray<Lint<M>> | undefined
}

/** A type's reading of a table (`Data.csv`): header and rows as text in, a model input out, which the Schema checks. */
export interface Table {
  (header: ReadonlyArray<string>, rows: ReadonlyArray<ReadonlyArray<string>>): unknown
}

/** What `make` attaches to a model Schema. */
export interface Members<M> extends Drawable<M> {
  readonly [TypeId]: TypeId
  readonly catalog: Part.Catalog
  readonly lint: ReadonlyArray<Lint<M>>
  readonly describe: ((model: M) => string) | undefined
  readonly guide: Guide
  readonly table: Table | undefined
  readonly drag: Drag.Override<M> | undefined
}

/** A diagram type: a model Schema plus its members. */
export interface Diagram<M, E = M> extends Schema.Codec<M, E>, Members<M> {}

// oxlint-disable-next-line typescript/no-explicit-any -- declared: M is invariant, so only any spans every type
export type Any = Diagram<any, any>

/** The fields every built-in model has: a title, an accessible description, a look override and layout settings. */
export const fields = {
  title: /*#__PURE__*/ Schema.optionalKey(Schema.String),
  description: /*#__PURE__*/ Schema.optionalKey(Schema.String),
  look: /*#__PURE__*/ Schema.optionalKey(Look.override),
  layout: /*#__PURE__*/ Schema.optionalKey(Layout.Settings)
}

/** What `make` needs besides the Schema. */
export interface Options<M> {
  readonly name: string
  readonly drawing: Drawing<M>
  /** Widest first; the last should be the family's rail. Absent: one form, "as-is". */
  readonly forms?: ReadonlyArray<Fit.Form<M>> | undefined
  /** The engines this type can run, first is the default. Absent for types that place with tracks and scales. */
  readonly engines?: ReadonlyArray<Layout.Engine> | undefined
  readonly lint?: ReadonlyArray<Lint<M>> | undefined
  readonly describe?: ((model: M) => string) | undefined
  readonly guide: { readonly use: string; readonly avoid: string; readonly example: M }
  /** How a table maps onto the model; absent, columns map onto the first collection's fields by header. */
  readonly table?: Table | undefined
  /** The type's own drags over the generated ones (`Drag.generate`); absent, the generated `all`. */
  readonly drag?: Drag.Override<M> | undefined
}

const attach = <S extends Schema.Top>(model: S, options: Options<S["Type"]>) => {
  const members: Members<S["Type"]> = {
    [TypeId]: TypeId,
    name: options.name,
    drawing: options.drawing,
    forms: options.forms ?? [],
    engines: options.engines ?? [],
    catalog: Part.catalog(model),
    lint: options.lint ?? [],
    describe: options.describe,
    guide: options.guide,
    table: options.table,
    drag: options.drag
  }
  const self = model.annotate({})
  // Schemas are functions in Effect 4, so `name` is a read-only own property: define it before the members land.
  Object.defineProperty(self, "name", { value: options.name, enumerable: true, configurable: true, writable: true })
  return Object.assign(self, members)
}

export const make: {
  // oxlint-disable-next-line typescript/no-explicit-any -- declared
  <M>(options: Options<M>): <S extends Schema.Codec<M, any>>(model: S) => S & Members<M>
  // oxlint-disable-next-line typescript/no-explicit-any -- declared
  <S extends Schema.Codec<any, any>>(model: S, options: Options<S["Type"]>): S & Members<S["Type"]>
} = /*#__PURE__*/ dual(2, attach)

export const isDiagram = (u: unknown): u is Any =>
  (typeof u === "object" || typeof u === "function") && u !== null && TypeId in u && u[TypeId] === TypeId

/** Field and reference problems in one round, each with its pointer and fix; past `maxParts` it fails `too-large`. */
export const check = <M, E>(self: Diagram<M, E>) =>
(
  input: unknown,
  options?: { readonly budget?: Partial<Kernel.Limits> | undefined }
): Result.Result<M, Problem.DiagramError> => Check.check(self, input, options?.budget)

/** Every problem in unknown input, warnings included; past `maxParts` it reports `too-large` and checks no further. */
export const problems = <M, E>(self: Diagram<M, E>) =>
(
  input: unknown,
  options?: { readonly budget?: Partial<Kernel.Limits> | undefined }
): ReadonlyArray<Problem.Problem> => {
  const found = Check.problems(self, input, options?.budget)
  const model = found.model
  return model === undefined ? found.problems : [...found.problems, ...self.lint.flatMap((lint) => lint(model))]
}

/**
 * The largest drawable model in unknown input: certain fixes applied (a dangling edge removed, a duplicate id
 * renamed), every problem kept; past `maxParts` it keeps the first `maxParts` parts in document order and reports
 * `too-large`. Agents and editors see the picture and the problems together (d4).
 */
export const salvage =
  <M, E>(self: Diagram<M, E>) =>
  (input: unknown, options?: { readonly budget?: Partial<Kernel.Limits> | undefined }): {
    readonly model: M
    readonly applied: Patch.Patch
    readonly problems: ReadonlyArray<Problem.Problem>
  } => Check.salvage(self, input, options?.budget, self.guide.example)

/** `useCases` as `use cases`. */
const spoken = (name: string): string => name.replace(/(?<=[a-z])(?=[A-Z])/g, " ").toLowerCase()

/** What `describe` says with no hook: the model's own `description`, else words from the catalog and the labels. */
const said = (catalog: Part.Catalog, name: string, model: unknown): string => {
  const doc: Keys.Rec = Keys.isRec(model) ? model : {}
  const { description, title } = doc
  if (typeof description === "string") return description
  const colls = Keys.collsOf(catalog)
  const counts = colls.flatMap(({ key }) => {
    const n = Keys.elementsOf(doc, key).length
    const one = key.replace(/ies$/, "y").replace(/(ss|sh|ch|x)es$/, "$1").replace(/s$/, "")
    return n === 0 ? [] : [`${n} ${spoken(n === 1 ? one : key)}`]
  })
  const lead = catalog.collections.find((c) => c.role === "node") ?? catalog.collections[0]
  const elements = Keys.elementsOf(doc, lead?.key ?? "")
  const keys = Keys.keysOf(elements, colls.find((c) => c.key === lead?.key) ?? { key: "", id: "id" })
  const labels = keys.flatMap((id, i) => {
    const label = Keys.valueAt(elements[i], [lead?.label ?? ""])
    return typeof label === "string" && label !== "" ? [label] : id.startsWith("#") ? [] : [id]
  })
  const words = spoken(name)
  const a = `${/^[aeio]/.test(words) ? "an" : "a"} ${words} diagram`
  const head = typeof title === "string" && title !== "" ? `${title}: ${a}` : `A${a.slice(1)}`
  const all = counts.length < 2 ? counts.join("") : `${counts.slice(0, -1).join(", ")} and ${counts.at(-1)}`
  const more = labels.length > 4 ? ` and ${labels.length - 4} more` : ""
  const named = labels.length === 0 ? "" : `: ${labels.slice(0, 4).join("; ")}${more}`
  return `${head}${counts.length === 0 ? " with no parts" : ` of ${all}`}${named}.`
}

/**
 * Plain-language description (alt text, an agent's summary): the model's own `description`, as each built-in drawing
 * writes it, else the type's hook, else one from the catalog and the labels: the title, each collection's count, and
 * the labels of the first four parts of its first node collection.
 */
export const describe = <M, E>(self: Diagram<M, E>) => (model: M): string =>
  self.describe === undefined || typeof Keys.valueAt(model, ["description"]) === "string"
    ? said(self.catalog, self.name, model)
    : self.describe(model)

/** What a draw takes besides the model. */
export interface DrawOptions {
  /** Default `Look.standard`; the scene records which. */
  readonly look?: Look.Look | undefined
  /** The room in CSS px. Absent: the look's `readingWidth`. A type's `maxWidth` caps a given width. */
  readonly width?: number | undefined
  readonly minText?: number | undefined
  /** A layout layer over the model's settings (a file, props, an agent's rules). */
  readonly layout?: Layout.Settings | undefined
  readonly previous?: Scene.Scene | undefined
}

/**
 * A drawing and everything found on the way: the type's lint, layout and fit problems. Every number in the scene is
 * one SVG draws, within single precision's ±3.4028235e38: a mark holding one past it is left out, and said `omitted`
 * at each part it draws or shows; a named point holding one is dropped; a size past it is the size of the marks kept.
 */
export interface Drawn {
  readonly scene: Scene.Scene
  readonly problems: ReadonlyArray<Problem.Problem>
}

/** Spans without a captured stack: each would cost an Error a draw, and point only into this library. */
const SPAN = { captureStackTrace: false } as const

const measureFor = (look: Look.Look): Effect.Effect<Text.Measure, never, Text.TextMetrics> =>
  Effect.flatMap(Text.TextMetrics, (m) => Effect.orElseSucceed(m.prepare([look.metrics.font]), () => Texts.measure))

/**
 * Draws in the Effect pipeline: stages as spans, layout in slices within `Kernel.Budget`, measuring with
 * `TextMetrics`. Engines beyond the type's own, for settings that name one (a custom engine, ELK), are offered with
 * `Layout.provide`. An engine that waits is run on each graph the drawing asks it to place, and the drawing drawn
 * again with the placements, until it asks for none it lacks.
 */
export const draw =
  <M>(self: Drawable<M>) => (model: M, options?: DrawOptions): Effect.Effect<Drawn, never, Text.TextMetrics> =>
    Effect.gen(function*() {
      const measure = yield* Effect.withSpan(measureFor(options?.look ?? Look.standard), "effect-diagram/measure", SPAN)
      const engines = Object.values((yield* Layout.Engines).engines)
      const budget = yield* Kernel.Budget
      const known: Array<Pipeline.Wanted> = []
      for (let round = 0;; round++) {
        const began = performance.now()
        const p = Pipeline.prepare(self, model, { ...options, engines, measure }, Pipeline.waiting(known))
        const fitted = yield* Effect.withSpan(
          sliced(Pipeline.fit(self, model, p), budget),
          "effect-diagram/layout",
          SPAN
        )
        const unplaced = known.filter((w) => w.placed === undefined)
        // Painting is a slice of its own after a layout that ran past half a slice.
        const finish = Effect.sync(() => Pipeline.finish(self, model, p, fitted))
        const paint = performance.now() - began > budget.sliceMs / 2 ? Effect.andThen(Effect.yieldNow, finish) : finish
        if (unplaced.length === 0 || round === 31) return yield* Effect.withSpan(paint, "effect-diagram/paint", SPAN)
        for (const w of unplaced) {
          w.placed = yield* Effect.withSpan(w.engine.effect(w.graph, w.spacing), "effect-diagram/engine", SPAN)
        }
      }
    }).pipe(
      Effect.catch((e) => Effect.succeed(Pipeline.failed(self.name, options?.width, "too-large", e.max))),
      Effect.catchDefect((e) => Effect.succeed(Pipeline.failed(self.name, options?.width, "omitted", e))),
      Effect.withSpan("effect-diagram/draw", { ...SPAN, attributes: { type: self.name } })
    )

/** Salvages unknown input within `Kernel.Budget`, then draws it; the problems include what salvage did. */
export const drawUnknown =
  <M, E>(self: Diagram<M, E>) =>
  (input: unknown, options?: DrawOptions): Effect.Effect<Drawn, never, Text.TextMetrics> =>
    Effect.gen(function*() {
      const budget = yield* Kernel.Budget
      const { model, problems } = yield* Effect.withSpan(
        Effect.sync(() => salvage(self)(input, { budget })),
        "effect-diagram/check"
      )
      const drawn = yield* draw(self)(model, options)
      return { ...drawn, problems: [...problems, ...drawn.problems] }
    })

const readJson = /*#__PURE__*/ Schema.decodeUnknownResult(/*#__PURE__*/ Schema.fromJsonString(Schema.Unknown))

/** A model's `look`, which its type's Schema checked as an override. */
const isOverride = (u: unknown): u is Look.Override => Keys.isRec(u)

/**
 * One model's drawing as a stream: after each slice that leaves an attempt's run a better scene than the last
 * (`Kernel.Run`'s `peek`), that scene, painted and `provisional`; then the drawing. `found` goes ahead of the
 * problems of each.
 */
const drawings = <M>(
  self: Drawable<M>,
  model: M,
  options: DrawOptions | undefined,
  found: ReadonlyArray<Problem.Problem>
): Stream.Stream<Drawn, never, Text.TextMetrics> =>
  Stream.callback<Drawn, never, Text.TextMetrics>((queue) => {
    const theirs = Keys.isRec(model) ? model["look"] : undefined
    const look = Look.merge(options?.look ?? Look.standard, isOverride(theirs) ? theirs : undefined)
    let last: Scene.Scene | undefined
    const watch = (run: Kernel.Run<Scene.Scene>): Kernel.Run<Scene.Scene> => ({
      get units() {
        return run.units
      },
      step: (budget) => {
        const out = run.step(budget)
        const seen = out === undefined ? run.peek?.() : undefined
        if (seen !== undefined && seen !== last) {
          Queue.offerUnsafe(queue, {
            scene: { ...Scenes.repaint(last = seen, look), provisional: true },
            problems: found
          })
        }
        return out
      },
      peek: () => run.peek?.()
    })
    const { drawing, engines, forms, lint, name } = self
    const watched: Drawable<M> = { name, forms, engines, lint, drawing: (m, context) => watch(drawing(m, context)) }
    return Effect.map(draw(watched)(model, options), (drawn) => {
      Queue.offerUnsafe(queue, { ...drawn, problems: [...found, ...drawn.problems] })
      Queue.endUnsafe(queue)
    })
  })

/**
 * One drawing per model of a stream. A new model cancels a stale layout within one slice, and that model is not drawn;
 * in between, after each slice that leaves the drawing's run a better scene than the last (`Kernel.Run`'s `peek`),
 * that scene, `provisional`. The built-in drawings do not peek yet, so each gives its drawing alone.
 */
export const scenes =
  <M, E>(self: Diagram<M, E>) =>
  <R, Err>(models: Stream.Stream<M, Err, R>, options?: DrawOptions): Stream.Stream<Drawn, Err, R | Text.TextMetrics> =>
    Stream.switchMap(models, (model) => drawings(self, model, options, []))

/** One drawing per width of a resizing box, re-formed rather than shrunk. */
export const atWidths = <M, E>(self: Diagram<M, E>) =>
<R, Err>(
  model: M,
  widths: Stream.Stream<number, Err, R>,
  options?: DrawOptions
): Stream.Stream<Drawn, Err, R | Text.TextMetrics> =>
  Stream.mapEffect(widths, (width) => draw(self)(model, { ...options, width }))

/**
 * Draws the complete parts of JSON text as it streams in (an LLM writing a model): after each chunk that completes a
 * part, the text so far from its first `{`, a part half written left for a later chunk and the open lists and objects
 * closed, salvaged and drawn as `scenes` draws a model. While any of the text lies outside what is drawn, a `syntax`
 * warning says how much is; text that does not read leaves the drawing where it last read, with a `syntax` error.
 */
export const prefixes = <M, E>(self: Diagram<M, E>) =>
<R, Err>(
  text: Stream.Stream<string, Err, R>,
  options?: DrawOptions
): Stream.Stream<Drawn, Err, R | Text.TextMetrics> =>
  text.pipe(
    Stream.mapAccum(() => Json.reader(readJson), (read, chunk: string) => [read, read(chunk)] as const),
    Stream.switchMap(({ problems, value }) =>
      Stream.unwrap(Effect.map(Kernel.Budget, (budget) => {
        const salvaged = salvage(self)(value, { budget })
        return drawings(self, salvaged.model, options, [...problems, ...salvaged.problems])
      }))
    )
  )

/** One drawing per form range in `[min, max]`, for `Svg.responsive` (boundaries found by bisection). */
export const responsive = <M, E>(self: Diagram<M, E>) =>
(
  model: M,
  options: DrawOptions & { readonly min: number; readonly max: number }
): Effect.Effect<ReadonlyArray<{ readonly from: number; readonly drawn: Drawn }>, never, Text.TextMetrics> =>
  Effect.gen(function*() {
    const { max, min, ...rest } = options
    const measure = yield* measureFor(rest.look ?? Look.standard)
    const p = Pipeline.prepare(self, model, {
      ...rest,
      measure,
      engines: Object.values((yield* Layout.Engines).engines)
    })
    const cuts = Fit.boundaries(p.draw, self.forms, model, p.authored, { min, max })
    const at = ({ from }: { readonly from: number }) =>
      Effect.map(draw(self)(model, { ...rest, width: from }), (drawn) => ({ from, drawn }))
    return yield* Effect.forEach(cuts, at, { concurrency: 1 })
  })

/** The JSON Schema an LLM writes models against (draft 2020-12), from the model Schema and its annotations. */
export const toJsonSchema = <M, E>(self: Diagram<M, E>): JsonSchema.Document<"draft-2020-12"> =>
  Schema.toJsonSchemaDocument(self)

/**
 * Draws any model from its catalog alone: node parts as boxes, edge parts as lines, parents as nesting. It is the
 * drawing for a type with none of its own, `Diagram.make(Model, { name, drawing: Diagram.network(Part.catalog(Model)),
 * guide })`: a part of an edge collection with both ends is a line between the parts they name, every other part a box
 * with its label, and a part whose `parent` ref names another sits inside it, framed with a caption. Each layout rule
 * comes back `unhonored`; a line whose end names no part, and a parent that names none, are `omitted`. Its scene says
 * what `describe` says of a type named `network`.
 */
export const network = (catalog: Part.Catalog): Drawing<unknown> => (model, context) =>
  Network.draw(catalog, model, context, said(catalog, "network", model))
