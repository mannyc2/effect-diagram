/**
 * A panel of a type's look, built from the look's Schema (`Figure.lookOf`): a row for each layout option and each
 * guide's setting, with its group, its label, its line of help and the control that sets it, a range between the
 * Schema's least and most, a toggle, a choice of the Schema's words or a text. What a reader sets is a look, read
 * (`valueOf`) and written (`set`) as data, so a page copies it out as JSON and a figure draws it. A row moved off its
 * type's default is one the look sets (`isMoved`).
 *
 * @since 0.1.0
 */
import { Predicate, Schema, SchemaAST } from "effect"
import * as Look from "../model/Look.ts"
import * as Figure from "./Figure.ts"

/**
 * How a row is set: a number between the Schema's least and most, where it gives them; a toggle; one of the Schema's
 * words; or any words.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Control =
  | Readonly<{ _tag: "Number"; min: number | undefined; max: number | undefined }>
  | Readonly<{ _tag: "Toggle" }>
  | Readonly<{ _tag: "Choice"; choices: ReadonlyArray<string> }>
  | Readonly<{ _tag: "Text" }>

/**
 * A row of the panel: where its value sits in the look, the group it's shown under, its label, its line of help from
 * the Schema's description, and its control.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Row = Readonly<{ key: ReadonlyArray<string>; group: string; label: string; help: string; control: Control }>

/** The parts of the look a panel sets: its layout options and its guides. */
const SETTINGS = ["layout", "guides"] as const

const unwrap = (ast: SchemaAST.AST): SchemaAST.AST => (SchemaAST.isSuspend(ast) ? unwrap(ast.thunk()) : ast)

const nonNullish = (ast: SchemaAST.Union): ReadonlyArray<SchemaAST.AST> =>
  ast.types.map(unwrap).filter((each) => !SchemaAST.isUndefined(each) && !SchemaAST.isNull(each))

/** An AST node's string-keyed properties, where it is an object Schema. */
const fieldsOf = (ast: SchemaAST.Objects): ReadonlyArray<readonly [string, SchemaAST.AST]> =>
  ast.propertySignatures.flatMap((prop) => (typeof prop.name === "string" ? [[prop.name, prop.type] as const] : []))

/** An AST node's object record, where it is one or one of its union choices is. */
const recordOf = (raw: SchemaAST.AST): SchemaAST.Objects | undefined => {
  const ast = unwrap(raw)
  if (SchemaAST.isObjects(ast) && ast.propertySignatures.length > 0) return ast
  if (SchemaAST.isUnion(ast)) return nonNullish(ast).map(recordOf).find(Predicate.isNotUndefined)
  return undefined
}

