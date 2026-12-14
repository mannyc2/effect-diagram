/**
 * A diagram type is an immutable struct: its model Schema (`schema`, never changed) beside what `Diagram.make` builds
 * from it: the type's name, drawing, forms, engines, catalog and guide, and the typed ways into its models (`part`,
 * `at`, `select`, `differ`). Every Schema API takes `schema` as it is: decode, encode, `is`, JSON Schema, Standard
 * Schema, optics, nesting in another Schema. A diagram is no Schema itself, so no Schema combinator is handed one by
 * mistake, and no copy of one loses what was attached to it. A diagram pipes (`Flowchart.pipe(Diagram.draw(model))`)
 * and inspects as its name.
 *
 * Drawing is total: a reference that resolves to nothing is skipped and reported, never thrown, so drafts,
 * salvaged input and streamed prefixes all draw (the `drawTotal` law holds every type to it). There is no branded
 * "checked" model type.
 *
 * One pipeline, run by Effect: `draw` runs the stages as spans (measure, layout, fit, paint), drives layout in slices,
 * measures with `TextMetrics` and runs engines that wait. It takes a `Drawable`, the Schema-free members a type's
 * `draw` module exports, so a page that draws typed models never loads Schema. Past the budget a draw fails with a
 * typed `DrawError`; a drawing that throws is a defect, and `drawTotal` and `drawUnknown` turn either into a scene
 * that says so. The library is for programs that run Effect (U-effect-only), so there is no door without a runtime;
 * Effect is used where it adds something (U-effect-value): the stages' inner loops stay plain, and so do the pure
 * functions (`check`, `problems`, `salvage`). Every operation takes the diagram first or last
 * (`Diagram.check(Flowchart, input)` or `Flowchart.pipe(Diagram.check(input))`).
 *
 * A diagram compiles through the public `Visual` API too: `toVisual` is its drawing as a visual, which
 * `Visual.compile` turns into the scene `draw` draws. `dragTargetV1` is the v1 bridge from a type's catalog to a v1 drag,
 * set aside until the new drag's is built.
 *
 * @since 1.0.0
 */
import * as Data from "@effect-diagram/doc/Data"
import * as Kernel from "@effect-diagram/doc/Kernel"
import * as Part from "@effect-diagram/doc/Part"
import * as Patch from "@effect-diagram/doc/Patch"
import type * as Problem from "@effect-diagram/doc/Problem"
import type * as DragV1 from "@effect-diagram/drag/DragV1"
import * as Layout from "@effect-diagram/layout/Layout"
import * as Mix from "@effect-diagram/motion/Mix"
import type * as Script from "@effect-diagram/motion/Script"
import * as Look from "@effect-diagram/scene/Look"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Visual from "@effect-diagram/scene/Visual"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import type * as Differ from "effect/Differ"
import * as Effect from "effect/Effect"
import { dual } from "effect/Function"
import * as Inspectable from "effect/Inspectable"
import type * as JsonSchema from "effect/JsonSchema"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import { pipeArguments } from "effect/Pipeable"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import * as Fit from "./Fit.ts"
import { counted } from "./internal/kits/describe.ts"
import { fromMotion, mannerOf, type Motion, moveOf, type Moving, thesis } from "./internal/run/actor.ts"
import { cuts } from "./internal/run/cuts.ts"
import {
  type Any,
  type Diagram,
  type Drawable,
  type DrawEnv,
  type Drawing,
  type Drawn,
  type DrawOptions,
  type Guide,
  type Lint,
  type Members,
  type SelectOptions,
  TypeId
} from "./internal/run/diagramTypes.ts"
import { measureFor, totalWith } from "./internal/run/draw.ts"
import * as Network from "./internal/run/network.ts"
import * as Parts from "./internal/run/parts.ts"
import * as Pipeline from "./internal/run/pipeline.ts"

export { thesis } from "./internal/run/actor.ts"
export type { Motion, Moving } from "./internal/run/actor.ts"
export { TypeId } from "./internal/run/diagramTypes.ts"
export type {
  Any,
  Diagram,
  Drawable,
  DrawEnv,
  Drawing,
  Drawn,
  DrawOptions,
  Guide,
  Lint,
  Members,
  SelectOptions
} from "./internal/run/diagramTypes.ts"
export { draw, DrawError, drawTotal, isDrawable } from "./internal/run/draw.ts"

