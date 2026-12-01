/**
 * A figure: a look plus the type it is of, the type's model Schema where it has one, and pieces of its own, as one
 * plain record, the same written as a literal or built in a pipe. Every combinator merges a look of one key by
 * `Look.Reducer`. `draw` runs its five stages to a picture, as Effect's `runSync` runs a program; `stages` gives each
 * stage's value, or the model's problems as `Type.check` gives them, as `runSyncExit` gives an outcome; `check`
 * gives the model's problems and its drawing's; and `anchors` the points of its layout a note can name, run to the
 * layout alone. Each is `Drawer.DEFAULT`'s, which draws with no host's choices; a drawer made where a host provides
 * its font draws with it. `lookOf` is the Schema of a type's look, from its module.
 *
 * @since 0.1.0
 */
import { Function, Predicate, type Result, type Schema } from "effect"
import { type Kept, type Staged, typeIn } from "../internal/draw/Stages.ts"
import type * as Guide from "../model/Guide.ts"
import * as Look from "../model/Look.ts"
import type { Picture, Point } from "../model/Mark.ts"
import * as Part from "../model/Part.ts"
import type { InvalidDiagram, Problem } from "../model/Problem.ts"
import type * as Rule from "../model/Rule.ts"
import type { Selector } from "../model/Selector.ts"
import { DEFAULT } from "./Drawer.ts"
import * as Type from "./Type.ts"

export type { Staged } from "../internal/draw/Stages.ts"

/** The types `toType` made, each kept while its figure is. */
const TYPES: Kept = new WeakMap()

/**
 * A figure: a look plus its type, the type's model Schema where it was made from a module, so the rules reach the
 * model's parts, and pieces of its own in place of some of the type's, by the names of the type's parts.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export interface Figure<M, P extends Type.Places = Type.NoPlaces> extends Look.Look {
  readonly type: Type.Type<M, P>
  readonly Model?: Schema.Codec<M, unknown, never, never> | undefined
  readonly pieces?: Partial<Type.Pieces<P>> | undefined
}

/**
 * A type as a module gives it, with the model's Schema beside it.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Module<M, P extends Type.Places = Type.NoPlaces> = Readonly<{ Model: Schema.Codec<M, unknown, never, never>; type: Type.Type<M, P> }>

/**
 * A figure of a type, or of a module's type with its Schema, with the look given, or none.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const make: {
  <M, P extends Type.Places = Type.NoPlaces>(type: Type.Type<M, P>, look?: Look.Look): Figure<M, P>
  <M, P extends Type.Places = Type.NoPlaces>(module: Module<M, P>, look?: Look.Look): Figure<M, P>
} = <M, P extends Type.Places>(of: Type.Type<M, P> | Module<M, P>, look: Look.Look = Look.empty): Figure<M, P> =>
  "Model" in of ? { ...look, type: of.type, Model: of.Model } : { ...look, type: of }

/**
 * The Schema of a type's look, from its module: rules, notes and selections over its parts, sorts by their fields, and
 * its own layout options, its `Layout`, so a misspelt part, field or option fails to decode, under
 * `onExcessProperty: "error"`, with the names listed.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const lookOf = (module: Readonly<{ Model: Schema.Top; Layout: Schema.Codec<Look.Layout, unknown> }>): Schema.Codec<Look.Look, Look.Encoded> =>
  Look.schemaOf(Part.fromSchema(module.Model), module.Layout)

/**
 * Whether a value is a figure: a record whose `type` is a type `Type.make` made, by its id, so a model that says
 * `type: "pie"` is none.
 *
 * @stability unstable
 * @category guards
 * @since 0.1.0
 */
export const isFigure = (value: unknown): value is Figure<unknown> => Predicate.hasProperty(value, "type") && Type.isType(value.type)

/**
 * A figure's look alone, without its type, its Schema or its pieces.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const toLook = <M, P extends Type.Places>(self: Figure<M, P>): Look.Look => Look.combine(Look.empty, self)

const merged = <M, P extends Type.Places>(self: Figure<M, P>, that: Look.Look): Figure<M, P> => ({ ...self, ...Look.combine(self, that) })

/**
 * The figure with a look merged over its own, by `Look.Reducer`.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const look: {
  (that: Look.Look): <M, P extends Type.Places>(self: Figure<M, P>) => Figure<M, P>
  <M, P extends Type.Places>(self: Figure<M, P>, that: Look.Look): Figure<M, P>
} = /* @__PURE__ */ Function.dual(2, merged)

