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
import type * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import type * as Drag from "./Drag.ts"
import * as Fit from "./Fit.ts"
import * as Check from "./internal/model/check.ts"
import * as Keys from "./internal/model/keys.ts"
import { cuts } from "./internal/run/cuts.ts"
import * as Network from "./internal/run/network.ts"
import * as Pipeline from "./internal/run/pipeline.ts"
import * as Run from "./internal/run/run.ts"
import { sliced } from "./internal/run/sliced.ts"
import * as Texts from "./internal/scene/text.ts"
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
export { Types, types } from "./internal/run/served.ts"
// The streaming forms too: a page that never streams loads no import of Queue for them.
export { prefixes, scenes } from "./internal/run/streams.ts"

export const TypeId = "~effect-diagram/Diagram" as const
export type TypeId = typeof TypeId

/** What a drawing gets: everything explicit, nothing ambient. */
export interface Context {
  /** The look for this type, already merged with the model's `look` and refined per type. */
  readonly look: Look.Look
  /**
   * The look's rules resolved for this model, over the type's own styles (`Drawable.styles`): read what you measure
   * or place from it (`Look.Shaping`, and `hidden`); the draw paints fill, stroke, width, dash, opacity and text
   * colour on every mark by its part and role, but the fields the type `draws` itself.
   */
  readonly style: Look.Styles
  /** The room in CSS px, or undefined for natural size. */
  readonly width: number | undefined
  readonly measure: Text.Measure
  /** Settings for this attempt: type defaults, then a form's (unset keys only), the model's, the draw's layer. */
  readonly settings: Layout.Settings
  /** Plain engines only: `draw` has already run any engine that waits and hands its placement on. */
  readonly engines: ReadonlyArray<Layout.Engine>
  /**
   * The last scene of this diagram, so an edit moves only what it must: given only to the attempt that drew it (its
   * form, as tight and as turned), else undefined.
   */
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
export interface Guide<out M = unknown> {
  readonly use: string
  readonly avoid: string
  readonly example: M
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
  readonly describe?: ((model: M) => string) | undefined
  /**
   * How a page with no Schema keys its parts, for look rules to find a mark's: absent, as `Part.collection` does by
   * default, each list in the model by `id`, else `from->to`, else index. A diagram keys them by its catalog.
   */
  readonly collections?: ReadonlyArray<Part.Keying> | undefined
  /**
   * The rule fields its drawing honours itself from `Context.style` besides `hidden`: what it measures or places
   * (`Look.Shaping`; a rule setting another is `unhonored`) and paint it derives (a wash of a rule's fill), which the
   * draw leaves as drawn. A function gives them for the fitted scene when forms differ.
   */
  readonly draws?:
    | ReadonlyArray<keyof Look.Style>
    | ((scene: Scene.Scene) => ReadonlyArray<keyof Look.Style>)
    | undefined
  /** The model as look rules see it, with fields its drawing derives for them to test (a mind map's `depth`). */
  readonly derive?: ((model: M) => M) | undefined
  /**
   * The type's own style for some parts, by key (a fork's filled bar, a C4 person's tone), under the look's rules:
   * `Context.style` gives it merged with them, and the draw paints it as it paints them.
   */
  readonly styles?: ((model: M) => Iterable<readonly [part: string, style: Look.Style]>) | undefined
}

/** A type's reading of a table (`Data.csv`): header and rows as text in, a model input out, which the Schema checks. */
export interface Table {
  (header: ReadonlyArray<string>, rows: ReadonlyArray<ReadonlyArray<string>>): unknown
}

/** What `make` attaches to a model Schema. */
export interface Members<M> extends Drawable<M> {
  readonly [TypeId]: TypeId
  readonly catalog: Part.Catalog
  /** How its parts are keyed, from the catalog: each collection's id field and an edge's two ends. */
  readonly collections: ReadonlyArray<Part.Keying & { readonly id: string }>
  readonly lint: ReadonlyArray<Lint<M>>
  readonly describe: ((model: M) => string) | undefined
  readonly guide: Guide<M>
  readonly table: Table | undefined
  readonly drag: Drag.Override<M> | undefined
  /** The type's own problem codes, empty when none: each problem it raises has one of them or a built-in one. */
  readonly codes: ReadonlyArray<Problem.TypeCodeInfo>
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
  readonly guide: Guide<M>
  /** How a table maps onto the model; absent, columns map onto the first collection's fields by header. */
  readonly table?: Table | undefined
  /** The type's own drags over the generated ones (`Drag.generate`); absent, the generated `all`. */
  readonly drag?: Drag.Override<M> | undefined
  /** The codes of the problems the type raises beyond the built-in ones, namespaced by its name: `sankey/cycle`. */
  readonly codes?: ReadonlyArray<Problem.TypeCodeInfo> | undefined
  /** The rule fields its drawing honours itself (`Drawable.draws`). */
  readonly draws?:
    | ReadonlyArray<keyof Look.Style>
    | ((scene: Scene.Scene) => ReadonlyArray<keyof Look.Style>)
    | undefined
  /** The model as look rules see it, with fields its drawing derives for them to test (`Drawable.derive`). */
  readonly derive?: ((model: M) => M) | undefined
  /** The type's own style for some parts, under the look's rules (`Drawable.styles`). */
  readonly styles?: ((model: M) => Iterable<readonly [part: string, style: Look.Style]>) | undefined
}

export const make: {
  // oxlint-disable-next-line typescript/no-explicit-any -- Codec's encoded type E is invariant; accepts any sync Codec<M, E>
  <M>(options: Options<M>): <S extends Schema.Codec<M, any>>(model: S) => S & Members<M>
  // oxlint-disable-next-line typescript/no-explicit-any -- Codec's M and E are invariant; constrains RD = RE = never
  <S extends Schema.Codec<any, any>>(model: S, options: Options<S["Type"]>): S & Members<S["Type"]>
} = /*#__PURE__*/ dual(2, <S extends Schema.Top>(model: S, options: Options<S["Type"]>) => {
  const self = model.annotate({})
  // Schemas are functions in Effect 4, so `name` is a read-only own property: define it before the members land.
  Object.defineProperty(self, "name", { value: options.name, enumerable: true, configurable: true, writable: true })
  const base = { describe: undefined, table: undefined, drag: undefined, ...options, [TypeId]: TypeId }
  const catalog = Part.catalog(model)
  return Object.assign(self, base, {
    catalog,
    collections: Keys.collsOf(catalog),
    forms: options.forms ?? [],
    engines: options.engines ?? [],
    lint: options.lint ?? [],
    codes: options.codes ?? []
  })
})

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
  const { model, problems: found } = Check.problems(self, input, options?.budget)
  return model === undefined ? found : [...found, ...self.lint.flatMap((lint) => lint(model))]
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
const said = (catalog: Part.Catalog, colls: ReadonlyArray<Keys.Coll>, name: string, model: unknown): string => {
  const doc: Keys.Rec = Keys.isRec(model) ? model : {}
  if (typeof doc["description"] === "string") return doc["description"]
  const counts = colls.flatMap(({ key }) => {
    const n = Keys.elementsOf(doc, key).length
    const one = key.replace(/ies$/, "y").replace(/(ss|sh|ch|x)es$/, "$1").replace(/s$/, "")
    return n === 0 ? [] : [Keys.counted(n, spoken(one), spoken(key))]
  })
  const lead = catalog.collections.find((c) => c.role === "node") ?? catalog.collections[0]
  const elements = lead ? Keys.elementsOf(doc, lead.key) : []
  const keys = lead ? Keys.keysOf(elements, colls.find((c) => c.key === lead.key) ?? lead) : []
  const labels = keys.flatMap((id, i) => {
    const label = lead?.label ? Keys.valueAt(elements[i], [lead.label]) : undefined
    return typeof label === "string" && label !== "" ? [label] : id.startsWith("#") ? [] : [id]
  })
  const words = spoken(name)
  const a = `${/^[aeio]/.test(words) ? "an" : "a"} ${words} diagram`
  const title = doc["title"]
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
    ? said(self.catalog, self.collections, self.name, model)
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
  /** The last scene of this diagram: the graph engines start from it, so an edit moves only what it must. */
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
 * again with the placements, until it asks for none it lacks. The budget's `maxParts` is the cap the doors that take
 * unknown input check (`check`, `salvage`, `drawUnknown`), not this one: a model handed here is drawn whatever its
 * parts, its layout within `maxUnits`, past which it draws nothing and says `too-large`.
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
        if (unplaced.length === 0 || round === 31) {
          // Painting is a slice of its own after a layout that ran past half a slice.
          const finish = Effect.sync(() => Pipeline.finish(self, model, p, fitted))
          const paint = performance.now() - began > budget.sliceMs / 2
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

/** One drawing per width of a resizing box, re-formed rather than shrunk. */
export const atWidths = <M, E>(self: Diagram<M, E>) =>
<R, Err>(
  model: M,
  widths: Stream.Stream<number, Err, R>,
  options?: DrawOptions
): Stream.Stream<Drawn, Err, R | Text.TextMetrics> =>
  Stream.mapEffect(widths, (width) => draw(self)(model, { ...options, width }))

/**
 * One drawing per form range in `[min, max]`, for `Svg.responsive` (boundaries found by bisection). A range's drawing
 * is the scene the bisection fitted at its first width, painted, where `draw` there would fit the same way: with no
 * last scene, no engine that waits, the 12 px floor, no type's cap below the width and the default units; else it
 * is drawn again.
 */
export const responsive = <M, E>(self: Diagram<M, E>) =>
(
  model: M,
  options: DrawOptions & { readonly min: number; readonly max: number }
): Effect.Effect<ReadonlyArray<{ readonly from: number; readonly drawn: Drawn }>, never, Text.TextMetrics> =>
  Effect.gen(function*() {
    const { max, min, ...rest } = options
    const measure = yield* measureFor(rest.look ?? Look.standard)
    const engines = Object.values((yield* Layout.Engines).engines)
    const p = Pipeline.prepare(self, model, { ...rest, measure, engines })
    const [units, fitted] = [Run.limits().maxUnits, new Map<number, Scene.Scene | undefined>()]
    const same = p.previous === undefined && engines.every((e) => "run" in e) && Math.max(11, p.minText) === 12 &&
      Run.limits(yield* Kernel.Budget).maxUnits >= units
    const formAt = (w: number) =>
      fitted.set(w, Fit.run(p.draw, self.forms, model, p.authored, { width: w, context: p.context }).step(units))
        .get(w)?.fit.form ?? ""
    return yield* Effect.forEach(cuts(formAt, { min, max }), ({ from }) => {
      const scene = same && from <= (p.look.metrics.maxWidth[self.name] ?? Infinity) ? fitted.get(from) : undefined
      const drawn = scene === undefined ? draw(self)(model, { ...rest, width: from }) : Effect.catchDefect(
        Effect.sync(() => Pipeline.finish(self, model, p, scene)),
        (e) => Effect.succeed(Pipeline.failed(self.name, from, "omitted", e))
      )
      return Effect.map(drawn, (drawn) => ({ from, drawn }))
    }, { concurrency: 1 })
  })

/** The JSON Schema an LLM writes models against (draft 2020-12), from the model Schema and its annotations. */
export const toJsonSchema = <M, E>(self: Diagram<M, E>): JsonSchema.Document<"draft-2020-12"> =>
  Schema.toJsonSchemaDocument(self)

/**
 * Draws any model from its catalog alone: node parts as boxes, edge parts as lines, parents as nesting. It is the
 * drawing for a type with none of its own, `Diagram.make(Model, { name, drawing: Diagram.network(Part.catalog(Model)),
 * guide })`: a part of an edge collection with both ends is a line between the parts they name, every other part a box
 * with its label, and a part whose `parent` ref names another sits inside it, framed with a caption. The graph kit
 * draws it, as it draws flowcharts: the type's engines and the author's layout rules, the look's cards, heads and
 * halos. A line whose end names no part, and a parent that names none, are `omitted`. Its scene says what `describe`
 * says of a type named `network`.
 */
export const network = (catalog: Part.Catalog): Drawing<unknown> => {
  const colls = Keys.collsOf(catalog)
  return (model, context) => Network.draw(catalog, model, context, said(catalog, colls, "network", model))
}
