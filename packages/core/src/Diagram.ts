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
import * as Data from "@effect-diagram/doc/Data"
import * as Kernel from "@effect-diagram/doc/Kernel"
import * as Part from "@effect-diagram/doc/Part"
import * as Patch from "@effect-diagram/doc/Patch"
import type * as Problem from "@effect-diagram/doc/Problem"
import type * as Drag from "@effect-diagram/drag/Drag"
import * as Layout from "@effect-diagram/layout/Layout"
import * as Mix from "@effect-diagram/motion/Mix"
import type * as Script from "@effect-diagram/motion/Script"
import * as Look from "@effect-diagram/scene/Look"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { dual } from "effect/Function"
import type * as JsonSchema from "effect/JsonSchema"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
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
  type Drawing,
  type Drawn,
  type DrawOptions,
  type Guide,
  type Lint,
  type Members,
  TypeId
} from "./internal/run/diagramTypes.ts"
import { measureFor, totalWith } from "./internal/run/draw.ts"
import * as Network from "./internal/run/network.ts"
import * as Pipeline from "./internal/run/pipeline.ts"

export { thesis } from "./internal/run/actor.ts"
export type { Motion, Moving } from "./internal/run/actor.ts"
export { TypeId } from "./internal/run/diagramTypes.ts"
export type {
  Any,
  Context,
  Diagram,
  Drawable,
  Drawing,
  Drawn,
  DrawOptions,
  Guide,
  Lint,
  Members
} from "./internal/run/diagramTypes.ts"
export { draw, drawTotal, isDrawable } from "./internal/run/draw.ts"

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
    collections: Part.keyings(catalog),
    forms: options.forms ?? [],
    engines: options.engines ?? [],
    lint: options.lint ?? [],
    codes: options.codes ?? []
  })
})

export const isDiagram = (u: unknown): u is Any => Predicate.hasProperty(u, TypeId) && u[TypeId] === TypeId

/**
 * The type moving on a clock by `motion`, as its `drag` says how it moves under a pointer: a copy of it with the
 * motion attached, which `Diagram.actor` makes an actor of, its facts and services typed from the motion. The type
 * itself is left as it was.
 * @stability unstable
 */
export const moving: {
  <M, F, R>(motion: Motion<M, F, R>): <T extends Diagram<M, unknown>>(self: T) => T & Moving<M, F, R>
  <T extends Any, F, R>(self: T, motion: Motion<T["Type"], F, R>): T & Moving<T["Type"], F, R>
} = /*#__PURE__*/ dual(2, <T extends Any, F, R>(self: T, motion: Motion<T["Type"], F, R>) => {
  const copy = self.annotate({})
  Object.defineProperty(copy, "name", { value: self.name, enumerable: true, configurable: true, writable: true })
  const { name: _, ...members } = { ...self }
  return Object.assign(copy, members, { motion })
})

/** Field and reference problems in one round, each with its pointer and fix; past `maxParts` it fails `too-large`. */
export const check = <M, E>(self: Diagram<M, E>) =>
(
  input: unknown,
  options?: { readonly budget?: Partial<Kernel.Limits> | undefined }
): Result.Result<M, Problem.DiagramError> => Data.check(self, input, options)

/** Every problem in unknown input, warnings included; past `maxParts` it reports `too-large` and checks no further. */
export const problems = <M, E>(self: Diagram<M, E>) =>
(
  input: unknown,
  options?: { readonly budget?: Partial<Kernel.Limits> | undefined }
): ReadonlyArray<Problem.Problem> => {
  const { model, problems: found } = Data.problems(self, input, options)
  return model === undefined ? found : [...found, ...Array.flatMap(self.lint, (lint) => lint(model))]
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
  } => Data.salvage(self, input, self.guide.example, options)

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

/**
 * Plain-language description (alt text, an agent's summary): the model's own `description`, as each built-in drawing
 * writes it, else the type's hook, else one from the catalog and the labels: the title, each collection's count, and
 * the labels of the first four parts of its first node collection.
 */
export const describe = <M, E>(self: Diagram<M, E>) => (model: M): string =>
  self.describe === undefined || typeof Part.valueAt(model, ["description"]) === "string"
    ? said(self.catalog, self.collections, self.name, model)
    : self.describe(model)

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
      const drawn = yield* totalWith(self, model, options)
      return { ...drawn, problems: [...problems, ...drawn.problems] }
    })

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
const joinOf = <M, E>(self: Diagram<M, E>): Drag.Target<M>["blend"] => {
  if (mannerOf<M>(self) === undefined) return undefined
  const mixer = Mix.fromSchema(self)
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

/**
 * A diagram as a drag's target (`Drag.start`): its catalog, engines and own drags; a state is checked by its Schema
 * (`Patch.apply`) and drawn as the scene the drag starts from was, at that scene's width and from it. A type that
 * moves by a manner blends a `between`'s states by its join (`Drag.Target.blend`), and plays a change of state as
 * that manner's move (`Drag.Target.move`, DESIGN-3 §17). `options` go over those: a page's look (a scene records only
 * its look's name) and the width it draws at.
 */
export const draggable: {
  (options?: DrawOptions): <M, E>(self: Diagram<M, E>) => Drag.Target<M>
  <M, E>(self: Diagram<M, E>, options?: DrawOptions): Drag.Target<M>
} = /*#__PURE__*/ dual(
  (args) => isDiagram(args[0]),
  <M, E>(self: Diagram<M, E>, options?: DrawOptions): Drag.Target<M> => {
    const apply = Patch.apply(self)
    return {
      catalog: self.catalog,
      engines: self.engines,
      drag: self.drag,
      apply: (model, patch) => Result.getSuccess(apply(model, patch)),
      render: (model, from) =>
        Effect.map(totalWith(self, model, { width: from.fit.given, previous: from, ...options }), (d) => d.scene),
      blend: joinOf(self),
      move: moveOf(self, options)
    }
  }
)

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
export const atWidths = <M, E>(self: Diagram<M, E>) =>
<R, Err>(
  model: M,
  widths: Stream.Stream<number, Err, R>,
  options?: DrawOptions
): Stream.Stream<Drawn, Err, R | Text.TextMetrics> =>
  Stream.mapEffect(widths, (width) => totalWith(self, model, { ...options, width }))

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
  const colls = Part.keyings(catalog)
  return (model, context) => Network.draw(catalog, model, context, said(catalog, colls, "network", model))
}