/**
 * The figure with layout options merged over its own, option by option.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const layout: {
  (layout: Look.Layout): <M, P extends Type.Places>(self: Figure<M, P>) => Figure<M, P>
  <M, P extends Type.Places>(self: Figure<M, P>, layout: Look.Layout): Figure<M, P>
} = /* @__PURE__ */ Function.dual(2, <M, P extends Type.Places>(self: Figure<M, P>, layout: Look.Layout): Figure<M, P> => merged(self, { layout }))

/**
 * The figure with a rule after its own, so it wins channel by channel.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const rule: {
  (rule: Rule.Rule): <M, P extends Type.Places>(self: Figure<M, P>) => Figure<M, P>
  <M, P extends Type.Places>(self: Figure<M, P>, rule: Rule.Rule): Figure<M, P>
} = /* @__PURE__ */ Function.dual(2, <M, P extends Type.Places>(self: Figure<M, P>, rule: Rule.Rule): Figure<M, P> => merged(self, { rules: [rule] }))

/**
 * The figure with guides merged over its own, guide by guide and field by field.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const guide: {
  (guides: Guide.Guides): <M, P extends Type.Places>(self: Figure<M, P>) => Figure<M, P>
  <M, P extends Type.Places>(self: Figure<M, P>, guides: Guide.Guides): Figure<M, P>
} = /* @__PURE__ */ Function.dual(2, <M, P extends Type.Places>(self: Figure<M, P>, guides: Guide.Guides): Figure<M, P> => merged(self, { guides }))

/**
 * The figure with its parts' instances sorted, a part's sort in place of its own.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const sort: {
  (sort: Look.Sort): <M, P extends Type.Places>(self: Figure<M, P>) => Figure<M, P>
  <M, P extends Type.Places>(self: Figure<M, P>, sort: Look.Sort): Figure<M, P>
} = /* @__PURE__ */ Function.dual(2, <M, P extends Type.Places>(self: Figure<M, P>, sort: Look.Sort): Figure<M, P> => merged(self, { sort }))

/**
 * The figure with a selection of that name, what the selector picks, which a rule's `when` names.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const select: {
  (name: string, select: Selector): <M, P extends Type.Places>(self: Figure<M, P>) => Figure<M, P>
  <M, P extends Type.Places>(self: Figure<M, P>, name: string, select: Selector): Figure<M, P>
} = /* @__PURE__ */ Function.dual(3, <M, P extends Type.Places>(self: Figure<M, P>, name: string, select: Selector): Figure<M, P> => merged(self, { selections: { [name]: { select } } }))

/**
 * The pieces a figure may give: some of its type's parts', or none at all where the type draws in one pass.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Given<P extends Type.Places> = [keyof P] extends [never] ? Readonly<Record<string, never>> : Partial<Type.Pieces<P>>

/**
 * The figure with pieces of its own in place of its type's, by the names of the type's parts, each later one winning.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const pieces: {
  <P extends Type.Places>(pieces: Given<P>): <M>(self: Figure<M, P>) => Figure<M, P>
  <M, P extends Type.Places>(self: Figure<M, P>, pieces: NoInfer<Given<P>>): Figure<M, P>
} = /* @__PURE__ */ Function.dual(2, <M, P extends Type.Places>(self: Figure<M, P>, pieces: Partial<Type.Pieces<P>>): Figure<M, P> => ({ ...self, pieces: { ...self.pieces, ...pieces } }))

/**
 * The model drawn as the figure: its parts found, its rules run, laid out, drawn and painted, by `Drawer.DEFAULT`. A
 * figure of a type with no look draws as the type does. Data-first, or in a pipe from the figure.
 *
 * @stability unstable
 * @category destructors
 * @since 0.1.0
 */
