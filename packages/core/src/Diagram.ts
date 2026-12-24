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
 * One pipeline, run by Effect: `draw` runs the stages as spans (measure, layout, fit, paint), lays out in slices,
 * measures with `TextMetrics` and waits for the engines and solver that take time. It takes a `Drawable`, the
 * Schema-free members a type's `draw` module exports, so a page that draws typed models never loads Schema. Past the budget a draw fails with a
 * typed `DrawError`; a drawing that throws is a defect, and `drawTotal` and `drawUnknown` turn either into a scene
 * that says so. The library is for programs that run Effect (U-effect-only), so there is no door without a runtime;
 * Effect is used where it adds something (U-effect-value): the stages' inner loops stay plain, and so do the pure
 * functions (`check`, `problems`, `salvage`). Every operation takes the diagram first or last
 * (`Diagram.check(Flowchart, input)` or `Flowchart.pipe(Diagram.check(input))`).
 *
 * A diagram compiles through the public `Visual` API too: `toVisual` is its drawing as a visual, which
 * `Visual.compile` turns into the scene `draw` draws. `dragTarget` is the bridge from a type's catalog to a drag
 * (contract C2): the catalog's drags (`generate`, `moves`, `valueSpec`) with a type's and a page's own over them.
 *
 * @since 1.0.0
 */
import * as Data from "@effect-diagram/doc/Data"
import * as Kernel from "@effect-diagram/doc/Kernel"
import * as Part from "@effect-diagram/doc/Part"
import * as Patch from "@effect-diagram/doc/Patch"
import type * as Problem from "@effect-diagram/doc/Problem"
import * as Layout from "@effect-diagram/layout/Layout"
import type * as Solver from "@effect-diagram/layout/Solver"
import type * as Script from "@effect-diagram/motion/Script"
import * as Look from "@effect-diagram/scene/Look"
import type * as Visual from "@effect-diagram/scene/Visual"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { dual } from "effect/Function"
import * as Inspectable from "effect/Inspectable"
import type * as JsonSchema from "effect/JsonSchema"
import * as Option from "effect/Option"
import { pipeArguments } from "effect/Pipeable"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import type * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import type { Override, Placeless } from "./internal/catalog/catalogTypes.ts"
import { says } from "./internal/kits/draw.ts"
import { fromMotion, type Motion, type Moving, thesis } from "./internal/run/actor.ts"
import {
  type Any,
  type Diagram,
  type Drawable,
  type DrawAttempt,
  type Drawing,
  type Drawn,
  type DrawOptions,
  type Members,
  type SelectOptions,
  TypeId,
  type Unmarked
} from "./internal/run/diagramTypes.ts"
import { totalWith, visualWith } from "./internal/run/draw.ts"
import * as Network from "./internal/run/network.ts"
import * as Parts from "./internal/run/parts.ts"
import { type Ranged, responsiveWith, type Widths } from "./internal/run/responsive.ts"
import { type Served, typeOf } from "./internal/run/served.ts"

export type {
  Choice,
  DragTarget,
  Generated,
  Gesture,
  Join,
  Override,
  Placeless,
  Played,
  ValueAxis
} from "./internal/catalog/catalogTypes.ts"
export { dragTarget, generate, moves } from "./internal/catalog/target.ts"
export type { DragTargetOptions } from "./internal/catalog/target.ts"
export { valueSpec } from "./internal/catalog/values.ts"
export { thesis } from "./internal/run/actor.ts"
export type { Motion, Moving } from "./internal/run/actor.ts"
export { TypeId } from "./internal/run/diagramTypes.ts"
export type {
  Any,
  Diagram,
  Drawable,
  DrawAttempt,
  Drawing,
  Drawn,
  DrawOptions,
  Guide,
  Lint,
  Members,
  Picture,
  SelectOptions,
  Unmarked
} from "./internal/run/diagramTypes.ts"
export { draw, DrawError, drawTotal, isDrawable } from "./internal/run/draw.ts"
export type { Ranged, Widths } from "./internal/run/responsive.ts"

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

