/**
 * The look a figure adds to its type, which is also what an agent writes beside a model: a type's layout options,
 * rules, guides, named selections, the order of each part's instances, and its forms by room, each a look of the
 * rest that holds in some rooms. One Schema serves both, decoded under
 * `onExcessProperty: "error"` so a misspelt key fails with the names listed, and `schemaOf` gives one type's, its
 * parts and its layout options its own. One `Reducer` merges looks, a rule for each key, so a preset of a preset is
 * the same look however it is grouped, and an undefined key or option erases nothing.
 *
 * @since 0.1.0
 */
import { Array as Arr, Combiner, Function, Predicate, Record as Rec, type Reducer as R, Schema, Struct, UndefinedOr } from "effect"
import { formOf } from "../internal/model/FormSchema.ts"
import * as Guide from "./Guide.ts"
import * as Part from "./Part.ts"
import * as Rule from "./Rule.ts"
import * as Selector from "./Selector.ts"

/**
 * Any type's layout options, by name: `schemaOf` takes a type's own.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Layout = Schema.Record(Schema.String, Schema.Unknown)

/**
 * The type of layout options.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Layout = typeof Layout.Type

/**
 * The order of each part's instances, by the part's name: the fields to sort them by, in turn, or undefined, which
 * says nothing.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Sort = Schema.Record(Schema.String, Schema.UndefinedOr(Part.Sort))

/**
 * The type of a look's sort.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Sort = typeof Sort.Type

const lookOf = <L, G, GE, S>(
  layout: Schema.Codec<L, unknown>,
  rule: Schema.Codec<Rule.Rule>,
  guides: Schema.Codec<G, GE>,
  selections: Schema.Codec<Rule.Selections>,
  sort: Schema.Codec<S>
) => {
  const fields = {
    layout: Schema.optional(layout.annotate({ description: "The type's layout options" })),
    rules: Schema.optional(Schema.Array(rule).annotate({ description: "Rules, each later one winning channel by channel" })),
    guides: Schema.optional(guides),
    selections: Schema.optional(selections.annotate({ description: "Selections by name, which a rule's when names" })),
    sort: Schema.optional(sort.annotate({ description: "The fields each part's instances are sorted by, by part" }))
  }
  const set = Schema.Struct(fields).annotate({ title: "Set", description: "What a form sets over the figure's look: layout options, rules, guides, selections and sort" })
  return Schema.Struct({
    ...fields,
    forms: Schema.optional(Schema.Array(formOf(set)).annotate({ description: "Forms by room, in order: the first that holds and fits the room is drawn" }))
  }).annotate({ title: "Look", description: "What a figure adds to its type: layout options, rules, guides, selections, sort and forms" })
}

/**
 * Any type's look.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Look = lookOf(Layout, Rule.Rule, Guide.Guides, Rule.Selections, Sort)

/**
 * The type of a look: each key may be left out, or undefined, which says nothing.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Look = typeof Look.Type

/**
 * A look as an agent writes it: a guide may be `false`.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Encoded = typeof Look.Encoded

/**
 * A look without forms: what a form sets over the figure's look.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Set = Omit<Look, "forms">

/**
 * One type's look: rules, notes and selections over its parts, a sort by its parts' fields, its layout options, and
 * forms that each set such a look, so a misspelt part, field or option fails to decode, under
 * `onExcessProperty: "error"`, with the names listed, in a form's `set` as in the look.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const schemaOf = (parts: Part.Parts, layout: Schema.Codec<Layout, unknown>): Schema.Codec<Look, Encoded> => {
  const select = Selector.schemaOf(parts)
  const by = (part: Part.Part) => Schema.optionalKey(Schema.Array(Schema.Struct({ by: Schema.Literals(part.fields), desc: Schema.optional(Schema.Boolean) })))
  return lookOf(
    layout,
    Rule.schemaOf(parts),
    Guide.schemaOf(parts),
    Schema.Record(Schema.String, Rule.Selection.mapFields(Struct.assign({ select }))),
    Schema.Struct(Object.fromEntries(Object.values(parts).map((part) => [part.name, by(part)])))
  )
}

/** The later's defined fields over the earlier's: undefined erases nothing. */
const assign = <A extends object>(self: A, that: A): A => {
  const out = { ...self }
  for (const [key, value] of Object.entries(that)) if (value !== undefined) Object.assign(out, { [key]: value })
  return out
}

/** A record merged key by key, the later value winning where it says one. */
const byKey = <A extends object>(): R.Reducer<A | undefined> => UndefinedOr.makeReducer(Combiner.make<A>(assign))

/** A list added to in order. */
const added = <A>(): R.Reducer<ReadonlyArray<A> | undefined> => UndefinedOr.makeReducer(Arr.getReadonlyReducerConcat<A>())

/** A value the later one replaces whole where it says one. */
const replaced = <A>(): R.Reducer<A | undefined> => UndefinedOr.makeReducer(Combiner.make<A>((_, that) => that))

/** A record merged name by name, the later value replacing the earlier where it says one. */
const byName = <A>(): R.Reducer<Readonly<Record<string, A>> | undefined> =>
  UndefinedOr.makeReducer(Rec.makeReducerUnion<string, A>(Combiner.make<A>((self, that) => (that === undefined ? self : that))))

/**
 * A reducer for each key of a look, none left out: a key without one fails to compile, where `Struct.makeReducer`
 * alone would drop it from every merge.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Reducers = { readonly [K in keyof Look]-?: R.Reducer<Look[K]> }

const guides: R.Reducer<Guide.Guides> = Struct.makeReducer<Guide.Guides>(
  { title: byKey(), legend: byKey(), label: byKey(), notes: added() },
  { omitKeyWhen: Predicate.isUndefined }
)

const reducers: Reducers = {
  layout: byKey(),
  rules: added(),
  guides: UndefinedOr.makeReducer(guides),
  selections: byName(),
  sort: byName(),
  forms: replaced()
}

/**
 * The one rule looks merge by: layout options one by one, the later winning; rules and notes added in order; guides
 * guide by guide and field by field, so a hidden guide stays hidden unless a later one says `shown: true`; a
 * selection, or a part's sort, replaced by a later one of its name; and forms, a later list replacing the earlier
 * whole, since a form is chosen by its place in its list. An undefined key, option or field erases nothing.
 *
 * @stability unstable
 * @category instances
 * @since 0.1.0
 */
export const Reducer: R.Reducer<Look> = Struct.makeReducer<Look>(reducers, { omitKeyWhen: Predicate.isUndefined })

/**
 * The look that adds nothing: `combine` with it on either side gives the other.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const empty: Look = Reducer.initialValue

/**
 * The look, with a later one merged over it by `Reducer`. Data-first or in a pipe.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const combine: {
  (that: Look): (self: Look) => Look
  (self: Look, that: Look): Look
} = /* @__PURE__ */ Function.dual(2, (self: Look, that: Look): Look => Reducer.combine(self, that))

/**
 * Looks merged in order, each later one over those before, from `empty`.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const combineAll = (looks: Iterable<Look>): Look => Reducer.combineAll(looks)