// Types and register live in their own module: a page that never serves types loads no import of Context or Layer
// for them, as an external import Diagram itself made would stay in every bundle that draws.
export { isCodec, register, typeOf, Types, types } from "./internal/run/served.ts"
export type { AnyCodec, Served } from "./internal/run/served.ts"
// The streaming forms too: a page that never streams loads no import of Queue for them.
export { prefixes, scenes } from "./internal/run/streams.ts"

/** The fields every built-in model has: a title, an accessible description, a look override and layout settings. */
export const fields = {
  title: /*#__PURE__*/ Schema.optionalKey(Schema.String),
  description: /*#__PURE__*/ Schema.optionalKey(Schema.String),
  look: /*#__PURE__*/ Schema.optionalKey(Look.OverrideSchema),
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
  readonly table?: Data.Table | undefined
  /**
   * The type's own v1 drags over the generated ones (`DragV1.generate`); absent, the generated `all`. The v1 drag API,
   * set aside so `drag` can take the new `Override`: deleted before M2 closes (specs/FINISH.md), once its callers move.
   */
  readonly dragV1?: DragV1.Override<M> | undefined
  /** The codes of the problems the type raises beyond the built-in ones, namespaced by its name: `sankey/cycle`. */
  readonly codes?: ReadonlyArray<Problem.TypeCodeInfo> | undefined
  /** The rule fields its drawing honours itself (`Drawable.draws`). */
  readonly draws?: Drawable<M>["draws"]
  /** The model as look rules see it, with fields its drawing derives for them to test (`Drawable.derive`). */
  readonly derive?: ((model: M) => M) | undefined
  /** The type's own style for some parts, under the look's rules (`Drawable.styles`). */
  readonly styles?: Drawable<M>["styles"]
}

const isTest = /*#__PURE__*/ Schema.is(Part.Test)
const isJson = /*#__PURE__*/ Schema.is(Schema.Json)

/** A typed `select`'s options as the plain `Part.Select` they stand for: a value to equal is an `is` test. */
const selectOf = (type: string, collection: string, options: SelectOptions<unknown> | undefined): Part.Select => {
  const given: Readonly<Record<string, unknown>> = options?.where ?? {}
  const where = Record.fromEntries(Array.flatMap(Record.toEntries(given), ([field, value]) =>
    isTest(value)
      ? [[field, value] as const]
      : isJson(value)
      ? [[field, { is: value }] as const]
      : []))
  return {
    type,
    collection,
    ...(options?.ids === undefined ? {} : { ids: options.ids }),
    ...(options?.class === undefined ? {} : { class: options.class }),
    ...(options?.role === undefined ? {} : { role: options.role }),
    ...(options?.where === undefined ? {} : { where })
  }
}

/** The struct `make` builds: own fields only, so a copy or a spread keeps every member. */
class DiagramImpl<M, E> extends Inspectable.Class implements Diagram<M, E> {
  readonly [TypeId]: TypeId = TypeId
  readonly schema: Schema.Codec<M, E>
  readonly name: string
  readonly drawing: Drawing<M>
  readonly forms: ReadonlyArray<Fit.Form<M>>
  readonly engines: ReadonlyArray<Layout.Engine>
  readonly lint: ReadonlyArray<Lint<M>>
  readonly describe: ((model: M) => string) | undefined
  readonly guide: Guide<M>
  readonly table: Option.Option<Data.Table>
  readonly dragV1: Option.Option<DragV1.Override<M>>
  readonly codes: ReadonlyArray<Problem.TypeCodeInfo>
  readonly catalog: Part.Catalog
  readonly collections: ReadonlyArray<Part.Keying & { readonly id: string }>
  readonly draws: Drawable<M>["draws"]
  readonly derive: Drawable<M>["derive"]
  readonly styles: Drawable<M>["styles"]
  readonly differ: Differ.Differ<M, Patch.Patch>
  constructor(schema: Schema.Codec<M, E>, members: Members<M>) {
    super()
    this.schema = schema
    this.name = members.name
    this.drawing = members.drawing
    this.forms = members.forms
    this.engines = members.engines
    this.lint = members.lint
    this.describe = members.describe
    this.guide = members.guide
    this.table = members.table
    this.dragV1 = members.dragV1
    this.codes = members.codes
    this.catalog = members.catalog
    this.collections = members.collections
    this.draws = members.draws
    this.derive = members.derive
    this.styles = members.styles
    this.differ = Patch.differ(this)
  }
  readonly part = <K extends Part.Collections<M>>(collection: K, id: string): Part.Ref => ({ collection, id })
  readonly at = <K extends Part.Collections<M>>(collection: K, id: string) => Part.at(this, collection, id)
  readonly select = <K extends Part.Collections<M>>(
    collection: K,
    options?: SelectOptions<Part.ElementOf<M, K>>
  ): Part.Select => selectOf(this.name, collection, options)
  pipe() {
    // oxlint-disable-next-line prefer-rest-params -- Effect's pipeArguments reads the arguments object
    return pipeArguments(this, arguments)
  }
  toJSON(): unknown {
    return { _id: "Diagram", name: this.name }
  }
}

