/**
 * One selector over parts, for rules, notes, selections, drags and cues: the JSON an agent writes. A part's name picks
 * every instance of it, a list picks what any of its selectors picks, and a record picks by part: every instance
 * (`true`), a key or keys, or tests of its fields, each a value, any of some values, or a range. A record's `and`
 * keeps what each of its selectors picks too, and its `not` takes out what that picks, so `{ node: true, not: { node:
 * "b" } }` is every node but b. Its meaning is Predicate's, compiled once by `toPredicate`, and `schemaOf` gives one
 * type's selector, its part names and each part's fields as literals.
 *
 * @since 0.1.0
 */
import { Function, Schema } from "effect"
import { find, toPredicate } from "../internal/model/Picks.ts"
import type { Mark, Picture } from "./Mark.ts"
import * as Part from "./Part.ts"

export { toPredicate } from "../internal/model/Picks.ts"

/**
 * A key of an instance, or a value of one of its fields.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Key = string | number

/**
 * The numbers a field's value is in: less than, at most, more than, at least.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Range = Readonly<{ lt?: number | undefined; lte?: number | undefined; gt?: number | undefined; gte?: number | undefined }>

/**
 * Tests of an instance's fields, by name: a value it must have, any of some values, or a range.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Test = Readonly<Record<string, Key | ReadonlyArray<Key> | Range>>

/**
 * What a record picks of one part: every instance, the instance of a key, of any of some keys, or those whose fields
 * pass a test.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Pick = true | Key | ReadonlyArray<Key> | Test

/**
 * A record of parts, by name, to what it picks of each, with `and`, selectors whose picks it keeps, and `not`, one
 * whose picks it takes out. With no part named, it starts from every instance where it has `and` or `not`, and
 * picks nothing where it has neither.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export interface ByPart {
  readonly not?: Selector | undefined
  readonly and?: ReadonlyArray<Selector> | undefined
  readonly [part: string]: Pick | Selector | ReadonlyArray<Selector> | undefined
}

/**
 * A selector: a part's name, a list of selectors, or a record by part. `"slice"`, `["node", "edge"]`,
 * `{ slice: "Bought" }`, `{ bar: { category: "Q3" } }`, `{ node: true, not: { node: "b" } }`.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Selector = string | ReadonlyArray<Selector> | ByPart

const KeySchema = Schema.Union([Schema.String, Schema.Finite])
const RangeSchema = Schema.Struct({
  lt: Schema.optionalKey(Schema.Finite),
  lte: Schema.optionalKey(Schema.Finite),
  gt: Schema.optionalKey(Schema.Finite),
  gte: Schema.optionalKey(Schema.Finite)
})
const FieldTest = Schema.Union([KeySchema, Schema.Array(KeySchema), RangeSchema])

// A record's part names: any key but `and` and `not`, which a record's rest would read too, since a rest reads every
// key whose own Schema it fits.
const PartName = Schema.String.check(Schema.makeFilter((key: string) => key !== "not" && key !== "and"))

/**
 * Any type's selector, its part names and fields as strings.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Selector: Schema.Codec<Selector> = Schema.Union([
  Schema.String,
  Schema.Array(Schema.suspend((): Schema.Codec<Selector> => Selector)),
  Schema.StructWithRest(
    Schema.Struct({
      not: Schema.optionalKey(Schema.suspend((): Schema.Codec<Selector> => Selector)),
      and: Schema.optionalKey(Schema.Array(Schema.suspend((): Schema.Codec<Selector> => Selector)))
    }),
    [Schema.Record(PartName, Schema.Union([Schema.Literal(true), KeySchema, Schema.Array(KeySchema), Schema.Record(Schema.String, FieldTest)]))]
  )
])

/**
 * One type's selector: its part names as literals, and each part's fields, so a misspelt part or field fails to
 * decode, under `onExcessProperty: "error"`, with the names listed.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const schemaOf = (parts: Part.Parts): Schema.Codec<Selector> => {
  const pickOf = (part: Part.Part) =>
    Schema.optionalKey(
      Schema.Union([
        Schema.Literal(true),
        KeySchema,
        Schema.Array(KeySchema),
        Schema.Struct(Object.fromEntries(part.fields.map((field) => [field, Schema.optionalKey(FieldTest)])))
      ])
    )
  const own: Schema.Codec<Selector> = Schema.Union([
    Part.Name(parts),
    Schema.Array(Schema.suspend(() => own)),
    Schema.Struct({
      not: Schema.optionalKey(Schema.suspend(() => own)),
      and: Schema.optionalKey(Schema.Array(Schema.suspend(() => own))),
      ...Object.fromEntries(Object.values(parts).map((part) => [part.name, pickOf(part)]))
    })
  ])
  return own
}

/**
 * Every instance of a part.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const every = (part: string): Selector => part

/**
 * The instances of a part with any of the keys given.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const keyed = (part: string, ...keys: ReadonlyArray<Key>): Selector => ({ [part]: keys })

/**
 * The instances of a part whose fields pass the test.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const where = (part: string, test: Test): Selector => ({ [part]: test })

/**
 * What any of the selectors picks.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const or = (...selectors: ReadonlyArray<Selector>): Selector => selectors

/**
 * What every one of the selectors picks.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const and = (...selectors: ReadonlyArray<Selector>): Selector => ({ and: selectors })

/**
 * Every instance the selector doesn't pick.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const not = (self: Selector): Selector => ({ not: self })

type Instance = Part.Instance

/**
 * The marks of a picture that fall in an instance the selector picks, given the model's instances: what a camera
 * frames for that selector.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const marks: {
  (selector: Selector, instances: ReadonlyArray<Instance>): (picture: Picture) => ReadonlyArray<Mark>
  (picture: Picture, selector: Selector, instances: ReadonlyArray<Instance>): ReadonlyArray<Mark>
} = /* @__PURE__ */ Function.dual(3, (picture: Picture, selector: Selector, instances: ReadonlyArray<Instance>): ReadonlyArray<Mark> => {
  const picks = toPredicate(selector)
  const owner = find(instances)
  return picture.marks.filter((mark) => {
    const instance = owner(mark.of)
    return instance !== undefined && picks(instance)
  })
})