/** What `make` needs besides the Schema: what its drawing is drawn with, the guide, and what else only the type knows. */
export interface Options<M>
  extends
    Pick<Members<M>, "name" | "drawing" | "guide">,
    Pick<Drawable<M>, "lint" | "describe" | "draws" | "derive" | "styles">
{
  /** Widest first; the last should be the family's rail. Absent: one form, "as-is". */
  readonly forms?: Members<M>["forms"] | undefined
  /** The engines this type can run, first is the default. Absent for types that place with tracks and scales. */
  readonly engines?: Members<M>["engines"] | undefined
  /** How a table maps onto the model; absent, columns map onto the first collection's fields by header. */
  readonly table?: Data.Table | undefined
  /** The type's own drags over the generated ones (`generate`); absent, the generated `all`. */
  readonly drag?: Override<M> | undefined
  /** The moves its drawing gives a part no place in, never generated; absent, every move has one. */
  readonly placeless?: Placeless<M> | undefined
  /** The parts its drawing gives no mark by design, which `fitSound` expects none for; absent, every part is marked. */
  readonly unmarked?: Unmarked<M> | undefined
  /** The codes of the problems the type raises beyond the built-in ones, namespaced by its name: `sankey/cycle`. */
  readonly codes?: Members<M>["codes"] | undefined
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

/** What every diagram has by its kind: it pipes, and inspects as its name. */
class Kind extends Inspectable.Class {
  declare readonly name: string
  pipe() {
    // oxlint-disable-next-line prefer-rest-params -- Effect's pipeArguments reads the arguments object
    return pipeArguments(this, arguments)
  }
  toJSON(): unknown {
    return { _id: "Diagram", name: this.name }
  }
}

/**
 * A frozen diagram of these members, with any field a builder adds (`moving`'s `motion`), all its own: a copy or a
 * spread keeps every one.
 */
const build = <M, E, X extends object = object>(
  schema: Schema.Codec<M, E>,
  members: Members<M>,
  extra?: X
): Diagram<M, E> & X => {
  const self = { ...members, schema }
  const typed: Omit<Diagram<M, E>, keyof Members<M> | keyof Kind> = {
    [TypeId]: TypeId,
    schema,
    part: (collection, id) => ({ collection, id }),
    at: (collection, id) => Part.at(self, collection, id),
    select: (collection, options) => selectOf(members.name, collection, options),
    differ: Patch.differ(self)
  }
  return Object.freeze(Object.assign(new Kind(), members, typed, extra))
}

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
    ...options,
    forms: options.forms ?? [],
    engines: options.engines ?? [],
    lint: options.lint ?? [],
    codes: options.codes ?? [],
    describe: options.describe,
    placeless: options.placeless,
    unmarked: options.unmarked,
    table: Option.fromUndefinedOr(options.table),
    drag: Option.fromUndefinedOr(options.drag),
    catalog,
    collections: Part.keyings(catalog)
  })
})

/**
 * A built-in type as `make` builds it from its parts: the model Schema, its Schema-free `drawable` (`draw.ts`: the
 * drawing, forms, engines and `describe`) and what only the type knows (its guide, and any codes, table or drags).
 * `Diagram.define(Model, drawable, { guide })` is `Diagram.make(Model, { ...drawable, guide })`.
 */
export const define = <M, E>(
  schema: Schema.Codec<M, E>,
  drawable: Drawable<NoInfer<M>>,
  options: Omit<Options<NoInfer<M>>, keyof Drawable<M>> & Partial<Options<NoInfer<M>>>
): Diagram<M, E> => make(schema, { ...drawable, ...options })

/** Whether a value is a diagram type: it carries the type brand (`TypeId`). Total: any value may be asked. */
export const isDiagram = (u: unknown): u is Any => Predicate.hasProperty(u, TypeId) && u[TypeId] === TypeId

const first = (args: IArguments | ReadonlyArray<unknown>) => isDiagram(args[0])

/** The type of this name among those served (`Types`), each a type or its Mermaid codec: none when no type has it. */
export const byName: {
  (name: string): (served: ReadonlyArray<Served>) => Option.Option<Any>
  (served: ReadonlyArray<Served>, name: string): Option.Option<Any>
} = /*#__PURE__*/ dual(
  2,
  (served: ReadonlyArray<Served>, name: string): Option.Option<Any> =>
    Array.findFirst(Array.map(served, typeOf), (d) => d.name === name)
)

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

/**
 * Field and reference problems in one round, each with its pointer and fix; past `maxParts` it fails `too-large`. The
 * diagram first or last. Here and below, an input typed `any` with options has a call of its own, as in `draw`.
 */
export const check: {
  <A>(
    input: 0 extends 1 & A ? A : never,
    options: Data.Checking | undefined
  ): <M, E>(self: Diagram<M, E>) => Result.Result<M, Problem.DiagramError>
  <M, E>(self: Diagram<M, E>, input: unknown, options?: Data.Checking): Result.Result<M, Problem.DiagramError>
  (input: unknown, options?: Data.Checking): <M, E>(self: Diagram<M, E>) => Result.Result<M, Problem.DiagramError>
} = /*#__PURE__*/ dual(
  first,
  <M, E>(self: Diagram<M, E>, input: unknown, options?: Data.Checking) => Data.check(self.schema, input, options)
)