/** A frozen diagram of these members, with any field a builder adds (`moving`'s `motion`). */
const build = <M, E, X extends object = object>(schema: Schema.Codec<M, E>, members: Members<M>, extra?: X) =>
  Object.freeze(Object.assign(new DiagramImpl(schema, members), extra))

/**
 * A diagram type from its model Schema and its members: the Schema kept as it is (`schema`), the catalog read off it.
 * The Schema first or last: `Diagram.make(Model, options)` or `Model.pipe(Diagram.make(options))`.
 */
export const make: {
  <M>(options: Options<M>): <E>(schema: Schema.Codec<M, E>) => Diagram<M, E>
  <M, E>(schema: Schema.Codec<M, E>, options: Options<NoInfer<M>>): Diagram<M, E>
} = /*#__PURE__*/ dual(2, <M, E>(schema: Schema.Codec<M, E>, options: Options<M>): Diagram<M, E> => {
  const catalog = Part.catalog(schema)
  return build(schema, {
    name: options.name,
    drawing: options.drawing,
    forms: options.forms ?? [],
    engines: options.engines ?? [],
    lint: options.lint ?? [],
    describe: options.describe,
    guide: options.guide,
    table: Option.fromUndefinedOr(options.table),
    dragV1: Option.fromUndefinedOr(options.dragV1),
    codes: options.codes ?? [],
    catalog,
    collections: Part.keyings(catalog),
    draws: options.draws,
    derive: options.derive,
    styles: options.styles
  })
})

/** Whether a value is a diagram type: it carries the type brand (`TypeId`). Total: any value may be asked. */
export const isDiagram = (u: unknown): u is Any => Predicate.hasProperty(u, TypeId) && u[TypeId] === TypeId

const first = (args: IArguments | ReadonlyArray<unknown>) => isDiagram(args[0])

/**
 * The type moving on a clock by `motion`, as its `drag` says how it moves under a pointer: a new diagram with the
 * motion attached, which `Diagram.actor` makes an actor of, its facts and services typed from the motion. The type
 * itself is left as it was.
 * @stability unstable
 */
export const moving: {
  <M, F, R>(motion: Motion<M, F, R>): <E>(self: Diagram<M, E>) => Diagram<M, E> & Moving<M, F, R>
  <M, E, F, R>(self: Diagram<M, E>, motion: Motion<NoInfer<M>, F, R>): Diagram<M, E> & Moving<M, F, R>
} = /*#__PURE__*/ dual(
  2,
  <M, E, F, R>(self: Diagram<M, E>, motion: Motion<M, F, R>): Diagram<M, E> & Moving<M, F, R> =>
    build(self.schema, self, { motion })
)

const checkWith = <M, E>(
  self: Diagram<M, E>,
  input: unknown,
  options?: { readonly budget?: Partial<Kernel.Limits> | undefined }
): Result.Result<M, Problem.DiagramError> => Data.check(self.schema, input, options)

/** Field and reference problems in one round, each with its pointer and fix; past `maxParts` it fails `too-large`. */
export const check: {
  (
    input: unknown,
    options?: { readonly budget?: Partial<Kernel.Limits> | undefined }
  ): <M, E>(self: Diagram<M, E>) => Result.Result<M, Problem.DiagramError>
  <M, E>(
    self: Diagram<M, E>,
    input: unknown,
    options?: { readonly budget?: Partial<Kernel.Limits> | undefined }
  ): Result.Result<M, Problem.DiagramError>
} = /*#__PURE__*/ dual(first, checkWith)

