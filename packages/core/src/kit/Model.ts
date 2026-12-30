/**
 * What a type's model is written with, as the built-in types write theirs: field shorthands over Effect's Schema
 * (optional keys, described strings, ranges, literals, references to parts), the parts most models share (sections,
 * groups, notes, a line's two ends), and `model`, the struct every diagram's model is.
 *
 * The filters (`range`, `minItems`, `uniqueStrings`) are one `Schema.makeFilter` each, carrying their JSON Schema and
 * Arbitrary constraints, so a model's JSON Schema says them and generated models keep them.
 *
 * @since 1.0.0
 */
import * as Part from "@effect-diagram/doc/Part"
import * as Order from "effect/Order"
import * as Schema from "effect/Schema"
import * as SchemaAST from "effect/SchemaAST"
import * as String from "effect/String"
import * as Diagram from "../Diagram.ts"

/** Decoded type of a schema, for nominal `export interface X extends M.Of<typeof _X> {}` declarations. */
export type Of<S extends Schema.Top> = S["Type"]

/** A description as an annotation: `schema.annotate(said("…"))`. */
export const said = (description: string) => ({ description })
/** An optional key: the field may be left out (`Schema.optionalKey`). */
export const opt = <S extends Schema.Top>(schema: S): Schema.optionalKey<S> => Schema.optionalKey(schema)
/** A record of strings by string, as a part's free-form attributes. */
export const StringMap = /*#__PURE__*/ Schema.Record(Schema.String, Schema.String)
/** An optional string field with no description (`optStr()`). */
export const str = /*#__PURE__*/ Schema.optionalKey(Schema.String)
/** An optional boolean field with no description (`optBool()`). */
export const bool = /*#__PURE__*/ Schema.optionalKey(Schema.Boolean)
/** An optional list of strings with no description (`optStrings()`). */
export const strs = /*#__PURE__*/ Schema.optionalKey(/*#__PURE__*/ Schema.Array(Schema.String))
/** An optional part id with no description (`optId()`). */
export const idOpt = /*#__PURE__*/ Schema.optionalKey(Part.Id)

const ann = <S extends Schema.Top & { readonly Rebuild: S }>(s: S, description?: string): S =>
  description === undefined ? s : s.annotate({ description })
const annKey = <S extends Schema.Top & { readonly Rebuild: S }>(s: S, description?: string): S =>
  description === undefined ? s : s.annotateKey({ description })

/** Where `range` keeps its ends on its check, for `bounds` to read back. */
const RANGE = "effect-diagram/range"

/** Numbers from `minimum` to `maximum` (when given), both included. */
export const range = (minimum: number, maximum?: number) =>
  Schema.makeFilter((n: number) => n >= minimum && (maximum === undefined || n <= maximum), {
    expected: maximum === undefined ? `a number from ${minimum}` : `a number from ${minimum} to ${maximum}`,
    toJsonSchema: () => (maximum === undefined ? { minimum } : { minimum, maximum }),
    arbitraryConstraint: { order: Order.Number, minimum, ...(maximum === undefined ? {} : { maximum }) },
    [RANGE]: { minimum, maximum }
  })

/** A `range` check's ends, as it keeps them. */
interface Ends {
  readonly minimum: number
  readonly maximum: number | undefined
}

/** Whether an annotation is a `range` check's ends. */
const isEnds = (u: unknown): u is Ends =>
  typeof u === "object" && u !== null && "minimum" in u && typeof u.minimum === "number"

/**
 * The ends of the `range` check among `ast`'s own checks, the last one when there are more: read off that check
 * wherever it sits, so a check after it (one that only bounds what is generated, say) does not hide them.
 */
const rangeOf = (ast: SchemaAST.AST): Ends | undefined => {
  let ends: Ends | undefined
  for (const check of ast.checks ?? []) {
    const at = check.annotations?.[RANGE]
    if (isEnds(at)) ends = at
  }
  return ends
}

/** The keys of `M` whose values are numbers. */
type NumberKey<M> = { [K in keyof M]-?: [Exclude<M[K], undefined>] extends [number] ? K : never }[keyof M] & string

/** A Mermaid front-matter number's options, as `num` takes them: its ends, the scale it is read at, its rounding. */
interface NumOptions {
  readonly min?: number
  readonly max?: number
  readonly scale?: number
  readonly round?: "floor" | "round"
}

/**
 * A Mermaid front-matter number's options (`num`'s) with its ends read from the `range` check on the field `key` of
 * `diagram`'s model, so a parser does not restate its field's range: each end divided by `o.scale`, `o`'s other
 * options kept. A field with no `range` check gives `o` as it is.
 */
export const bounds = <M>(
  diagram: { readonly schema: Schema.Top & { readonly Type: M } },
  key: NumberKey<M>,
  o: Omit<NumOptions, "min" | "max"> = {}
): NumOptions => {
  const ast = diagram.schema.ast
  for (const p of SchemaAST.isObjects(ast) ? ast.propertySignatures : []) {
    const ends = p.name === key ? rangeOf(p.type) : undefined
    if (ends === undefined) continue
    const scale = o.scale ?? 1
    return { ...o, min: ends.minimum / scale, ...(ends.maximum === undefined ? {} : { max: ends.maximum / scale }) }
  }
  return o
}

const isNonEmpty = /*#__PURE__*/ Schema.makeFilter((s: string) => s.length >= 1, {
  expected: "a non-empty string",
  toJsonSchema: () => ({ minLength: 1 }),
  arbitraryConstraint: { minLength: 1 }
})