/** Every problem in unknown input, warnings included; past `maxParts` it reports `too-large` and checks no further. */
export const problems: {
  <A>(
    input: 0 extends 1 & A ? A : never,
    options: Data.Checking | undefined
  ): <M, E>(self: Diagram<M, E>) => ReadonlyArray<Problem.Problem>
  <M, E>(self: Diagram<M, E>, input: unknown, options?: Data.Checking): ReadonlyArray<Problem.Problem>
  (input: unknown, options?: Data.Checking): <M, E>(self: Diagram<M, E>) => ReadonlyArray<Problem.Problem>
} = /*#__PURE__*/ dual(first, <M, E>(self: Diagram<M, E>, input: unknown, options?: Data.Checking) => {
  const { model, problems: found } = Data.problems(self.schema, input, options)
  return model === undefined ? found : [...found, ...Array.flatMap(self.lint, (lint) => lint(model))]
})

/** What `salvage` makes of unknown input: a model that draws, the fixes applied, and every problem found. */
export interface Salvaged<M> {
  readonly model: M
  readonly applied: Patch.Patch
  readonly problems: ReadonlyArray<Problem.Problem>
}

/**
 * The largest drawable model in unknown input: certain fixes applied (a dangling edge removed, a duplicate id
 * renamed, a wrong value left out and its part kept, a type's own fix where it only takes something away), every
 * problem kept; past `maxParts` it keeps the first `maxParts` parts in document order and reports `too-large`. Agents
 * and editors see the picture and the problems together (d4).
 */
export const salvage: {
  <A>(
    input: 0 extends 1 & A ? A : never,
    options: Data.Checking | undefined
  ): <M, E>(self: Diagram<M, E>) => Salvaged<M>
  <M, E>(self: Diagram<M, E>, input: unknown, options?: Data.Checking): Salvaged<M>
  (input: unknown, options?: Data.Checking): <M, E>(self: Diagram<M, E>) => Salvaged<M>
} = /*#__PURE__*/ dual(
  first,
  <M, E>(self: Diagram<M, E>, input: unknown, options?: Data.Checking): Salvaged<M> =>
    Data.salvage(self.schema, input, self.guide.example, options)
)

/** `useCases` as `use cases`. */
const spoken = (name: string): string => String.toLowerCase(String.replace(name, /(?<=[a-z])(?=[A-Z])/g, " "))

/** Singular form of a collection key: `entities` -> `entity`, `classes` -> `class`, `nodes` -> `node`. */
const singular = (word: string): string =>
  /ies$/.test(word)
    ? String.replace(word, /ies$/, "y")
    : /(ss|sh|ch|x)es$/.test(word)
    ? String.replace(word, /(ss|sh|ch|x)es$/, "$1")
    : /ss$/.test(word)
    ? word
    : String.replace(word, /s$/, "")