const problemsWith = <M, E>(
  self: Diagram<M, E>,
  input: unknown,
  options?: { readonly budget?: Partial<Kernel.Limits> | undefined }
): ReadonlyArray<Problem.Problem> => {
  const { model, problems: found } = Data.problems(self.schema, input, options)
  return model === undefined ? found : [...found, ...Array.flatMap(self.lint, (lint) => lint(model))]
}

/** Every problem in unknown input, warnings included; past `maxParts` it reports `too-large` and checks no further. */
export const problems: {
  (
    input: unknown,
    options?: { readonly budget?: Partial<Kernel.Limits> | undefined }
  ): <M, E>(self: Diagram<M, E>) => ReadonlyArray<Problem.Problem>
  <M, E>(
    self: Diagram<M, E>,
    input: unknown,
    options?: { readonly budget?: Partial<Kernel.Limits> | undefined }
  ): ReadonlyArray<Problem.Problem>
} = /*#__PURE__*/ dual(first, problemsWith)

const salvageWith = <M, E>(
  self: Diagram<M, E>,
  input: unknown,
  options?: { readonly budget?: Partial<Kernel.Limits> | undefined }
): {
  readonly model: M
  readonly applied: Patch.Patch
  readonly problems: ReadonlyArray<Problem.Problem>
} => Data.salvage(self.schema, input, self.guide.example, options)

/**
 * The largest drawable model in unknown input: certain fixes applied (a dangling edge removed, a duplicate id
 * renamed), every problem kept; past `maxParts` it keeps the first `maxParts` parts in document order and reports
 * `too-large`. Agents and editors see the picture and the problems together (d4).
 */
export const salvage: {
  (
    input: unknown,
    options?: { readonly budget?: Partial<Kernel.Limits> | undefined }
  ): <M, E>(self: Diagram<M, E>) => {
    readonly model: M
    readonly applied: Patch.Patch
    readonly problems: ReadonlyArray<Problem.Problem>
  }
  <M, E>(
    self: Diagram<M, E>,
    input: unknown,
    options?: { readonly budget?: Partial<Kernel.Limits> | undefined }
  ): {
    readonly model: M
    readonly applied: Patch.Patch
    readonly problems: ReadonlyArray<Problem.Problem>
  }
} = /*#__PURE__*/ dual(first, salvageWith)

/** `useCases` as `use cases`. */
const spoken = (name: string): string => String.toLowerCase(String.replace(name, /(?<=[a-z])(?=[A-Z])/g, " "))

/** What `describe` says with no hook: the model's own `description`, else words from the catalog and the labels. */
const said = (catalog: Part.Catalog, colls: ReadonlyArray<Part.Keying>, name: string, model: unknown): string => {
  const doc: Readonly<Record<string, unknown>> = Predicate.isObject(model) ? model : {}
  if (typeof doc["description"] === "string") return doc["description"]
  const counts = Array.flatMap(colls, ({ key }) => {
    const n = Part.elementsOf(doc, key).length
    const one = String.replace(String.replace(String.replace(key, /ies$/, "y"), /(ss|sh|ch|x)es$/, "$1"), /s$/, "")
    return n === 0 ? [] : [counted(n, spoken(one), spoken(key))]
  })
  const lead = Option.orElse(
    Array.findFirst(catalog.collections, (c) => c.role === "node"),
    () => Array.head(catalog.collections)
  )
  const labels = Option.match(lead, {
    onNone: (): ReadonlyArray<string> => [],
    onSome: (c) => {
      const elements = Part.elementsOf(doc, c.key)
      const keying = Option.getOrElse(Array.findFirst(colls, (k) => k.key === c.key), () => c)
      return Array.flatMap(Part.keysOf(elements, keying), (id, i) => {
        const label = c.label ? Part.valueAt(elements[i], [c.label]) : undefined
        return typeof label === "string" && label !== "" ? [label] : String.startsWith(id, "#") ? [] : [id]
      })
    }
  })
  const words = spoken(name)
  const a = `${/^[aeio]/.test(words) ? "an" : "a"} ${words} diagram`
  const title = doc["title"]
  const head = typeof title === "string" && title !== "" ? `${title}: ${a}` : `A${String.slice(a, 1)}`
  const all = counts.length < 2
    ? Array.join(counts, "")
    : `${Array.join(counts.slice(0, -1), ", ")} and ${counts.at(-1)}`
  const more = labels.length > 4 ? ` and ${labels.length - 4} more` : ""
  const named = labels.length === 0 ? "" : `: ${Array.join(labels.slice(0, 4), "; ")}${more}`
  return `${head}${counts.length === 0 ? " with no parts" : ` of ${all}`}${named}.`
}