export const draw: {
  <M>(model: M, at?: Type.At): <P extends Type.Places>(self: Figure<M, P>) => Picture
  <M, P extends Type.Places>(self: Figure<M, P>, model: M, at?: Type.At): Picture
} = /* @__PURE__ */ Function.dual((args) => isFigure(args[0]), <M, P extends Type.Places>(self: Figure<M, P>, model: M, at?: Type.At): Picture => DEFAULT.draw(self, model, at))

// NOTE: the other way was `Drawer.DEFAULT.toType`, one type for a figure there and here. Then a page that makes a
// type of a figure and draws it as any type, as effect-diagram/formats does, would load the whole drawer, its checks
// among it: 3,970 bytes more on `./formats`. To take it, return `DEFAULT.toType(self)`.
/**
 * The figure as a type: its type's name, title, check, words, count and steps, and a draw that is the figure's, so
 * what draws any type, a still, `Format.render` or a board, draws the model with the figure's look and with the
 * host's choices its draw is given, as `Drawer.DEFAULT` draws it, the same type for the same figure. Its stages are
 * the figure's, and so are its forms, which the stages take from the look, the host and the type in turn, so it
 * gives none of either of its own, and it gives no placement (`place`), as its type's would leave the look's layout
 * options and forms out. A drawer's `toType` gives the figure drawn with that drawer's host.
 *
 * @stability unstable
 * @category conversions
 * @since 0.1.0
 */
export const toType = <M, P extends Type.Places>(self: Figure<M, P>): Type.Type<M> => typeIn(TYPES, self)

/**
 * Each of the figure's five stages' values over the model, or the errors its type's check finds in it, which keep it
 * from being drawn, by `Drawer.DEFAULT`. Data-first, or in a pipe from the figure.
 *
 * @stability unstable
 * @category destructors
 * @since 0.1.0
 */
export const stages: {
  <M>(model: M, at?: Type.At): <P extends Type.Places>(self: Figure<M, P>) => Result.Result<Staged, InvalidDiagram>
  <M, P extends Type.Places>(self: Figure<M, P>, model: M, at?: Type.At): Result.Result<Staged, InvalidDiagram>
} = /* @__PURE__ */ Function.dual((args) => isFigure(args[0]), <M, P extends Type.Places>(self: Figure<M, P>, model: M, at?: Type.At): Result.Result<Staged, InvalidDiagram> => DEFAULT.stages(self, model, at))

/**
 * The anchors of the figure's layout over the model, each a point a note can name by its name, by `Drawer.DEFAULT`:
 * a chart's own, such as a pie's `center`, and the middle of each mark of a placement without paint (`Type.place`),
 * by its id, as a flowchart's `node:a`. Its stages are run to the layout and no further, so no piece is drawn and
 * nothing painted, in the form the call names or the room takes by the layout's size. None where its type gives no
 * layout. Data-first, or in a pipe from the figure.
 *
 * @stability unstable
 * @category destructors
 * @since 0.1.0
 */
export const anchors: {
  <M>(model: M, at?: Type.At): <P extends Type.Places>(self: Figure<M, P>) => Readonly<Record<string, Point>>
  <M, P extends Type.Places>(self: Figure<M, P>, model: M, at?: Type.At): Readonly<Record<string, Point>>
} = /* @__PURE__ */ Function.dual((args) => isFigure(args[0]), <M, P extends Type.Places>(self: Figure<M, P>, model: M, at?: Type.At): Readonly<Record<string, Point>> => DEFAULT.anchors(self, model, at))

/**
 * Everything wrong with the model and with its drawing as the figure: what its type's check finds, then, where that
 * holds no error, what the picture's checks find, a problem both find at one place said once, by `Drawer.DEFAULT`.
 * Data-first, or in a pipe from the figure.
 *
 * @stability unstable
 * @category destructors
 * @since 0.1.0
 */
export const check: {
  <M>(model: M, at?: Type.At): <P extends Type.Places>(self: Figure<M, P>) => ReadonlyArray<Problem>
  <M, P extends Type.Places>(self: Figure<M, P>, model: M, at?: Type.At): ReadonlyArray<Problem>
} = /* @__PURE__ */ Function.dual((args) => isFigure(args[0]), <M, P extends Type.Places>(self: Figure<M, P>, model: M, at?: Type.At): ReadonlyArray<Problem> => DEFAULT.check(self, model, at))