/** What `describe` says with no hook: the model's own `description`, else words from the catalog and the labels. */
const said = (catalog: Part.Catalog, colls: ReadonlyArray<Part.Keying>, name: string, model: unknown): string => {
  const doc: Readonly<Record<string, unknown>> = Predicate.isObject(model) ? model : {}
  if (typeof doc["description"] === "string") return doc["description"]
  const counts = Array.flatMap(colls, ({ key }) => {
    const n = Part.elementsOf(doc, key).length
    const one = singular(key)
    return n === 0 ? [] : [[n, spoken(one), spoken(key)] as const]
  })
  const lead = Option.orElse(
    Array.findFirst(catalog.collections, (c) => c.role === "node"),
    () => Array.head(catalog.collections)
  )
  const items = Option.match(lead, {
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
  const title = doc["title"]
  return says({
    title: typeof title === "string" ? title : undefined,
    kind: `${spoken(name)} diagram`,
    counts,
    detail: counts.length === 0 ? " with no parts" : "",
    items
  })
}

/**
 * Plain-language description (alt text, an agent's summary): the model's own `description`, as each built-in drawing
 * writes it, else the type's hook, else one from the catalog and the labels: the title, each collection's count, and
 * the labels of the first four parts of its first node collection.
 */
export const describe: {
  <M>(model: M): <E>(self: Diagram<M, E>) => string
  <M, E>(self: Diagram<M, E>, model: M): string
} = /*#__PURE__*/ dual(
  2,
  <M, E>(self: Diagram<M, E>, model: M): string =>
    self.describe === undefined || typeof Part.valueAt(model, ["description"]) === "string"
      ? said(self.catalog, self.collections, self.name, model)
      : self.describe(model)
)

const drawUnknownWith = <M, E>(
  self: Diagram<M, E>,
  input: unknown,
  options?: DrawOptions
): Effect.Effect<Drawn<M>, never, Text.TextMetrics> =>
  Effect.gen(function*() {
    const budget = yield* Kernel.Budget
    // No stack captured: it would cost an Error a check, and point only into this library.
    const { model, problems } = yield* Effect.withSpan(
      Effect.sync(() => salvage(self, input, { budget })),
      "effect-diagram/check",
      { captureStackTrace: false }
    )
    const drawn = yield* totalWith(self, model, options)
    return { ...drawn, problems: [...problems, ...drawn.problems] }
  })

/** Salvages unknown input within `Kernel.Budget`, then draws it; the problems include what salvage did. */
export const drawUnknown: {
  <A>(
    input: 0 extends 1 & A ? A : never,
    options: DrawOptions | undefined
  ): <M, E>(self: Diagram<M, E>) => Effect.Effect<Drawn<M>, never, Text.TextMetrics>
  <M, E>(self: Diagram<M, E>, input: unknown, options?: DrawOptions): Effect.Effect<Drawn<M>, never, Text.TextMetrics>
  (
    input: unknown,
    options?: DrawOptions
  ): <M, E>(self: Diagram<M, E>) => Effect.Effect<Drawn<M>, never, Text.TextMetrics>
} = /*#__PURE__*/ dual(first, drawUnknownWith)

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
} = /*#__PURE__*/ dual(
  first,
  <M, E, Err, R>(
    self: Diagram<M, E>,
    model: M,
    widths: Stream.Stream<number, Err, R>,
    options?: DrawOptions
  ): Stream.Stream<Drawn<M>, Err, R | Text.TextMetrics> =>
    Stream.mapEffect(widths, (width) => totalWith(self, model, { ...options, width }))
)

/**
 * One drawing per form range in `[min, max]`, for `Svg.responsive` (boundaries found by bisection). A range's drawing
 * is the scene the bisection fitted at its first width, painted: each width is fitted as `draw` there fits it, by any
 * engine or solver, within the budget. A width that cannot be fitted is drawn as `drawTotal` draws it, a scene that
 * says why.
 */
export const responsive: {
  <M>(
    model: M,
    widths: Widths
  ): <E>(self: Diagram<M, E>) => Effect.Effect<ReadonlyArray<Ranged<M>>, never, Text.TextMetrics>
  <M, E>(
    self: Diagram<M, E>,
    model: M,
    widths: Widths
  ): Effect.Effect<ReadonlyArray<Ranged<M>>, never, Text.TextMetrics>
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
  return (model, attempt) => Network.draw(catalog, model, attempt, said(catalog, colls, "network", model))
}

/** What `toVisual` draws with, in place of the services a draw reads. */
type VisualEnv =
  & Pick<DrawAttempt, "look" | "measure" | "engines">
  & Partial<Pick<DrawAttempt, "width" | "previous">>

/**
 * A model drawn as a public `Visual`: what `Visual.compile` (or `prepare` and `evaluate`) turns into the scene
 * `draw` draws with the same look, measure and engines, so a diagram composes with any visual. It reads `env`'s
 * look, measure (a `Text.TextMetrics` prepared for the look's font), engines, width and last scene, and places by the
 * solver in context as `draw` does; a graph an engine or the solver cannot place fails with `LayoutError`, and past the
 * budget the visual draws nothing and says
 * `too-large`. A type whose drawing gives a visual gives that visual, under its painted scene emptied of marks. Any
 * other drawing comes taken apart by part: each run of marks drawing one model part a scene leaf bound to
 * the part's key (`Visual.ref("nodes/a")` reaches it), placed on a canvas behind the drawing emptied of marks, the canvas
 * naming the layout engine that placed them when one did; it compiles back to the drawing exactly.
 */
export const toVisual: {
  <M>(model: M, env: VisualEnv): (self: Drawable<M>) => Effect.Effect<Visual.Visual, Solver.LayoutError>
  <M>(self: Drawable<M>, model: M, env: VisualEnv): Effect.Effect<Visual.Visual, Solver.LayoutError>
} = /*#__PURE__*/ dual(
  3,
  <M>(self: Drawable<M>, model: M, env: VisualEnv) =>
    Effect.map(visualWith(self, model, env), ({ drawn: { scene }, visual }) => {
      const solved = Array.some([...self.engines, ...env.engines], (e) => e.name === scene.engine)
      return visual ?? Parts.partsOf(scene, solved ? scene.engine : undefined)
    })
)