const describeWith = <M, E>(self: Diagram<M, E>, model: M): string =>
  self.describe === undefined || typeof Part.valueAt(model, ["description"]) === "string"
    ? said(self.catalog, self.collections, self.name, model)
    : self.describe(model)

/**
 * Plain-language description (alt text, an agent's summary): the model's own `description`, as each built-in drawing
 * writes it, else the type's hook, else one from the catalog and the labels: the title, each collection's count, and
 * the labels of the first four parts of its first node collection.
 */
export const describe: {
  <M>(model: M): <E>(self: Diagram<M, E>) => string
  <M, E>(self: Diagram<M, E>, model: M): string
} = /*#__PURE__*/ dual(2, describeWith)

const drawUnknownWith = <M, E>(
  self: Diagram<M, E>,
  input: unknown,
  options?: DrawOptions
): Effect.Effect<Drawn<M>, never, Text.TextMetrics> =>
  Effect.gen(function*() {
    const budget = yield* Kernel.Budget
    const { model, problems } = yield* Effect.withSpan(
      Effect.sync(() => salvageWith(self, input, { budget })),
      "effect-diagram/check"
    )
    const drawn = yield* totalWith(self, model, options)
    return { ...drawn, problems: [...problems, ...drawn.problems] }
  })

/** Salvages unknown input within `Kernel.Budget`, then draws it; the problems include what salvage did. */
export const drawUnknown: {
  (
    input: unknown,
    options?: DrawOptions
  ): <M, E>(self: Diagram<M, E>) => Effect.Effect<Drawn<M>, never, Text.TextMetrics>
  <M, E>(self: Diagram<M, E>, input: unknown, options?: DrawOptions): Effect.Effect<Drawn<M>, never, Text.TextMetrics>
} = /*#__PURE__*/ dual(first, drawUnknownWith)

/** Weighted states, heaviest first; equal weights keep their order. */
const HEAVIEST_FIRST: Order.Order<readonly [unknown, number]> = /*#__PURE__*/ Order.mapInput(
  /*#__PURE__*/ Order.flip(Order.Number),
  ([, w]) => w
)

/**
 * A type's join for a drag's `between` (DESIGN-3 §10), where it moves by a manner, as a character does: the weighted
 * models mixed by its Schema's own mix (`Mix.fromSchema`), heaviest first and each next in by its share of the weight
 * so far, so a number comes out the weighted mean and a field that steps the heaviest's; then the patch to them. A
 * type with no manner has none: its drags mix marks, as its moves on a clock blend drawings.
 */
const joinOf = <M, E>(self: Diagram<M, E>): DragV1.Target<M>["blend"] => {
  if (mannerOf<M>(self) === undefined) return undefined
  const mixer = Mix.fromSchema(self.schema)
  const diff = Patch.diff(self)
  return (from, weighted) => {
    const [first, ...rest] = Array.sort(weighted, HEAVIEST_FIRST)
    if (first === undefined) return []
    const [mixed] = Array.reduce(
      rest,
      first,
      ([at, total], [model, w]) =>
        total + w > 0 ? [mixer.mix(at, model, w / (total + w)), total + w] as const : [at, total] as const
    )
    return diff(from, mixed)
  }
}

const dragTargetV1With = <M, E>(self: Diagram<M, E>, options?: DrawOptions): DragV1.Target<M> => {
  const apply = Patch.apply(self)
  return {
    catalog: self.catalog,
    engines: self.engines,
    drag: Option.getOrUndefined(self.dragV1),
    apply: (model, patch) => Result.getSuccess(apply(model, patch)),
    render: (model, from) =>
      Effect.map(totalWith(self, model, { width: from.fit.given, previous: from, ...options }), (d) => d.scene),
    blend: joinOf(self),
    move: moveOf(self, options)
  }
}

