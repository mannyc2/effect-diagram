/**
 * Poses: partial states, each field an `Option`, laid over the rest by one `Reducer` made from Effect's own. A set
 * field wins; a field annotated additive adds. The empty pose is the reducer's identity, and `Struct.makeReducer`
 * keeps associativity, so poses compose the same however they are grouped. The public `Pose` re-exports these.
 */
import * as Combiner from "effect/Combiner"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import type * as Reducer from "effect/Reducer"
import type * as Schema from "effect/Schema"
import * as SchemaAST from "effect/SchemaAST"
import * as Struct from "effect/Struct"

/** The annotation that makes a number of a pose add to the rest's (a lean) instead of replacing it. */
export const ADDITIVE = "effect-diagram/Pose/additive"

/** A partial state: each field set or not. */
export type Pose<S> = { readonly [K in keyof S]: Option.Option<S[K]> }

interface Some extends Struct.Lambda {
  <A>(self: A): Option.Option<A>
  readonly "~lambda.out": Option.Option<this["~lambda.in"]>
}

interface None extends Struct.Lambda {
  <A>(self: A): Option.Option<A>
  readonly "~lambda.out": Option.Option<this["~lambda.in"]>
}

interface Laid extends Struct.Lambda {
  <A>(self: Option.Option<A>): A
  readonly "~lambda.out": this["~lambda.in"] extends Option.Option<infer A> ? A : never
}

interface ReducerOf extends Struct.Lambda {
  <F extends Schema.Top>(self: F): Reducer.Reducer<Option.Option<F["Type"]>>
  readonly "~lambda.in": Schema.Top
  readonly "~lambda.out": Reducer.Reducer<Option.Option<this["~lambda.in"]["Type"]>>
}

const some = /*#__PURE__*/ Struct.lambda<Some>((a) => Option.some(a))
const none = /*#__PURE__*/ Struct.lambda<None>(() => Option.none())

/** A number adds to a number; anything else, the later one wins. */
const adds = /*#__PURE__*/ Combiner.make<unknown>((a, b) =>
  typeof a === "number" && typeof b === "number" ? Number.ReducerSum.combine(a, b) : b
)

const reducerOf = /*#__PURE__*/ Struct.lambda<ReducerOf>((field) =>
  SchemaAST.resolveAt<boolean>(ADDITIVE)(field.ast) === true
    ? Option.makeReducer(adds)
    : Option.makeReducer(Combiner.last())
)

/** Every field of a state, set: what the rest is as a pose. */
export const of = <S extends object>(state: S): Pose<S> => Struct.map(state, some)

/** The pose that sets nothing: the reducer's identity. */
export const empty = <S extends object>(rest: S): Pose<S> => Struct.map(rest, none)

/** A pose setting the fields given, over a state's fields. */
export const make = <S extends object>(rest: S, fields: Partial<S>): Pose<S> => ({
  ...Struct.map(rest, none),
  ...Struct.map(fields, some)
})

/** The reducer a struct's Schema gives its poses: the last set field wins, a field annotated additive adds. */
export const reducer = <Fields extends Schema.Struct.Fields>(
  schema: Schema.Struct<Fields>
): Reducer.Reducer<{ readonly [K in keyof Fields]: Option.Option<Fields[K]["Type"]> }> =>
  Struct.makeReducer<{ readonly [K in keyof Fields]: Option.Option<Fields[K]["Type"]> }>(
    Struct.map(schema.fields, reducerOf)
  )

/** The rest with the poses laid over it in order: each set field of a later pose wins, an additive one adds. */
export const resolve = <S extends object>(reducer: Reducer.Reducer<Pose<S>>, rest: S, poses: Iterable<Pose<S>>): S => {
  const laid = reducer.combineAll([of(rest), ...poses])
  return { ...rest, ...Struct.map(laid, Struct.lambda<Laid>((o) => Option.getOrUndefined(o))) }
}
