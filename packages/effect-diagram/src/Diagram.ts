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
 * Step 2 builds the type, its members and the doors for unknown input (`check`, `problems`, `salvage`); the drawing
 * doors come with step 5.
 *
 * @since 1.0.0
 */
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import type * as Fit from "./Fit.ts"
import * as Check from "./internal/check.ts"
import type * as Kernel from "./Kernel.ts"
import type * as Layout from "./Layout.ts"
import type * as Look from "./Look.ts"
import * as Part from "./Part.ts"
import type * as Patch from "./Patch.ts"
import type * as Problem from "./Problem.ts"
import type * as Scene from "./Scene.ts"
import type * as Text from "./Text.ts"

export const TypeId: "~effect-diagram/Diagram" = "~effect-diagram/Diagram"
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
  /** Plain engines only: the Effect door has already run any engine that waits and hands its placement on. */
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
 * The Schema-free members a drawing needs: what `drawSync` and `draw` take. A type's `draw` module exports one
 * (`drawable`), so the plain door loads no Schema; its `lint` comes along, so that door reports the type's own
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
}

/** A diagram type: a model Schema plus its members. */
export interface Diagram<M, E = M> extends Schema.Codec<M, E>, Members<M> {}

export type Any = Diagram<any, any>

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
}

const attach = <S extends Schema.Codec<any, any>>(model: S, options: Options<S["Type"]>): S & Members<S["Type"]> => {
  const self = model.annotate({}) as S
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
    table: options.table
  }
  // Schemas are functions in Effect 4, so `name` is Function.prototype's read-only own property: define, not assign.
  for (const k of Reflect.ownKeys(members) as Array<keyof Members<S["Type"]>>) {
    Object.defineProperty(self, k, { value: members[k], enumerable: true, configurable: true, writable: false })
  }
  return self as S & Members<S["Type"]>
}

export const make: {
  <M>(options: Options<M>): <S extends Schema.Codec<M, any>>(model: S) => S & Members<M>
  <S extends Schema.Codec<any, any>>(model: S, options: Options<S["Type"]>): S & Members<S["Type"]>
} = (...args: Array<any>): any =>
  args.length === 1 ? (model: Schema.Codec<any, any>) => attach(model, args[0]) : attach(args[0], args[1])

export const isDiagram = (u: unknown): u is Any =>
  (typeof u === "object" || typeof u === "function") && u !== null && (u as { readonly [TypeId]?: unknown })[TypeId] === TypeId

type Budget = { readonly budget?: Partial<Kernel.Limits> | undefined }

/** Field and reference problems in one round, each with its pointer and fix; past `maxParts` it fails `too-large`. */
export const check = <M, E>(self: Diagram<M, E>) => (input: unknown, options?: Budget): Result.Result<M, Problem.DiagramError> =>
  Check.check(self as Schema.Codec<M, unknown>, input, options?.budget)

/** Every problem in unknown input, warnings included; past `maxParts` it reports `too-large` and checks no further. */
export const problems = <M, E>(self: Diagram<M, E>) => (input: unknown, options?: Budget): ReadonlyArray<Problem.Problem> => {
  const found = Check.problems(self as Schema.Codec<M, unknown>, input, options?.budget)
  const model = found.model
  return model === undefined ? found.problems : [...found.problems, ...self.lint.flatMap((lint) => lint(model))]
}

/**
 * The largest drawable model in unknown input: certain fixes applied (a dangling edge removed, a duplicate id
 * renamed), every problem kept; past `maxParts` it keeps the first `maxParts` parts in document order and reports
 * `too-large`. Agents and editors see the picture and the problems together (d4).
 */
export const salvage = <M, E>(self: Diagram<M, E>) =>
(input: unknown, options?: Budget): {
  readonly model: M
  readonly applied: Patch.Patch
  readonly problems: ReadonlyArray<Problem.Problem>
} => {
  const example = Schema.encodeUnknownResult(self)(self.guide.example)
  return Check.salvage(
    self as Schema.Codec<M, unknown>,
    input,
    options?.budget,
    Result.isSuccess(example) ? example.success : self.guide.example
  )
}