/**
 * The v1 bridge from a type's catalog to a v1 drag (`DragV1.start`): a diagram as a v1 drag's target, with its
 * catalog, engines and own v1 drags (`dragV1`); a state is checked by its Schema (`Patch.apply`) and drawn as the scene
 * the drag starts from was, at that scene's width and from it. A type that moves by a manner blends a `between`'s
 * states by its join (`DragV1.Target.blend`), and plays a change of state as that manner's move
 * (`DragV1.Target.move`, DESIGN-3 §17). `options` go over those: a page's look (a scene records only its look's name)
 * and the width it draws at. Set aside for `dragTarget` over the new drag: deleted before M2 closes
 * (specs/FINISH.md), once its callers move.
 */
export const dragTargetV1: {
  (options?: DrawOptions): <M, E>(self: Diagram<M, E>) => DragV1.Target<M>
  <M, E>(self: Diagram<M, E>, options?: DrawOptions): DragV1.Target<M>
} = /*#__PURE__*/ dual(first, dragTargetV1With)

/**
 * Any diagram type as a script's actor (`Script.plan`): its Schema, its drawing and its `motion`. A type with no
 * `motion` moves by the thesis's blend: its facts are patches to its model (`Patched`), and each change draws both
 * models once and blends their marks, as `Transition.between` does. `options` are its drawings': a page's look, the
 * width it draws at.
 * @stability unstable
 */
export function actor<M, E, F, R>(
  self: Diagram<M, E> & Moving<M, F, R>,
  options?: DrawOptions
): Script.Actor<M, F, R | Text.TextMetrics>
export function actor<M, E>(self: Diagram<M, E>, options?: DrawOptions): Script.Actor<M, Script.Fact, Text.TextMetrics>
export function actor<M, E, F, R>(self: Diagram<M, E> & Partial<Moving<M, F, R>>, options?: DrawOptions) {
  return self.motion === undefined ? fromMotion(self, thesis(self), options) : fromMotion(self, self.motion, options)
}

const atWidthsWith = <M, E, Err, R>(
  self: Diagram<M, E>,
  model: M,
  widths: Stream.Stream<number, Err, R>,
  options?: DrawOptions
): Stream.Stream<Drawn<M>, Err, R | Text.TextMetrics> =>
  Stream.mapEffect(widths, (width) => totalWith(self, model, { ...options, width }))

/** One drawing per width of a resizing box, re-formed rather than shrunk. */
export const atWidths: {
  <M, Err, R>(
    model: M,
    widths: Stream.Stream<number, Err, R>,
    options?: DrawOptions
  ): <E>(self: Diagram<M, E>) => Stream.Stream<Drawn<M>, Err, R | Text.TextMetrics>
  <M, E, Err, R>(
    self: Diagram<M, E>,
    model: M,
    widths: Stream.Stream<number, Err, R>,
    options?: DrawOptions
  ): Stream.Stream<Drawn<M>, Err, R | Text.TextMetrics>
} = /*#__PURE__*/ dual(first, atWidthsWith)

const responsiveWith = <M, E>(
  self: Diagram<M, E>,
  model: M,
  options: DrawOptions & { readonly min: number; readonly max: number }
): Effect.Effect<ReadonlyArray<{ readonly from: number; readonly drawn: Drawn<M> }>, never, Text.TextMetrics> =>
  Effect.gen(function*() {
    const { max, min, ...rest } = options
    const look = rest.look ?? (yield* Look.Current)
    const measure = yield* measureFor(look)
    const engines = Record.values((yield* Layout.Engines).engines)
    const p = Pipeline.prepare(self, model, { ...rest, look, measure, engines })
    const [units, fitted] = [Kernel.limits().maxUnits, new Map<number, Scene.Scene | undefined>()]
    const same = p.previous === undefined && Array.every(engines, (e) => "run" in e) &&
      Math.max(11, p.minText) === 12 &&
      Kernel.limits(yield* Kernel.Budget).maxUnits >= units
    const formAt = (w: number) =>
      fitted.set(w, Fit.run(p.draw, self.forms, model, p.authored, { width: w, context: p.context }).step(units))
        .get(w)?.fit.form ?? ""
    return yield* Effect.forEach(cuts(formAt, { min, max }), ({ from }) => {
      const scene = same && from <= (p.look.metrics.maxWidth[self.name] ?? Infinity) ? fitted.get(from) : undefined
      const drawn = scene === undefined ? totalWith(self, model, { ...rest, width: from }) : Effect.catchDefect(
        Effect.sync(() => Pipeline.finish(self, model, p, scene)),
        (e) => Effect.succeed(Pipeline.failed(self.name, model, from, "omitted", e))
      )
      return Effect.map(drawn, (drawn) => ({ from, drawn }))
    }, { concurrency: 1 })
  })

