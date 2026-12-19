/**
 * One question of the dev tools (`./questions.ts` lists them): what it is called, what it answers, the Schema of what
 * it takes and gives, whether answering it writes a file, and its fields as the command's flags (`./command.ts`) and
 * the workbench's query parameters (`./workbench.ts`) read them.
 */
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import type * as JsonSchema from "effect/JsonSchema"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as SchemaAST from "effect/SchemaAST"
import { type Services, Unanswered } from "./workbench/source.ts"

/** A question's answer: as JSON, and as a person reads it. */
export interface Answer {
  readonly json: unknown
  readonly shown: string
}

/**
 * What answering a question may write. `never`: nothing. `out`: the file its `out` field names, when it names one,
 * over whatever is there (its folder made); without `out` the answer holds the text. `always`: a file whatever it is
 * asked (`repro`: `repro-<run>.zip` in the working directory, unless `out` names another).
 */
export type Writes = "never" | "out" | "always"

/** One question, as the command line, the MCP server and the workbench ask it: with input none has checked yet. */
export interface Question {
  readonly name: string
  readonly description: string
  /** Whether it is one of the six the span log began with, also an MCP tool `ed_spans_<name>`. */
  readonly legacy: boolean
  /** What answering it may write: an MCP tool that writes is not read-only, and the workbench must not over `GET`. */
  readonly writes: Writes
  /** The fields of what it takes, which the command reads its flags off and the workbench its query. */
  readonly fields: Schema.Struct.Fields
  /** The JSON Schema of what it takes. */
  readonly parameters: JsonSchema.JsonSchema
  /** Reads the input by the question's Schema and answers; an input that does not read is `Unanswered` too. */
  readonly answer: (input: unknown) => Effect.Effect<Answer, Unanswered, Services>
}

/**
 * A question: what it is called, what it answers, the Schema of what it takes and gives, how it is answered (`run`)
 * and how a person reads the answer (`show`). It writes nothing unless `writes` says.
 */
export const question = <
  I extends Schema.Codec<unknown, unknown> & { readonly fields: Schema.Struct.Fields },
  O extends Schema.Codec<unknown, unknown>
>(q: {
  readonly name: string
  readonly description: string
  readonly legacy?: boolean
  readonly writes?: Writes
  readonly input: I
  readonly output: O
  readonly run: (input: I["Type"]) => Effect.Effect<O["Type"], Unanswered, Services>
  readonly show: (output: O["Type"]) => string
}): Question => {
  const decode = Schema.decodeUnknownEffect(Schema.toCodecJson(q.input))
  const encode = Schema.encodeUnknownEffect(Schema.toCodecJson(q.output))
  const doc = Schema.toJsonSchemaDocument(q.input)
  return {
    name: q.name,
    description: q.description,
    legacy: q.legacy === true,
    writes: q.writes ?? "never",
    fields: q.input.fields,
    parameters: Record.isEmptyRecord(doc.definitions) ? doc.schema : { ...doc.schema, $defs: doc.definitions },
    answer: (input) =>
      Effect.gen(function*() {
        const read = yield* Effect.mapError(
          decode(input),
          (error) => new Unanswered({ message: `${q.name}: ${error.message}`, reason: "input" })
        )
        const output = yield* q.run(read)
        return { json: yield* Effect.orDie(encode(output)), shown: q.show(output) }
      })
  }
}

/** What kind of value a field takes, as a flag or a query parameter gives it. */
export type Kind = "number" | "boolean" | "record" | "list" | "text"

/**
 * A question's field as a flag or a query parameter: its kind (a number whole or not), the words it is one of, whether
 * it may be left out.
 */
export interface Field {
  readonly key: string
  readonly kind: Kind
  /** Whether a number must be whole (`Schema.Int`): the command's flag is then `Flag.Int`. */
  readonly integer: boolean
  readonly choices: ReadonlyArray<string> | undefined
  readonly optional: boolean
  readonly description: string
}

/** A field's own schema: an optional field's is a union with `undefined`. */
const own = (ast: SchemaAST.AST): SchemaAST.AST =>
  SchemaAST.isUnion(ast) && Array.some(ast.types, SchemaAST.isUndefined)
    ? Option.getOrElse(Array.findFirst(ast.types, (t) => !SchemaAST.isUndefined(t)), () => ast)
    : ast

const choicesOf = (ast: SchemaAST.AST): ReadonlyArray<string> | undefined =>
  SchemaAST.isUnion(ast) && Array.every(ast.types, SchemaAST.isLiteral)
    ? Array.map(ast.types, (t) => globalThis.String(t.literal))
    : undefined

const kindOf = (ast: SchemaAST.AST): Kind =>
  SchemaAST.isNumber(ast)
    ? "number"
    : SchemaAST.isBoolean(ast)
    ? "boolean"
    : SchemaAST.isObjects(ast)
    ? "record"
    : SchemaAST.isArrays(ast)
    ? "list"
    : "text"

/** Whether a check is a group of them. */
const isFilterGroup = Data.taggedEnum<SchemaAST.Check<never>>().$is("FilterGroup")

/** Whether a check, or one of a group's, is `Schema.isInt`'s (what `Schema.Int` and `Schema.Natural` carry). */
const isIntCheck = (check: SchemaAST.Check<never>): boolean =>
  check.annotations?.representation?.id === "effect/schema/isInt" ||
  (isFilterGroup(check) && Array.some(check.checks, isIntCheck))

/** Whether a number's schema takes whole numbers alone. */
const isInteger = (ast: SchemaAST.AST): boolean =>
  SchemaAST.isNumber(ast) && ast.checks !== undefined && Array.some(ast.checks, isIntCheck)

/** A schema's description given before a check was added to it (`Spans.pairs`): on the schema, not on its check. */
const ownDescription = (ast: SchemaAST.AST): string | undefined => {
  const described = ast.annotations?.["description"]
  return Predicate.isString(described) ? described : undefined
}

/** A question's fields, in the order its Schema has them. */
export const fieldsOf = (q: Question): ReadonlyArray<Field> =>
  Array.map(Record.toEntries(q.fields), ([key, field]): Field => {
    const ast = own(field.ast)
    return {
      key,
      kind: kindOf(ast),
      integer: isInteger(ast),
      choices: choicesOf(ast),
      optional: SchemaAST.isOptional(field.ast),
      description: SchemaAST.resolveDescription(field.ast) ?? SchemaAST.resolveDescription(ast) ??
        ownDescription(ast) ??
        key
    }
  })
