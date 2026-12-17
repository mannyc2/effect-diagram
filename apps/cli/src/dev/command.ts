/**
 * The dev tools as the command's own subcommands, `effect-diagram dev ...`, here in the repository alone: this folder
 * is not in the package's `files`, and the bin (`../../bin/effect-diagram.ts`) runs `dev` only where the folder is.
 *
 *   effect-diagram dev logs                              the span logs there are
 *   effect-diagram dev laws   [--log <source>] [filters] each law's cost: models, draws for each, ms a draw
 *   effect-diagram dev count  [--log <source>] [--by name,type] [filters]
 *   effect-diagram dev list   [--log <source>] [filters] [--sort slowest] [--limit 50] [--from-end]
 *   effect-diagram dev get    [--log <source>] --index <n> [--depth 2]
 *   effect-diagram dev diff   --before <source> --after <source> [--by name,type] [filters]
 *   effect-diagram dev mcp                               the same questions as MCP tools, over stdio
 *   effect-diagram dev profile run|vitest|top|open       CPU and heap profiles (`./profile.ts`)
 *
 * Each question (`./questions.ts`) is a subcommand whose flags are read off the question's Schema, as the verbs' are
 * (`@effect-diagram/cli`): a field is a flag of its name (`minMs` is `--min-ms`), a boolean a switch, a record
 * `key=value` given as often as needed (`--where type=packet --where law=fitSound`), a list comma-separated.
 * `--json` prints the answer as JSON in place of a table.
 */
import * as Array from "effect/Array"
import * as CliError from "effect/cli/CliError"
import * as Command from "effect/cli/Command"
import * as Flag from "effect/cli/Flag"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as SchemaAST from "effect/SchemaAST"
import * as String from "effect/String"
import * as Profile from "./profile.ts"
import * as Questions from "./questions.ts"

/** A field's own schema: an optional field's is a union with `undefined`. */
const own = (ast: SchemaAST.AST): SchemaAST.AST =>
  SchemaAST.isUnion(ast) && Array.some(ast.types, SchemaAST.isUndefined)
    ? Option.getOrElse(Array.findFirst(ast.types, (t) => !SchemaAST.isUndefined(t)), () => ast)
    : ast

const choices = (ast: SchemaAST.AST): ReadonlyArray<string> | undefined =>
  SchemaAST.isUnion(ast) && Array.every(ast.types, SchemaAST.isLiteral)
    ? Array.map(ast.types, (t) => globalThis.String(t.literal))
    : undefined

/** A flag by its field's schema: a number, one of some words, `key=value` pairs, a comma-separated list, or text. */
const typed = (name: string, ast: SchemaAST.AST): Flag.Flag<unknown> => {
  const words = choices(ast)
  if (SchemaAST.isNumber(ast)) return Flag.Finite(name)
  if (words !== undefined) return Flag.Literals(name, words)
  if (SchemaAST.isObjects(ast)) return Flag.KeyValuePair(name)
  if (SchemaAST.isArrays(ast)) return Flag.map(Flag.String(name), String.split(","))
  return Flag.String(name)
}

/**
 * A question's field as a flag, none where the flag is not given: a boolean is a switch that is given or not, and a
 * field the Schema requires is a flag the command requires.
 */
const flagOf = (key: string, field: { readonly ast: SchemaAST.AST }): Flag.Flag<Option.Option<unknown>> => {
  const ast = own(field.ast)
  const name = String.kebabCase(key)
  const description = SchemaAST.resolveDescription(field.ast) ?? SchemaAST.resolveDescription(ast) ?? key
  if (SchemaAST.isBoolean(ast)) {
    return Flag.map(
      Flag.withDefault(Flag.withDescription(Flag.Boolean(name), description), false),
      (on) => (on ? Option.some(true) : Option.none())
    )
  }
  const described = Flag.withDescription(typed(name, ast), description)
  return SchemaAST.isOptional(field.ast) ? Flag.optional(described) : Flag.map(described, Option.some)
}

const pretty = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown, { space: 2 }))

/** A question that could not be answered, as the line the command says on stderr before it exits 1. */
const said = (e: Questions.Unanswered): CliError.UserError =>
  new CliError.UserError({ cause: e, userMessage: e.message })

/** A question as a subcommand: its flags as its input, its answer as a table or, under `--json`, JSON. */
const asked = (q: Questions.Question) => {
  const flags = Record.map(q.fields, (field, key) => flagOf(key, field))
  const json = Flag.withDefault(Flag.withDescription(Flag.Boolean("json"), "The answer as JSON, not a table."), false)
  return Command.make(
    q.name,
    { ...flags, json },
    Effect.fn(`effect-diagram/dev/${q.name}`)(function*(given: Readonly<Record<string, unknown>>) {
      // A flag that was not given is a field left out.
      const input = Record.fromEntries(Array.flatMap(
        Record.toEntries(Record.remove(given, "json")),
        ([key, value]) => (Option.isOption(value) ? Array.map(Option.toArray(value), (v) => [key, v] as const) : [])
      ))
      const answer = yield* Effect.mapError(q.answer(input), said)
      yield* Console.log(given["json"] === true ? yield* Effect.orDie(pretty(answer.json)) : answer.shown)
    })
  ).pipe(Command.withDescription(q.description))
}

const mcp = Command.make("mcp", {}, () => Questions.mcp).pipe(
  Command.withDescription("The questions as MCP tools (ed_spans_<question>), over stdio.")
)

/** `effect-diagram dev`: the questions, their MCP server and the profiler. */
export const command = Command.make("effect-diagram dev").pipe(
  Command.withDescription(
    "Dev tools, in the repository alone: questions about what a run did, asked of its span log (written when the " +
      "run has ED_SPAN_LOG set) or of Jaeger, the same questions over MCP, and CPU and heap profiles."
  ),
  Command.withSubcommands([...Array.map(Questions.QUESTIONS, asked), mcp, Profile.command]),
  Command.provide(FetchHttpClient.layer)
)
