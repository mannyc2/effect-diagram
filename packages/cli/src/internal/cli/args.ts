/**
 * A verb's Schema as flags (read off the Schema AST, so the CLI, MCP and the TypeScript API never drift), and its
 * arguments and flags read back: diagram files as inputs, JSON flags inline or from a file, and the answer as JSON.
 */
import * as Agent from "@effect-diagram/agent/Agent"
import type * as Problem from "@effect-diagram/doc/Problem"
import * as Look from "@effect-diagram/scene/Look"
import * as Array from "effect/Array"
import * as Flag from "effect/cli/Flag"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as SchemaAST from "effect/SchemaAST"
import * as String from "effect/String"
import type { Given, Read } from "./cliTypes.ts"
import { parse, pretty, readDiagram } from "./files.ts"
import { sayAt } from "./said.ts"

/** A field of a verb's Schema, by its key. */
export type FieldEntry = readonly [string, { readonly ast: SchemaAST.AST }]

/** A field's own schema: an optional field's is a union with `undefined`. */
const own = (ast: SchemaAST.AST): SchemaAST.AST =>
  SchemaAST.isUnion(ast) && Array.some(ast.types, SchemaAST.isUndefined)
    ? Option.getOrElse(Array.findFirst(ast.types, (t) => !SchemaAST.isUndefined(t)), () => ast)
    : ast
const choices = (ast: SchemaAST.AST): ReadonlyArray<string> | undefined =>
  SchemaAST.isUnion(ast) && Array.every(ast.types, SchemaAST.isLiteral)
    ? Array.map(ast.types, (t) => globalThis.String(t.literal))
    : undefined
const isJson = (ast: SchemaAST.AST): boolean =>
  !SchemaAST.isString(ast) && !SchemaAST.isNumber(ast) && choices(ast) === undefined
const isNumberArray = (ast: SchemaAST.AST): boolean =>
  SchemaAST.isArrays(ast) && ast.rest.length === 1 && ast.rest[0] !== undefined && SchemaAST.isNumber(ast.rest[0])

/** A Schema field as a flag: strings, numbers and choices as they are; anything else JSON, inline or in a file. */
export const flagOf = (name: string, field: { readonly ast: SchemaAST.AST }): Flag.Flag<Option.Option<unknown>> => {
  const ast = own(field.ast)
  const literals = choices(ast)
  const flag: Flag.Flag<unknown> = SchemaAST.isNumber(ast)
    ? Flag.Finite(name)
    : literals !== undefined
    ? Flag.Literals(name, literals)
    : isJson(ast)
    ? Flag.withMetavar(Flag.String(name), "json")
    : Flag.String(name)
  const described = Flag.withDescription(
    flag,
    SchemaAST.resolveDescription(field.ast) ?? SchemaAST.resolveDescription(ast) ?? name
  )
  // A field the Schema requires is a flag the command requires.
  return SchemaAST.isOptional(field.ast) ? Flag.optional(described) : Flag.map(described, Option.some)
}

const FINITE_TOKEN = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/
const isNumberList = (text: string): boolean =>
  Array.every(String.split(text, ","), (s) => FINITE_TOKEN.test(String.trim(s)))
/** Whether a JSON flag's value is inline (`[...]`/`{...}`, or a number list when the flag is `number[]`). */
const isInline = (text: string, numArray: boolean): boolean => /^\s*[[{]/.test(text) || (numArray && isNumberList(text))
/** A JSON flag's value: inline JSON, a number list for numeric array flags, or a JSON file path. */
const jsonOf = /*#__PURE__*/ Effect.fnUntraced(function*(text: string, numArray: boolean) {
  if (!isInline(text, numArray)) return yield* parse(yield* (yield* FileSystem.FileSystem).readFileString(text))
  return yield* parse(/^\s*[[{]/.test(text) ? text : `[${text}]`)
})

/** A `--look` value: a look override, whose fields it doesn't know fail it. */
const decodeLook = /*#__PURE__*/ Schema.decodeUnknownEffect(Look.OverrideSchema, { onExcessProperty: "error" })

/** An optional flag's value as text, when given. */
export const some = (value: unknown): string | undefined =>
  Option.isOption(value) && Option.isSome(value) ? globalThis.String(value.value) : undefined

/**
 * Reads a verb invocation's diagram files and flag values into the verb's raw params, each failure said with the file
 * or flag it came from.
 */
export const collect = /*#__PURE__*/ Effect.fn("effect-diagram/Cli/collect")(function*(
  fields: ReadonlyArray<FieldEntry>,
  given: Given
) {
  const raw: Record<string, unknown> = {}
  const reads: Array<Read> = []
  for (const [key, field] of fields) {
    const value = given[key]
    if (field === Agent.Input) {
      const file = globalThis.String(value)
      const read = yield* readDiagram(file, some(given["type"])).pipe(sayAt(file))
      reads.push(read)
      raw[key] = read.input
      continue
    }
    if (!Option.isOption(value) || Option.isNone(value)) continue
    const ast = own(field.ast)
    const text = globalThis.String(value.value)
    const json = isJson(ast)
    const numArray = isNumberArray(ast)
    const at = json && !isInline(text, numArray) ? text : `--${key}`
    raw[key] = json ? yield* jsonOf(text, numArray).pipe(sayAt(at)) : value.value
    // A look is read as a diagram is: one that doesn't decode, a field it doesn't know included, fails.
    if (key === "look") {
      yield* decodeLook(raw[key]).pipe(sayAt(at))
    }
  }
  return { raw, reads }
})

/** A verb's answer as JSON for stdout: a dropped PNG not in base64, a `writeBack` refusal's problems merged. */
export const formatAnswer = /*#__PURE__*/ Effect.fnUntraced(function*<A>(
  encode: (value: A) => Effect.Effect<unknown, Schema.SchemaError>,
  answer: A,
  drop: ReadonlyArray<string>,
  wrote: string | undefined,
  extraProblems: ReadonlyArray<Problem.Problem> | undefined
) {
  const light = Predicate.isObject(answer) && answer["png"] instanceof Uint8Array
    ? { ...answer, png: new Uint8Array(0) }
    : answer
  const encoded = yield* encode(light)
  const out = Predicate.isObject(encoded)
    ? Record.fromEntries(Array.filter(Record.toEntries(encoded), ([k]) => !drop.includes(k)))
    : {}
  if (extraProblems !== undefined && extraProblems.length > 0) {
    out["problems"] = [...(Array.isArray(out["problems"]) ? out["problems"] : []), ...extraProblems]
  }
  if (wrote !== undefined) out["wrote"] = wrote
  return yield* pretty(out)
})