/**
 * One drawing per form range in `[min, max]`, for `Svg.responsive` (boundaries found by bisection). A range's drawing
 * is the scene the bisection fitted at its first width, painted, where `draw` there would fit the same way: with no
 * last scene, no engine that waits, the 12 px floor, no type's cap below the width and the default units; else it
 * is drawn again.
 */
export const responsive: {
  <M>(
    model: M,
    options: DrawOptions & { readonly min: number; readonly max: number }
  ): <E>(
    self: Diagram<M, E>
  ) => Effect.Effect<ReadonlyArray<{ readonly from: number; readonly drawn: Drawn<M> }>, never, Text.TextMetrics>
  <M, E>(
    self: Diagram<M, E>,
    model: M,
    options: DrawOptions & { readonly min: number; readonly max: number }
  ): Effect.Effect<ReadonlyArray<{ readonly from: number; readonly drawn: Drawn<M> }>, never, Text.TextMetrics>
} = /*#__PURE__*/ dual(3, responsiveWith)

/** The JSON Schema an LLM writes models against (draft 2020-12), from the model Schema and its annotations. */
export const toJsonSchema = <M, E>(self: Diagram<M, E>): JsonSchema.Document<"draft-2020-12"> =>
  Schema.toJsonSchemaDocument(self.schema)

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
  const colls = Part.keyings(catalog)
  return (model, env) => Network.draw(catalog, model, env, said(catalog, colls, "network", model))
}

const toVisualWith = <M>(
  self: Drawable<M>,
  model: M,
  env: Pick<DrawEnv, "look" | "measure" | "engines"> & Partial<Pick<DrawEnv, "width" | "previous">>
): Visual.Visual<"sync"> => {
  const { engines, look, measure, previous, width } = env
  const p = Pipeline.prepare(self, model, { look, measure, engines, width, previous })
  const units = Kernel.limits().maxUnits
  const fitted = Pipeline.fit(self, model, p).step(units)
  const drawn = fitted === undefined
    ? Pipeline.failed(self.name, model, width, "too-large", units)
    : Pipeline.finish(self, model, p, fitted)
  const { scene } = drawn
  const solved = Array.some([...self.engines, ...engines], (e) => e.name === scene.engine)
  return Parts.partsOf(scene, solved ? scene.engine : undefined)
}

/**
 * A model drawn as a public `Visual`: what `Visual.compile` (or `prepare` and `evaluate`) turns into the scene
 * `draw` draws with the same look, measure and engines, so a diagram composes with any visual. It reads `env`'s
 * look, measure (a `Text.TextMetrics` prepared for the look's font), plain engines, width and last scene; an engine
 * that waits is left out, as `responsive` leaves it, and past the default units the visual draws nothing and says
 * `too-large`. The drawing comes taken apart by part: each run of marks drawing one model part a scene leaf bound to
 * the part's key (`Visual.ref("nodes/a")` reaches it), placed on a canvas behind the drawing emptied of marks, the canvas
 * naming the layout engine that placed them when one did; it compiles back to the drawing exactly.
 */
export const toVisual: {
  <M>(
    model: M,
    env: Pick<DrawEnv, "look" | "measure" | "engines"> & Partial<Pick<DrawEnv, "width" | "previous">>
  ): (self: Drawable<M>) => Visual.Visual<"sync">
  <M>(
    self: Drawable<M>,
    model: M,
    env: Pick<DrawEnv, "look" | "measure" | "engines"> & Partial<Pick<DrawEnv, "width" | "previous">>
  ): Visual.Visual<"sync">
} = /*#__PURE__*/ dual(3, toVisualWith)