/** Lists of at least `n` items. */
export const minItems = (n: number) =>
  Schema.makeFilter((a: ReadonlyArray<unknown>) => a.length >= n, {
    expected: `at least ${n} item${n === 1 ? "" : "s"}`,
    toJsonSchema: () => ({ minItems: n }),
    arbitraryConstraint: { minLength: n }
  })

/** Lists of strings with no value twice. */
export const uniqueStrings = /*#__PURE__*/ Schema.makeFilter(
  (a: ReadonlyArray<string>) => new Set(a).size === a.length,
  { expected: "distinct values", toJsonSchema: () => ({ uniqueItems: true }) }
)

/** A required string of at least one character, described by `d`. */
export const nonEmpty = (d?: string) => ann(Schema.String.check(isNonEmpty), d)
/** A required string, described by `d`. */
export const text = (d?: string) => ann(Schema.String, d)
/** An optional string, described by `d`; without one, `str`. */
export const optStr = (d?: string) => (d === undefined ? str : opt(ann(Schema.String, d)))
/** An optional boolean, described by `d`; without one, `bool`. */
export const optBool = (d?: string) => (d === undefined ? bool : opt(ann(Schema.Boolean, d)))
/** An optional list of strings, described by `d`; without one, `strs`. */
export const optStrings = (d?: string) => (d === undefined ? strs : opt(ann(Schema.Array(Schema.String), d)))
/** Required/optional `Part.Id`, described via `annotateKey` so `$defs.Id` is never duplicated. */
export const id = (d?: string) => annKey(Part.Id, d)
/** An optional part id, described on its key as `id` is; without a description, `idOpt`. */
export const optId = (d?: string) => (d === undefined ? idOpt : annKey(idOpt, d))
/**
 * An optional reference to a part of the collection `to` (or one of several), by id (`Part.ref`); `parent` marks
 * containment: the part sits inside the one it names.
 */
export const optRef = (to: string | ReadonlyArray<string>, parent?: true) =>
  opt(Part.ref(to, parent ? { parent } : undefined))
/** A required integer from `min` to `max` (when given), described by `d`. */
export const intRange = (min: number, max?: number, d?: string) => ann(Schema.Int.check(range(min, max)), d)
/** A required finite number from `min` to `max` (when given), described by `d`. */
export const numRange = (min: number, max?: number, d?: string) => ann(Schema.Finite.check(range(min, max)), d)
/** An optional size in pixels: a finite number from `min` to `max` (when given), described by `d`. */
export const px = (min: number, max?: number, d?: string) => opt(numRange(min, max, d))
/** An optional integer from `min` to `max` (when given), described by `d`. */
export const optInt = (min: number, max?: number, d?: string) => opt(intRange(min, max, d))
/** An optional choice of `literals`, described by `d`. */
export const optLit = <const L extends ReadonlyArray<SchemaAST.LiteralValue>>(literals: L, d?: string) =>
  opt(ann(Schema.Literals(literals), d))

/**
 * A struct named in the JSON Schema: `meta` is its identifier (its `$defs` name), or its identifier and a
 * description.
 */
export const struct = <F extends Schema.Struct.Fields>(
  fields: F,
  meta: string | readonly [identifier: string, description: string]
) =>
  Schema.Struct(fields).annotate(
    typeof meta === "string" ? { identifier: meta } : { identifier: meta[0], description: meta[1] }
  )
/** A line's two ends, `from` and `to`: references to parts of `to`'s collections, each marked as its end. */
export const ends = (to: string | ReadonlyArray<string>) => ({
  from: Part.ref(to, { end: "from" }),
  to: Part.ref(to, { end: "to" })
})
/** A section: an id and the name it shows, as a struct named `identifier`. */
export const section = (identifier: string, description: string) =>
  struct({ id: Part.Id, name: Schema.String }, [identifier, description])
/** A group's fields: its id, an optional label, and an optional parent group in `collection`. */
export const groupFields = (collection: string) => ({ id: Part.Id, label: str, parent: optRef(collection, true) })
/** A group of the collection `collection`, as a struct named `identifier` (`groupFields`). */
export const group = (collection: string, identifier: string, description?: string) =>
  struct(groupFields(collection), description === undefined ? identifier : [identifier, description])
/** A note's fields: its id, its text, and an optional reference to the part of `target` it is for. */
export const noteFields = (target: string | ReadonlyArray<string>) => ({
  id: Part.Id,
  text: Schema.String,
  for: optRef(target)
})
/** A note on a part of `target`, as a struct named `identifier` (`noteFields`). */
export const note = (target: string | ReadonlyArray<string>, identifier = "Note") =>
  struct(noteFields(target), identifier)

/**
 * A diagram's model: the fields every diagram has (`Diagram.fields`: a title, an accessible description, a look
 * override and layout settings) and the type's own, named and titled for its JSON Schema.
 */
export const model = <F extends Schema.Struct.Fields>(
  fields: F,
  meta: { readonly identifier: string; readonly title: string; readonly description?: string | undefined }
) => Schema.Struct({ ...Diagram.fields, ...fields }).annotate(meta)

/** A number whose commas part its thousands, as `Data.csv` has it: any other comma may be a decimal one (`1,5`). */
const THOUSANDS = /^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/

/** Parse a trimmed CSV cell, its thousands parted by `,` or not, as a finite number, keeping other text for Schema. */
export const csvNumber = (raw: string | undefined): number | string => {
  const cell = String.trim(raw ?? "")
  const n = Number(THOUSANDS.test(cell) ? String.replace(cell, /,/g, "") : cell)
  return cell !== "" && Number.isFinite(n) ? n : cell
}
