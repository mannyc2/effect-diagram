/**
 * Poses: partial states, each field an `Option`, laid over the rest by one `Reducer` made from Effect's own. A set
 * field wins; a field annotated additive adds. The empty pose is the reducer's identity, and `Struct.makeReducer`
 * keeps associativity, so poses compose the same however they are grouped. One pose blends into another field by field
 * (`blend`), a field one of them leaves unset to and from the rest's. The public `Pose` re-exports these.
 */
import { lerp } from "@effect-diagram/scene/Geometry"
import * as Array from "effect/Array"
import * as Combiner from "effect/Combiner"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import type * as Reducer from "effect/Reducer"
import * as Schema from "effect/Schema"
import * as SchemaAST from "effect/SchemaAST"
import * as Struct from "effect/Struct"
import { fromSchema, treeOf } from "./mix.ts"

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

/**
 * One pose a share of the way into another, over `rest`, what the two are laid over: exact at both ends, a share past
 * either held to it.
 */
export type Blend<S> = (rest: S, from: Pose<S>, to: Pose<S>, share: number) => Pose<S>

/** One field's blend, read off its Schema: its value where a pose leaves it unset, and its mix. */
interface Field {
  readonly key: string
  readonly unset: (rest: unknown) => unknown
  readonly mix: (a: unknown, b: unknown, t: number) => unknown
}

/** A pose's field, if it sets it: one the pose leaves out altogether (an optional field's) it doesn't. */
const setIn = (pose: object, key: string): Option.Option<unknown> => {
  const own: unknown = Reflect.get(pose, key)
  return Option.isOption(own) ? own : Option.none()
}

/** What an additive field adds: nothing, where it is unset. */
const nothing = (): number => 0

const fieldOf = (key: string, ast: SchemaAST.AST): Field => {
  const type = SchemaAST.toType(ast)
  const numeric = Predicate.isString(treeOf(type))
  // What a pose adds is no state of its own, so it is not held to the field's checks.
  if (SchemaAST.resolveAt<boolean>(ADDITIVE)(ast) === true && SchemaAST.isNumber(type)) {
    return {
      key,
      unset: nothing,
      mix: (a, b, t) => numeric && typeof a === "number" && typeof b === "number" ? lerp(a, b, t) : t < 0.5 ? a : b
    }
  }
  return { key, unset: (rest) => rest, mix: fromSchema(Schema.make<Schema.Codec<unknown, unknown>>(type)).mix }
}

/**
 * The blend a struct's Schema gives its poses, each field's read once, here. A field both poses set goes from the one's
 * value to the other's as the state's own blend takes it (`Mix.schema`); one only one of them sets goes from or to the
 * rest's, so laying the blend over `rest` never jumps; an additive one goes from or to adding nothing; one neither sets
 * stays unset, whatever lies under it showing through.
 */
export const blend = <Fields extends Schema.Struct.Fields>(
  schema: Schema.Struct<Fields>
): Blend<{ readonly [K in keyof Fields]: Fields[K]["Type"] }> => {
  const fields = Array.map(
    Record.toEntries<string, Schema.Constraint>(schema.fields),
    ([key, f]) => fieldOf(key, f.ast)
  )
  return (rest, from, to, share) => {
    if (!(share > 0)) return from
    if (share >= 1) return to
    const out: Record<string, Option.Option<unknown>> = {}
    for (const { key, mix, unset } of fields) {
      const a = setIn(from, key)
      const b = setIn(to, key)
      if (Option.isNone(a) && Option.isNone(b)) {
        out[key] = a
        continue
      }
      const under = unset(Reflect.get(rest, key))
      out[key] = Option.fromUndefinedOr(
        mix(Option.getOrElse(a, () => under), Option.getOrElse(b, () => under), share)
      )
    }
    // oxlint-disable-next-line typescript/consistent-type-assertions -- one option for each of the Schema's own fields, each of that field's values
    return out as Pose<{ readonly [K in keyof Fields]: Fields[K]["Type"] }>
  }
}
