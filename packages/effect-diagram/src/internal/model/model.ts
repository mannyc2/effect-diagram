/**
 * Shared Schema building blocks for the 33 diagram models: lightweight numeric, string and array filters (one
 * `makeFilter` each, carrying JSON Schema and Arbitrary metadata without pulling Effect's larger combinators),
 * optional field shorthands, and repeated part fragments (`struct`, `section`, `group`, `note`, `ends`, `model`).
 *
 * @since 1.0.0
 */
import * as Order from "effect/Order"
import * as Schema from "effect/Schema"
import type * as SchemaAST from "effect/SchemaAST"
import * as Diagram from "../../Diagram.ts"
import * as Part from "../../Part.ts"

/** Decoded type of a schema, for nominal `export interface X extends M.Of<typeof _X> {}` declarations. */
export type Of<S extends Schema.Top> = S["Type"]

export const said = (description: string) => ({ description })
export const opt = <S extends Schema.Top>(schema: S): Schema.optionalKey<S> => Schema.optionalKey(schema)
export const StringMap = /*#__PURE__*/ Schema.Record(Schema.String, Schema.String)
export const str = /*#__PURE__*/ Schema.optionalKey(Schema.String)
export const bool = /*#__PURE__*/ Schema.optionalKey(Schema.Boolean)
export const strs = /*#__PURE__*/ Schema.optionalKey(/*#__PURE__*/ Schema.Array(Schema.String))
export const idOpt = /*#__PURE__*/ Schema.optionalKey(Part.Id)

const ann = <S extends Schema.Top & { readonly Rebuild: S }>(s: S, description?: string): S =>
  description === undefined ? s : s.annotate({ description })
const annKey = <S extends Schema.Top & { readonly Rebuild: S }>(s: S, description?: string): S =>
  description === undefined ? s : s.annotateKey({ description })

/** Numbers from `minimum` to `maximum` (when given), both included. */
export const range = (minimum: number, maximum?: number) =>
  Schema.makeFilter((n: number) => n >= minimum && (maximum === undefined || n <= maximum), {
    expected: maximum === undefined ? `a number from ${minimum}` : `a number from ${minimum} to ${maximum}`,
    toJsonSchema: () => (maximum === undefined ? { minimum } : { minimum, maximum }),
    arbitraryConstraint: { order: Order.Number, minimum, ...(maximum === undefined ? {} : { maximum }) }
  })

const isNonEmpty = /*#__PURE__*/ Schema.makeFilter((s: string) => s.length >= 1, {
  expected: "a non-empty string",
  toJsonSchema: () => ({ minLength: 1 }),
  arbitraryConstraint: { minLength: 1 }
})

export const minItems = (n: number) =>
  Schema.makeFilter((a: ReadonlyArray<unknown>) => a.length >= n, {
    expected: `at least ${n} item${n === 1 ? "" : "s"}`,
    toJsonSchema: () => ({ minItems: n }),
    arbitraryConstraint: { minLength: n }
  })

export const uniqueStrings = /*#__PURE__*/ Schema.makeFilter(
  (a: ReadonlyArray<string>) => new Set(a).size === a.length,
  { expected: "distinct values", toJsonSchema: () => ({ uniqueItems: true }) }
)

export const nonEmpty = (d?: string) => ann(Schema.String.check(isNonEmpty), d)
export const text = (d?: string) => ann(Schema.String, d)
export const optStr = (d?: string) => (d === undefined ? str : opt(ann(Schema.String, d)))
export const optBool = (d?: string) => (d === undefined ? bool : opt(ann(Schema.Boolean, d)))
export const optStrings = (d?: string) => (d === undefined ? strs : opt(ann(Schema.Array(Schema.String), d)))
/** Required/optional `Part.Id`, described via `annotateKey` so `$defs.Id` is never duplicated. */
export const id = (d?: string) => annKey(Part.Id, d)
export const optId = (d?: string) => (d === undefined ? idOpt : annKey(idOpt, d))
export const optRef = (to: string | ReadonlyArray<string>, parent?: true) =>
  opt(Part.ref(to, parent ? { parent } : undefined))
export const intRange = (min: number, max?: number, d?: string) => ann(Schema.Int.check(range(min, max)), d)
export const numRange = (min: number, max?: number, d?: string) => ann(Schema.Finite.check(range(min, max)), d)
export const px = (min: number, max?: number, d?: string) => opt(numRange(min, max, d))
export const optInt = (min: number, max?: number, d?: string) => opt(intRange(min, max, d))
export const optLit = <const L extends ReadonlyArray<SchemaAST.LiteralValue>>(literals: L, d?: string) =>
  opt(ann(Schema.Literals(literals), d))

export const struct = <F extends Schema.Struct.Fields>(
  fields: F,
  meta: string | readonly [identifier: string, description: string]
) =>
  Schema.Struct(fields).annotate(
    typeof meta === "string" ? { identifier: meta } : { identifier: meta[0], description: meta[1] }
  )
export const ends = (to: string | ReadonlyArray<string>) => ({
  from: Part.ref(to, { end: "from" }),
  to: Part.ref(to, { end: "to" })
})
export const section = (identifier: string, description: string) =>
  struct({ id: Part.Id, name: Schema.String }, [identifier, description])
export const groupFields = (collection: string) => ({ id: Part.Id, label: str, parent: optRef(collection, true) })
export const group = (collection: string, identifier: string, description?: string) =>
  struct(groupFields(collection), description === undefined ? identifier : [identifier, description])
export const noteFields = (target: string | ReadonlyArray<string>) => ({
  id: Part.Id,
  text: Schema.String,
  for: optRef(target)
})
export const note = (target: string | ReadonlyArray<string>, identifier = "Note") =>
  struct(noteFields(target), identifier)

export const model = <F extends Schema.Struct.Fields>(
  fields: F,
  meta: { readonly identifier: string; readonly title: string; readonly description?: string | undefined }
) => Schema.Struct({ ...Diagram.fields, ...fields }).annotate(meta)

/** Parse a trimmed CSV cell with optional `,` separators as a finite number, keeping invalid text for Schema. */
export const csvNumber = (raw: string | undefined): number | string => {
  const cell = (raw ?? "").trim()
  const n = Number(cell.replace(/,/g, ""))
  return cell !== "" && Number.isFinite(n) ? n : cell
}