/** A name as words, its first letter capital: `labelAt` is "Label at". */
const labelOf = (name: string): string => {
  const words = name.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** All leaf checks on a Schema AST, flattening nested FilterGroups. */
const checksOf = (checks: ReadonlyArray<SchemaAST.Check<unknown>> | undefined): ReadonlyArray<SchemaAST.Filter<unknown>> =>
  (checks ?? []).flatMap((check) => (check._tag === "FilterGroup" ? checksOf(check.checks) : [check]))

/** Numeric minimum/maximum bounds from a number AST's checks. */
const boundsOf = (ast: SchemaAST.Number): Readonly<{ min: number | undefined; max: number | undefined }> => {
  let min: number | undefined
  let max: number | undefined
  for (const check of checksOf(ast.checks)) {
    const constraint = check.annotations?.["arbitraryConstraint"]
    if (!Predicate.isObject(constraint)) continue
    if (Predicate.isNumber(constraint["minimum"])) min = min === undefined ? constraint["minimum"] : Math.max(min, constraint["minimum"])
    if (Predicate.isNumber(constraint["maximum"])) max = max === undefined ? constraint["maximum"] : Math.min(max, constraint["maximum"])
  }
  return { min, max }
}

/** How a leaf AST is set, by its type; none for a list or a record, which a row doesn't set. */
const controlOf = (raw: SchemaAST.AST): Control | undefined => {
  const ast = unwrap(raw)
  if (SchemaAST.isNumber(ast)) return { _tag: "Number", ...boundsOf(ast) }
  if (SchemaAST.isBoolean(ast)) return { _tag: "Toggle" }
  if (SchemaAST.isString(ast)) return { _tag: "Text" }
  if (SchemaAST.isLiteral(ast) && typeof ast.literal === "string") return { _tag: "Choice", choices: [ast.literal] }
  if (SchemaAST.isUnion(ast)) {
    const own = nonNullish(ast)
    const literals = own.flatMap((each) => (SchemaAST.isLiteral(each) && typeof each.literal === "string" ? [each.literal] : []))
    if (own.length > 0 && literals.length === own.length) return { _tag: "Choice", choices: literals }
    return own.length === 1 && own[0] !== undefined ? controlOf(own[0]) : undefined
  }
  return undefined
}

/** A leaf's line of help: its own description (including key context or check annotations), or that of its non-nullish choice. */
const helpOf = (raw: SchemaAST.AST): string => {
  const ast = unwrap(raw)
  const own = SchemaAST.resolveDescription(ast) ?? (Predicate.isString(ast.context?.annotations?.["description"]) ? ast.context.annotations["description"] : undefined)
  if (own !== undefined) return own
  if (SchemaAST.isUnion(ast)) return nonNullish(ast).map(helpOf).find((text) => text !== "") ?? ""
  return ""
}

/** The rows under a record AST, each leaf a row and each record in it a group of its own. */
const rowsIn = (record: SchemaAST.Objects, key: ReadonlyArray<string>, group: string): ReadonlyArray<Row> =>
  fieldsOf(record).flatMap(([name, ast]) => {
    const inner = recordOf(ast)
    if (inner !== undefined) return rowsIn(inner, [...key, name], SchemaAST.resolveTitle(inner) ?? labelOf(name))
    const control = controlOf(ast)
    return control === undefined ? [] : [{ key: [...key, name], group, label: labelOf(name), help: helpOf(ast), control }]
  })

/**
 * The panel of a type's look, from its module: a row for each of its layout options and each setting of each guide,
 * in the Schema's order. A type whose layout gives no options has the guides' rows alone.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const rows = (module: Parameters<typeof Figure.lookOf>[0]): ReadonlyArray<Row> => {
  const look = recordOf(Figure.lookOf(module).ast)
  const fields = new Map(look === undefined ? [] : fieldsOf(look))
  return SETTINGS.flatMap((name) => {
    const field = fields.get(name)
    const record = field === undefined ? undefined : recordOf(field)
    return record === undefined ? [] : rowsIn(record, [name], SchemaAST.resolveTitle(record) ?? labelOf(name))
  })
}

/** What sits at a path in a value, where each step of it is a record. */
const at = (value: unknown, key: ReadonlyArray<string>): unknown =>
  key.reduce<unknown>((inside, name) => (Predicate.isObject(inside) ? inside[name] : undefined), value)

/**
 * What the look sets a row to, where it sets it. A guide written `false` is read as one whose `shown` is false.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const valueOf = (look: Look.Look, row: Row): unknown => at(look, row.key)

/**
 * Whether the look moves a row off its type's default, by setting it.
 *
 * @stability unstable
 * @category predicates
 * @since 0.1.0
 */
export const isMoved = (look: Look.Look, row: Row): boolean => valueOf(look, row) !== undefined

/** A record with one value at a path set, each record on the way copied, and one left empty taken out. */
const setAt = (value: unknown, key: ReadonlyArray<string>, to: unknown): unknown => {
  const [name, ...rest] = key
  if (name === undefined) return to
  const own: Record<string, unknown> = Predicate.isObject(value) ? { ...value } : {}
  const next = setAt(own[name], rest, to)
  if (next === undefined || (Predicate.isObject(next) && Object.keys(next).length === 0)) delete own[name]
  else own[name] = next
  return own
}

const isLook = Schema.is(Look.Look)

/**
 * The look with a row set to a value, or, given undefined, back to its type's default. A value no look takes there
 * leaves the look as it was.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const set = (look: Look.Look, row: Row, value: unknown): Look.Look => {
  const next = setAt(look, row.key, value)
  return isLook(next) ? next : look
}
